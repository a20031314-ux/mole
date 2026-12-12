import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvIncrBy, kvListPush, kvListTake, kvSetJson } from "@community/core/server/kv.ts";
import {
  SPACE_LIMITS,
  cleanItems,
  cleanNotes,
  defaultProfileSpace,
  defaultSpace,
  postSpaceChat,
  setKv,
  touchRoster,
  aliveRoster,
  type BlockData,
  type Clean,
  type Space,
  type SpaceChatMessage,
  type VoiceRoster,
  type VoiceSignal,
} from "../ideas/space.ts";

/**
 * 프로젝트 공간 저장소 — 가게마다 따로(TENANT_SCOPED "ideas"). 배포 없이 프로젝트 데이터로 바로 바뀐다.
 * 아래 <카드> 자리는 공간 id: 프로젝트면 카드 id, 프로필이면 `u:<계정>`(profileSid). 프로필은 계정을 지우면 같이 지운다.
 *   ideas:v1:space:<카드>                 공간(페이지·블록·직접 코드) — 없으면 기본 템플릿
 *   ideas:v1:spacehist:<카드>             예전 판[](최근 10, 되돌리기용) { at, by, space }
 *   ideas:v1:sdata:<카드>:<블록>          블록 데이터(메모 글·체크리스트·직접 코드 저장소)
 *   ideas:v1:schat:<카드>:<블록>          블록 채팅[](최근 300)
 *   ideas:v1:voice:<카드>:<블록>          통화 중인 사람 { 계정: { 이름·음소거·마지막 신호 } }
 *   ideas:v1:vsig:<카드>:<블록>:<계정>    그 사람에게 갈 연결 신호[](60초)
 *   ideas:v1:spaceday:<카드>:<날>         에이전트 만들기 횟수(2일)
 *   ideas:v1:tpl:<계정>                   내가 저장한 작업 형태 템플릿[](최대 10 — 이름·배치·일하는 방식, 블록 데이터는 없음)
 */

const rand = () => randomBytes(5).toString("hex");
const spaceKey = (card: string) => `ideas:v1:space:${card}`;
const histKey = (card: string) => `ideas:v1:spacehist:${card}`;
const dataKey = (card: string, block: string) => `ideas:v1:sdata:${card}:${block}`;
const chatKey = (card: string, block: string) => `ideas:v1:schat:${card}:${block}`;
const voiceKey = (card: string, block: string) => `ideas:v1:voice:${card}:${block}`;
const sigKey = (card: string, block: string, to: string) => `ideas:v1:vsig:${card}:${block}:${to}`;

export const profileSid = (account: string) => `u:${account}`;
const defaultFor = (sid: string): Space => (sid.startsWith("u:") ? defaultProfileSpace() : defaultSpace());

export type SpaceVersion = { at: number; by: string; space: Space };
const HISTORY = 10;

export async function readSpace(card: string): Promise<Space> {
  return (await kvGetJson<Space>(spaceKey(card))) ?? defaultFor(card);
}

export async function readHistory(card: string): Promise<SpaceVersion[]> {
  return (await kvGetJson<SpaceVersion[]>(histKey(card))) ?? [];
}

/** 새 판 저장 — 지금 판은 기록으로(되돌리기). base가 지금 판의 at과 다르면 다른 사람이 먼저 고친 것. */
export async function writeSpace(card: string, next: Space, by: string, base?: number): Promise<Clean<Space>> {
  const current = await kvGetJson<Space>(spaceKey(card));
  if (typeof base === "number" && current && current.at !== base) return { ok: false, error: "SPACE_CHANGED" };
  if (current) {
    const history = await readHistory(card);
    await kvSetJson(histKey(card), [{ at: current.at, by, space: current }, ...history].slice(0, HISTORY));
  }
  await kvSetJson(spaceKey(card), next);
  return { ok: true, value: next };
}

/** 기록의 한 판으로 되돌리기(at = 0이면 기본 템플릿). */
export async function restoreSpace(card: string, at: number, by: string, now: number): Promise<Clean<Space>> {
  if (at === 0) return writeSpace(card, { ...defaultFor(card), at: now }, by);
  const found = (await readHistory(card)).find((v) => v.at === at);
  if (!found) return { ok: false, error: "NOT_FOUND" };
  return writeSpace(card, { ...found.space, at: now }, by);
}

// ── 템플릿(잘 만든 작업 형태를 다른 프로젝트에) ──

export type SpaceTemplate = { id: string; name: string; at: number; space: Space };
const tplKey = (account: string) => `ideas:v1:tpl:${account}`;
export const TEMPLATE_MAX = 10;

export async function listTemplates(account: string): Promise<SpaceTemplate[]> {
  return (await kvGetJson<SpaceTemplate[]>(tplKey(account))) ?? [];
}

/** 지금 공간을 템플릿으로 — 같은 이름이면 덮어씀, 10개까지(오래된 것부터 빠짐). */
export async function saveTemplate(account: string, name: unknown, space: Space, now: number): Promise<Clean<SpaceTemplate>> {
  const title = typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, SPACE_LIMITS.title) : "";
  if (!title) return { ok: false, error: "EMPTY_TEXT" };
  const list = (await listTemplates(account)).filter((t) => t.name !== title);
  const tpl: SpaceTemplate = { id: rand(), name: title, at: now, space: { ...space, at: 0 } };
  await kvSetJson(tplKey(account), [tpl, ...list].slice(0, TEMPLATE_MAX));
  return { ok: true, value: tpl };
}

export async function dropTemplate(account: string, id: string): Promise<void> {
  await kvSetJson(tplKey(account), (await listTemplates(account)).filter((t) => t.id !== id));
}

/** 에이전트 만들기 한 번 — 방 하루 한도. */
export async function countGenerate(card: string, day: string): Promise<boolean> {
  return (await kvIncrBy(`ideas:v1:spaceday:${card}:${day}`, 1, 2 * 86400)) <= SPACE_LIMITS.generatePerDay;
}

// ── 블록 데이터 ──

export async function readData(card: string, block: string): Promise<BlockData> {
  return (await kvGetJson<BlockData>(dataKey(card, block))) ?? { at: 0, by: "" };
}

export async function writeNotes(card: string, block: string, value: unknown, by: string, now: number): Promise<Clean<BlockData>> {
  const notes = cleanNotes(value);
  if (!notes.ok) return notes;
  const next = { ...(await readData(card, block)), notes: notes.value, at: now, by };
  await kvSetJson(dataKey(card, block), next);
  return { ok: true, value: next };
}

export async function writeItems(card: string, block: string, value: unknown, by: string, now: number): Promise<Clean<BlockData>> {
  const items = cleanItems(value, rand);
  if (!items.ok) return items;
  const next = { ...(await readData(card, block)), items: items.value, at: now, by };
  await kvSetJson(dataKey(card, block), next);
  return { ok: true, value: next };
}

export async function writeKv(card: string, block: string, key: unknown, value: unknown, by: string, now: number): Promise<Clean<BlockData>> {
  const current = await readData(card, block);
  const kv = setKv(current.kv ?? {}, key, value);
  if (!kv.ok) return kv;
  const next = { ...current, kv: kv.value, at: now, by };
  await kvSetJson(dataKey(card, block), next);
  return { ok: true, value: next };
}

/** 블록을 지울 때 그 블록의 데이터도. */
export async function dropBlockData(card: string, blocks: string[]): Promise<void> {
  if (blocks.length === 0) return;
  await kvDelete(blocks.flatMap((b) => [dataKey(card, b), chatKey(card, b), voiceKey(card, b)]));
}

// ── 블록 채팅 ──

export async function readSpaceChat(card: string, block: string): Promise<SpaceChatMessage[]> {
  return (await kvGetJson<SpaceChatMessage[]>(chatKey(card, block))) ?? [];
}

export async function sayInSpace(card: string, block: string, author: string, text: unknown, now: number): Promise<Clean<SpaceChatMessage>> {
  const result = postSpaceChat(await readSpaceChat(card, block), { id: rand(), author, text, now });
  if (!result.ok) return result;
  await kvSetJson(chatKey(card, block), result.value.list);
  return { ok: true, value: result.value.message };
}

// ── 통화 ──

export async function readRoster(card: string, block: string, now: number): Promise<VoiceRoster> {
  return aliveRoster((await kvGetJson<VoiceRoster>(voiceKey(card, block))) ?? {}, now);
}

/** 들어가기·살아 있음. 동시에 둘이 쓰면 한쪽이 빠질 수 있지만 다음 신호(1.5초)에 다시 들어간다. */
export async function touchVoice(card: string, block: string, me: string, input: { name: string; muted: boolean; now: number }): Promise<Clean<VoiceRoster>> {
  const result = touchRoster((await kvGetJson<VoiceRoster>(voiceKey(card, block))) ?? {}, me, input);
  if (!result.ok) return result;
  await kvSetJson(voiceKey(card, block), result.value, 3600);
  return result;
}

export async function leaveVoice(card: string, block: string, me: string, now: number): Promise<void> {
  const roster = await readRoster(card, block, now);
  if (!roster[me]) return;
  delete roster[me];
  await kvSetJson(voiceKey(card, block), roster, 3600);
  await kvDelete([sigKey(card, block, me)]);
}

export async function sendSignal(card: string, block: string, to: string, signal: VoiceSignal): Promise<void> {
  await kvListPush(sigKey(card, block, to), [JSON.stringify(signal)], 60);
}

export async function takeSignals(card: string, block: string, me: string): Promise<VoiceSignal[]> {
  const rows = await kvListTake(sigKey(card, block, me));
  return rows.flatMap((row) => {
    try {
      return [JSON.parse(row) as VoiceSignal];
    } catch {
      return [];
    }
  });
}

/** 계정을 지울 때 그 사람 프로필 공간과 블록 데이터(이 가게). */
export async function forgetProfileSpace(account: string): Promise<void> {
  const sid = profileSid(account);
  const space = await kvGetJson<Space>(spaceKey(sid));
  const blocks = space ? space.pages.flatMap((p) => p.blocks.map((b) => b.id)) : [];
  await dropBlockData(sid, [...blocks, "intro", "projects", "guestbook"]);
  await kvDelete([spaceKey(sid), histKey(sid)]);
}
