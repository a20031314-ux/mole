import { randomBytes } from "node:crypto";
import { kvGetJson, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import {
  WB_LIMITS,
  closeThread,
  decide,
  finishTurn,
  newThread,
  sayInThread,
  summarize,
  touchSeen,
  type Clean,
  type CoordItem,
  type Runner,
  type Seen,
  type SeenRole,
  type Thread,
  type ThreadSummary,
  type TurnResult,
  type Workflow,
} from "../ideas/workbench.ts";

/**
 * 에이전트 작업 공간 저장소(엔진) — 가게마다 따로(TENANT_SCOPED "ideas").
 *   ideas:v1:wbt:<카드>            스레드 id 목록(최근 40, 새것 먼저)
 *   ideas:v1:wbth:<카드>:<스레드>  스레드(역할·상태·세션 id·차례 줄 최근 200·결과물 12·도는 차례·묻는 말)
 *   ideas:v1:wbc:<카드>            코디네이터 대화(최근 200)
 *   ideas:v1:wbseen:<카드>         지금 보는 사람 { 계정: { 시각·역할(member·helper·viewer)·이름 공개 } } (2분)
 *   ideas:v1:wbday:<카드>:<날>     하루 차례 수(2일)
 * 일하는 방식(Workflow)·배치는 공간 문서(spaceStore)에 같이 — 판 기록·되돌리기·템플릿이 둘을 함께 다룬다.
 */

const rand = () => randomBytes(5).toString("hex");
const listKey = (card: string) => `ideas:v1:wbt:${card}`;
const threadKey = (card: string, id: string) => `ideas:v1:wbth:${card}:${id}`;
const coordKey = (card: string) => `ideas:v1:wbc:${card}`;
const seenKey = (card: string) => `ideas:v1:wbseen:${card}`;
const dayKey = (card: string, day: string) => `ideas:v1:wbday:${card}:${day}`;
const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");

export async function threadIds(card: string): Promise<string[]> {
  return (await kvGetJson<string[]>(listKey(card))) ?? [];
}

export async function readThread(card: string, id: string): Promise<Thread | null> {
  return kvGetJson<Thread>(threadKey(card, id));
}

export async function writeThread(card: string, t: Thread): Promise<void> {
  await kvSetJson(threadKey(card, t.id), t);
}

export async function readThreads(card: string): Promise<Thread[]> {
  const ids = await threadIds(card);
  const rows = await Promise.all(ids.map((id) => readThread(card, id)));
  return rows.filter((t): t is Thread => t !== null);
}

export async function listSummaries(card: string): Promise<ThreadSummary[]> {
  return (await readThreads(card)).map(summarize);
}

export async function createThread(
  card: string,
  input: { title: unknown; role: string; by: string; now: number; from?: Thread["from"]; session?: string },
): Promise<Clean<Thread>> {
  const ids = await threadIds(card);
  const id = `t-${rand()}`;
  const made = newThread({ id, title: input.title, role: input.role, by: input.by, now: input.now, from: input.from, session: input.session || `sess-${rand()}` });
  if (!made.ok) return made;
  await writeThread(card, made.value);
  await kvSetJson(listKey(card), [id, ...ids].slice(0, WB_LIMITS.threads));
  return made;
}

export async function countTurn(card: string, now: number): Promise<boolean> {
  return (await kvIncrBy(dayKey(card, kstDay(now)), 1, 2 * 86400)) <= WB_LIMITS.turnsPerDay;
}

export async function startTurn(card: string, id: string, by: string, text: unknown, now: number, runner: Runner, agent?: string): Promise<Clean<Thread>> {
  const t = await readThread(card, id);
  if (!t) return { ok: false, error: "NOT_FOUND" };
  const next = sayInThread(t, { id: `m-${rand()}`, by, text, now, runner, agent });
  if (!next.ok) return next;
  await writeThread(card, next.value);
  return next;
}

/** 끝날 시각이 지난 차례를 마무리 — run이 실행기 답을 낸다(연습 답 또는 AI). */
export async function settleThread(card: string, t: Thread, workflow: Workflow, now: number, run: (t: Thread, text: string) => Promise<TurnResult>): Promise<Thread> {
  if (!t.pending || t.pending.due > now || t.pending.agent) return t;
  // 두 요청이 같은 차례를 두 번 끝내지 않게 먼저 비워 둔다.
  const fresh = await readThread(card, t.id);
  if (!fresh?.pending || fresh.pending.agent) return fresh ?? t;
  const text = fresh.pending.text;
  await writeThread(card, { ...fresh, pending: null });
  const result = await run(fresh, text);
  const done = finishTurn(fresh, result, workflow, now, rand);
  await writeThread(card, done);
  return done;
}

/** 차례 끝(Claude Code) — 아직 같은 차례가 걸려 있을 때만 한 번 붙인다. */
export async function finishAgentTurn(card: string, id: string, mark: string, result: TurnResult, workflow: Workflow, now: number): Promise<Thread | null> {
  const fresh = await readThread(card, id);
  if (!fresh?.pending?.agent || fresh.pending.agent.mark !== mark) return fresh;
  await writeThread(card, { ...fresh, pending: null });
  const done = finishTurn(fresh, result, workflow, now, rand);
  await writeThread(card, done);
  return done;
}

export async function decideThread(card: string, id: string, yes: boolean, by: string, now: number): Promise<Clean<Thread>> {
  const t = await readThread(card, id);
  if (!t) return { ok: false, error: "NOT_FOUND" };
  const next = decide(t, yes, by, now, rand);
  if (next.ok) await writeThread(card, next.value);
  return next;
}

export async function endThread(card: string, id: string, by: string, now: number): Promise<Clean<Thread>> {
  const t = await readThread(card, id);
  if (!t) return { ok: false, error: "NOT_FOUND" };
  const next = closeThread(t, by, now, rand);
  await writeThread(card, next);
  return { ok: true, value: next };
}

export async function readCoord(card: string): Promise<CoordItem[]> {
  return (await kvGetJson<CoordItem[]>(coordKey(card))) ?? [];
}

export async function pushCoord(card: string, items: Omit<CoordItem, "id">[]): Promise<CoordItem[]> {
  const list = await readCoord(card);
  const next = [...list, ...items.map((x) => ({ ...x, id: `c-${rand()}` }))].slice(-WB_LIMITS.coordItems);
  await kvSetJson(coordKey(card), next);
  return next;
}

export async function readSeen(card: string): Promise<Seen> {
  return (await kvGetJson<Seen>(seenKey(card))) ?? {};
}

export async function markSeen(card: string, who: string, role: SeenRole, named: boolean, now: number): Promise<Seen> {
  const next = touchSeen(await readSeen(card), who, role, named, now);
  await kvSetJson(seenKey(card), next, 600);
  return next;
}
