import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetNumbers, kvIncrBy, kvListPush, kvListRange, kvListTrim, kvSetJson } from "@community/core/server/kv.ts";
import { cardStatusAt } from "../ideas/rules.ts";
import { handleOwner, readAccounts } from "@community/core/server/accountStore.ts";
import { PORTFOLIO_LIMITS, kstDay, settingsOf, recordOf, type Clean, type ContactInput, type ProfileSettings, type RecordRow, type RecordTotals } from "../ideas/portfolio.ts";
import { listCardsOf, listPosts } from "./ideasStore.ts";
import { peekRooms } from "./roomStore.ts";
import { listMeetingRecords } from "./meetingStore.ts";

/**
 * 포트폴리오 저장소 — 가게마다 따로(TENANT_SCOPED "ideas"). 계정을 지우면 같이 지운다(forgetPortfolio).
 *   ideas:v1:pf:<계정>                      { web, contact } — 공개 주소는 계정의 @아이디(코어 account:v1:handle)
 *   ideas:v1:handle:<옛 주소 이름>          계정 — 옛 판(따로 정하던 주소 이름)이 남긴 것. 새로 쓰지 않고, 옛 /@주소를 새 @아이디로 넘길 때만 읽는다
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

type Stored = Partial<ProfileSettings> & { handle?: string };

export async function readSettings(account: string): Promise<ProfileSettings> {
  return settingsOf(await kvGetJson<Stored>(pfKey(account)));
}

/** 계정의 @아이디(없으면 ""). */
export async function handleOf(account: string): Promise<string> {
  const [row] = await readAccounts([account]);
  return row?.handle ?? "";
}

/** @아이디 → 계정. 없으면 옛 주소 이름(따로 정하던 판)으로도 찾는다 — 옛 링크·명함 QR이 계속 열리게. */
export async function accountOfHandle(handle: string): Promise<string | null> {
  if (!handle) return null;
  return (await handleOwner(handle)) ?? (await kvGetJson<string>(handleKey(handle)));
}

export async function writeSettings(account: string, next: ProfileSettings): Promise<ProfileSettings> {
  await kvSetJson(pfKey(account), next);
  return next;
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

/** 계정 지울 때: 설정·옛 주소 이름·방문·받은 연락(날짜별 수는 저절로 사라짐). */
export async function forgetPortfolio(account: string): Promise<void> {
  const old = (await kvGetJson<Stored>(pfKey(account)))?.handle;
  const keys = [pfKey(account), visitKey(account), contactKey(account)];
  if (old && (await kvGetJson<string>(handleKey(old))) === account) keys.push(handleKey(old));
  await kvDelete(keys);
}
