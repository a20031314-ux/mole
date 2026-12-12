import { randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import type { Clean } from "../ideas/room.ts";
import { addTimeline } from "./roomStore.ts";
import { ROUND_RULES, addTry, buildRound, castVote, closeRound, decideRound, settle, type CandidateInput, type Round } from "../ideas/round.ts";

/**
 * 후보 라운드 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *
 *   ideas:v1:round:<카드>   지금(또는 마지막) 라운드 — 후보·표·써 본 시간·결과
 *   ideas:v1:rounds:<카드>  끝난 라운드[](최근 20, 결과까지 통째로) — 처음 끝날 때 방 타임라인에 "결정"
 *
 * 마감은 읽을 때 처리한다(settle) — 따로 도는 작업 없음.
 */

const roundKey = (cardId: string) => `ideas:v1:round:${cardId}`;
const pastKey = (cardId: string) => `ideas:v1:rounds:${cardId}`;
const newId = () => randomBytes(6).toString("hex");

export async function listPastRounds(cardId: string): Promise<Round[]> {
  return (await kvGetJson<Round[]>(pastKey(cardId))) ?? [];
}

async function write(cardId: string, round: Round): Promise<void> {
  await kvSetJson(roundKey(cardId), round);
  if (round.status === "done") {
    const all = await listPastRounds(cardId);
    const first = !all.some((r) => r.id === round.id);
    await kvSetJson(pastKey(cardId), [round, ...all.filter((r) => r.id !== round.id)].slice(0, ROUND_RULES.past));
    const winner = round.candidates.find((c) => c.id === round.result?.winner);
    if (first && winner) await addTimeline(cardId, { kind: "decision", text: `${round.title} → ${winner.label}`, account: null, at: round.result!.at });
  }
}

/** 지금 라운드(마감 시각이 지났으면 닫고 저장). */
export async function readRound(cardId: string, now = Date.now()): Promise<Round | null> {
  const round = await kvGetJson<Round>(roundKey(cardId));
  if (!round) return null;
  const settled = settle(round, now);
  if (settled !== round) await write(cardId, settled);
  return settled;
}

async function update(cardId: string, now: number, change: (r: Round) => Clean<Round>): Promise<Clean<Round>> {
  const round = await readRound(cardId, now);
  if (!round) return { ok: false, error: "NOT_FOUND" };
  const result = change(round);
  if (result.ok) await write(cardId, result.value);
  return result;
}

export async function openRound(
  cardId: string,
  opener: string,
  input: { title: unknown; task: unknown; days: unknown; candidates: CandidateInput[]; keep: boolean },
  now = Date.now(),
): Promise<Clean<Round>> {
  const current = await readRound(cardId, now);
  if (current && current.status !== "done") return { ok: false, error: "ROUND_LIVE" };
  const built = buildRound({ id: newId(), ...input, opener, now, newId });
  if (built.ok) await kvSetJson(roundKey(cardId), built.value);
  return built;
}

export const tryCandidate = (cardId: string, account: string, cand: string, ms: unknown, now = Date.now()) => update(cardId, now, (r) => addTry(r, account, cand, ms));

export const voteRound = (cardId: string, input: { account: string; cand: string; reason: unknown; eligible: boolean }, now = Date.now()) =>
  update(cardId, now, (r) => castVote(r, { ...input, now }));

/** 손으로 마감(연장 없이 바로 판단). */
export const closeRoundNow = (cardId: string, now = Date.now()) =>
  update(cardId, now, (r) => (r.status === "open" ? { ok: true, value: closeRound(r, now, true) } : { ok: false, error: "ROUND_CLOSED" }));

/** 한 번 연장(3일). 열린 라운드만, 한 번만. */
export const extendRound = (cardId: string, now = Date.now()) =>
  update(cardId, now, (r) => (r.status === "open" && !r.extended ? { ok: true, value: { ...r, extended: true, closesAt: r.closesAt + ROUND_RULES.extendMs } } : { ok: false, error: "ROUND_CLOSED" }));

export const decide = (cardId: string, cand: string, reason: unknown, now = Date.now()) => update(cardId, now, (r) => decideRound(r, cand, reason, now));
