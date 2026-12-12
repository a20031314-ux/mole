import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetNumbers, kvIncrBy, kvListPush, kvListRange, kvListTrim, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { cardStatusAt } from "../ideas/rules.ts";
import { PORTFOLIO_LIMITS, defaultSettings, kstDay, recordOf, type Clean, type ContactInput, type ProfileSettings, type RecordRow, type RecordTotals } from "../ideas/portfolio.ts";
import { listCardsOf, listPosts } from "./ideasStore.ts";
import { peekRooms } from "./roomStore.ts";
import { listMeetingRecords } from "./meetingStore.ts";

/**
 * 포트폴리오 저장소 — 가게마다 따로(TENANT_SCOPED "ideas"). 계정을 지우면 같이 지운다(forgetPortfolio).
 *   ideas:v1:pf:<계정>                      { handle, web, contact }
 *   ideas:v1:handle:<주소 이름>             계정(가게 안에서 하나 — SET NX)
 *   ideas:v1:pvisit:<계정>                  방문[](최근 100, 90일) { who, at } — 로그인한 사람, 하루 한 번
 *   ideas:v1:pvseen:<계정>:<방문자>:<날>    그날 이미 셌나(2일)
 *   ideas:v1:pvweb:<계정>:<날>              웹 방문 수(31일)
 *   ideas:v1:contact:<계정>                 받은 연락[](최근 100, 1년) { id, from, text, reach, at }
 *   ideas:v1:contactday:<보낸 사람>:<날>    하루 연락 수(2일)
 */

const pfKey = (a: string) => `ideas:v1:pf:${a}`;
const handleKey = (h: string) => `ideas:v1:handle:${h}`;
const visitKey = (a: string) => `ideas:v1:pvisit:${a}`;
const seenKey = (a: string, who: string, day: string) => `ideas:v1:pvseen:${a}:${who}:${day}`;
const webKey = (a: string, day: string) => `ideas:v1:pvweb:${a}:${day}`;
const contactKey = (a: string) => `ideas:v1:contact:${a}`;
const contactDayKey = (from: string, day: string) => `ideas:v1:contactday:${from}:${day}`;

export type Visit = { who: string; at: number };
export type Contact = { id: string; from: string; text: string; reach: string; at: number };

export async function readSettings(account: string): Promise<ProfileSettings> {
  return { ...defaultSettings(), ...((await kvGetJson<ProfileSettings>(pfKey(account))) ?? {}) };
}

export async function accountOfHandle(handle: string): Promise<string | null> {
  return handle ? kvGetJson<string>(handleKey(handle)) : null;
}

/** 설정 저장. 주소 이름이 바뀌면 새 이름을 먼저 잡고(이미 있으면 HANDLE_TAKEN), 옛 이름을 놓는다. */
export async function writeSettings(account: string, next: ProfileSettings): Promise<Clean<ProfileSettings>> {
  const current = await readSettings(account);
  if (next.handle !== current.handle) {
    if (next.handle) {
      const took = await kvSetJsonIfAbsent(handleKey(next.handle), account);
      if (!took && (await accountOfHandle(next.handle)) !== account) return { ok: false, error: "HANDLE_TAKEN" };
    }
    if (current.handle && (await accountOfHandle(current.handle)) === account) await kvDelete([handleKey(current.handle)]);
  }
  await kvSetJson(pfKey(account), next);
  return { ok: true, value: next };
}

/** 이력: 들어간 카드(최근 30) · 방 기록 · 회의 기록 · 최근 글 200개 중 아이디어 글. */
export async function readRecord(account: string, now = Date.now()): Promise<{ rows: RecordRow[]; totals: RecordTotals }> {
  const cards = await listCardsOf(account);
  const [rooms, meetings, posts] = await Promise.all([peekRooms(cards.map((c) => c.id)), Promise.all(cards.map((c) => listMeetingRecords(c.id))), listPosts({ kind: "idea" })]);
  const ideas = posts.filter((p) => p.author === account).length;
  return recordOf(account, cards, rooms, meetings, ideas, (c) => cardStatusAt(c, now));
}

/** 로그인한 방문 — 하루 한 번만 남긴다. 처음이면 true(알림을 보낼지). */
export async function noteVisit(account: string, who: string, now = Date.now()): Promise<boolean> {
  if (account === who) return false;
  const first = (await kvIncrBy(seenKey(account, who, kstDay(now)), 1, 2 * 86_400)) === 1;
  if (!first) return false;
  await kvListPush(visitKey(account), [JSON.stringify({ who, at: now } satisfies Visit)], 90 * 86_400);
  await kvListTrim(visitKey(account), PORTFOLIO_LIMITS.visits);
  return true;
}

export async function noteWebVisit(account: string, now = Date.now()): Promise<void> {
  await kvIncrBy(webKey(account, kstDay(now)), 1, 31 * 86_400);
}

/** 최근 방문(새 것 먼저) + 지난 7일 웹 방문 수. */
export async function readVisits(account: string, now = Date.now()): Promise<{ visits: Visit[]; web7: number }> {
  const rows = (await kvListRange(visitKey(account))).map((r) => JSON.parse(r) as Visit).reverse();
  const days = Array.from({ length: 7 }, (_, i) => webKey(account, kstDay(now - i * 86_400_000)));
  const web7 = (await kvGetNumbers(days)).reduce((n, x) => n + x, 0);
  return { visits: rows, web7 };
}

export async function sendContact(account: string, from: string, input: ContactInput, now = Date.now()): Promise<Clean<Contact>> {
  if (account === from) return { ok: false, error: "SELF" };
  const settings = await readSettings(account);
  if (!settings.contact) return { ok: false, error: "CONTACT_OFF" };
  const count = await kvIncrBy(contactDayKey(from, kstDay(now)), 1, 2 * 86_400);
  if (count > PORTFOLIO_LIMITS.contactsPerDay) return { ok: false, error: "CONTACT_LIMIT" };
  const row: Contact = { id: randomBytes(5).toString("hex"), from, text: input.text, reach: input.reach, at: now };
  await kvListPush(contactKey(account), [JSON.stringify(row)], 365 * 86_400);
  await kvListTrim(contactKey(account), PORTFOLIO_LIMITS.contacts);
  return { ok: true, value: row };
}

export async function readContacts(account: string): Promise<Contact[]> {
  return (await kvListRange(contactKey(account))).map((r) => JSON.parse(r) as Contact).reverse();
}

/** 계정 지울 때: 설정·주소 이름·방문·받은 연락(날짜별 수는 저절로 사라짐). */
export async function forgetPortfolio(account: string): Promise<void> {
  const settings = await readSettings(account);
  const keys = [pfKey(account), visitKey(account), contactKey(account)];
  if (settings.handle && (await accountOfHandle(settings.handle)) === account) keys.push(handleKey(settings.handle));
  await kvDelete(keys);
}
