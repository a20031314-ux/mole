/**
 * 후보 라운드(`ideas` 모듈) — 제안 몇 개를 후보로 묶어, 사람들이 직접 써 보고 고른다. 순수 함수만.
 *
 * 설계 문서 "결정" 표를 따른다:
 * - 고를 수 있는 사람: 프로젝트 멤버 + 테스터(써보고 싶어요 명단)
 * - 써본 기준: 라운드의 모든 후보(주소가 있는 것)를 후보당 60초 이상 열어 봄
 * - 표: 한 사람 한 표, 이유 한 줄 필수. 마감 전에는 바꿀 수 있고 마지막 표만 셈
 * - 내 제안: 내가 만든 후보는 고를 수 없음
 * - 익명: 후보는 A·B·C로만, 순서는 사람마다 무작위. 만든 사람과 중간 표는 마감 뒤 공개
 * - 정족수(기본 5표): 모자라면 한 번 연장, 그래도 모자라면(또는 동률이면) 카드 만든 사람이 이유를 남기고 결정
 * - "지금 그대로"를 후보로 넣을 수 있다
 * 투표는 "무엇을 만들지"의 답이고, 실제 반영(PR 합치기)은 GitHub에서 따로 — 이긴 후보의 PR이 합쳐지면 "반영됨".
 */

import type { Clean } from "./room.ts";

export type RoundCandidate = {
  id: string;
  /** A·B·C… (열 때 정해짐). */
  letter: string;
  label: string;
  /**
   * 써 볼 주소(열 때 고정): https(미리보기 배포) · "self"(이 서비스 — 지금 그대로)
   * · "self?v=a"(이 서비스 + 기능 스위치 — 빌드 하나에 후보 여러 개를 넣고 주소로 고르는 방식).
   */
  url: string;
  /** 이 후보의 PR 번호(방에 들어온 PR). 합쳐지면 반영됨. */
  prs: number[];
  /** 만든 사람(계정) — 이 사람은 이 후보를 못 고른다. 마감 뒤 공개. */
  makers: string[];
  /** 지금 그대로(바뀜 없음). */
  keep: boolean;
};

export type RoundVote = { cand: string; reason: string; at: number };
export type RoundStatus = "open" | "decide" | "done";

export type Round = {
  id: string;
  title: string;
  /** 모두가 해 볼 과제("시간표에 수업 하나 넣기"). */
  task: string;
  opener: string;
  openedAt: number;
  closesAt: number;
  extended: boolean;
  candidates: RoundCandidate[];
  /** 계정 → 마지막 표. */
  votes: Record<string, RoundVote>;
  /** 계정 → 후보 → 써 본 시간(ms). */
  tries: Record<string, Record<string, number>>;
  status: RoundStatus;
  /** 마감 뒤 결과. by = vote(표) · owner(카드 만든 사람이 정함). */
  result: { winner: string; by: "vote" | "owner"; reason: string; at: number } | null;
};

export const ROUND_RULES = {
  quorum: 5,
  tryMs: 60_000,
  tryStepMs: 20_000,
  extendMs: 3 * 86_400_000,
  minDays: 1,
  maxDays: 14,
  reason: 100,
  title: 60,
  task: 200,
  label: 40,
  candidates: 4,
  past: 20,
} as const;
const LETTERS = "ABCD";
const squash = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export type CandidateInput = { label: unknown; url: unknown; prs?: unknown; makers?: string[] };

/** 라운드 열기 입력 검사. 후보 2~4개(지금 그대로 포함). */
export function buildRound(input: {
  id: string;
  title: unknown;
  task: unknown;
  days: unknown;
  candidates: CandidateInput[];
  keep: boolean;
  opener: string;
  now: number;
  newId: () => string;
}): Clean<Round> {
  const title = squash(input.title, ROUND_RULES.title);
  if (!title) return { ok: false, error: "EMPTY_TEXT" };
  const days = Math.min(ROUND_RULES.maxDays, Math.max(ROUND_RULES.minDays, Math.round(Number(input.days) || 7)));
  const made: Omit<RoundCandidate, "letter">[] = [];
  for (const c of input.candidates) {
    const label = squash(c.label, ROUND_RULES.label);
    const raw = typeof c.url === "string" ? c.url.trim() : "";
    let url = "";
    if (/^self(\?[\w=&.-]{1,80})?$/.test(raw)) url = raw;
    else {
      try {
        const u = new URL(raw);
        if (u.protocol === "https:") url = u.toString();
      } catch {
        // 아래에서 거름
      }
    }
    if (!label || !url) return { ok: false, error: "BAD_CANDIDATE" };
    const prs = (Array.isArray(c.prs) ? c.prs : []).filter((n): n is number => Number.isInteger(n) && n > 0).slice(0, 10);
    made.push({ id: input.newId(), label, url, prs, makers: [...new Set(c.makers ?? [])], keep: false });
  }
  if (input.keep) made.push({ id: input.newId(), label: "지금 그대로", url: "self", prs: [], makers: [], keep: true });
  if (made.length < 2 || made.length > ROUND_RULES.candidates) return { ok: false, error: "BAD_CANDIDATE" };
  return {
    ok: true,
    value: {
      id: input.id,
      title,
      task: squash(input.task, ROUND_RULES.task),
      opener: input.opener,
      openedAt: input.now,
      closesAt: input.now + days * 86_400_000,
      extended: false,
      candidates: made.map((c, i) => ({ ...c, letter: LETTERS[i] })),
      votes: {},
      tries: {},
      status: "open",
      result: null,
    },
  };
}

/** 써 본 시간 더하기(한 번에 20초까지 — 앱이 몇 초마다 보냄). */
export function addTry(round: Round, account: string, cand: string, ms: unknown): Clean<Round> {
  if (round.status !== "open") return { ok: false, error: "ROUND_CLOSED" };
  if (!round.candidates.some((c) => c.id === cand)) return { ok: false, error: "NOT_FOUND" };
  const step = Math.min(ROUND_RULES.tryStepMs, Math.max(0, Math.round(Number(ms) || 0)));
  const mine = round.tries[account] ?? {};
  return { ok: true, value: { ...round, tries: { ...round.tries, [account]: { ...mine, [cand]: (mine[cand] ?? 0) + step } } } };
}

/** 아직 다 못 써 본 후보(60초 미만). */
export function untried(round: Round, account: string): string[] {
  const mine = round.tries[account] ?? {};
  return round.candidates.filter((c) => (mine[c.id] ?? 0) < ROUND_RULES.tryMs).map((c) => c.id);
}

export function castVote(round: Round, input: { account: string; cand: string; reason: unknown; eligible: boolean; now: number }): Clean<Round> {
  if (round.status !== "open") return { ok: false, error: "ROUND_CLOSED" };
  if (!input.eligible) return { ok: false, error: "NOT_TESTER" };
  const cand = round.candidates.find((c) => c.id === input.cand);
  if (!cand) return { ok: false, error: "NOT_FOUND" };
  if (cand.makers.includes(input.account)) return { ok: false, error: "OWN_CANDIDATE" };
  if (untried(round, input.account).length > 0) return { ok: false, error: "TRY_ALL" };
  const reason = squash(input.reason, ROUND_RULES.reason);
  if (!reason) return { ok: false, error: "NEED_REASON" };
  return { ok: true, value: { ...round, votes: { ...round.votes, [input.account]: { cand: cand.id, reason, at: input.now } } } };
}

export function countVotes(round: Round): Record<string, number> {
  const out = Object.fromEntries(round.candidates.map((c) => [c.id, 0]));
  for (const v of Object.values(round.votes)) if (v.cand in out) out[v.cand] += 1;
  return out;
}

/**
 * 마감: 정족수를 넘고 1등이 하나면 표로 이김(done). 아니면 — 아직 연장 안 했고 표가 모자라면 3일 연장(open),
 * 그 밖에는 카드 만든 사람이 정할 차례(decide). force = 손으로 마감(연장 없이 바로 판단).
 */
export function closeRound(round: Round, now: number, force = false): Round {
  if (round.status !== "open") return round;
  const counts = countVotes(round);
  const total = Object.values(round.votes).length;
  const top = Math.max(...Object.values(counts));
  const leaders = round.candidates.filter((c) => counts[c.id] === top);
  if (total >= ROUND_RULES.quorum && leaders.length === 1) {
    return { ...round, status: "done", closesAt: Math.min(round.closesAt, now), result: { winner: leaders[0].id, by: "vote", reason: "", at: now } };
  }
  if (!force && !round.extended && total < ROUND_RULES.quorum) return { ...round, extended: true, closesAt: round.closesAt + ROUND_RULES.extendMs };
  return { ...round, status: "decide", closesAt: Math.min(round.closesAt, now) };
}

/** 마감 시각이 지났으면 닫는다(읽을 때마다 부름). */
export function settle(round: Round, now: number): Round {
  let r = round;
  while (r.status === "open" && now >= r.closesAt) {
    const next = closeRound(r, now);
    if (next === r) break;
    r = next;
    if (r.status === "open" && now < r.closesAt) break;
  }
  return r;
}

export function decideRound(round: Round, cand: string, reason: unknown, now: number): Clean<Round> {
  if (round.status !== "decide") return { ok: false, error: "ROUND_NOT_DECIDE" };
  if (!round.candidates.some((c) => c.id === cand)) return { ok: false, error: "NOT_FOUND" };
  const why = squash(reason, ROUND_RULES.reason);
  if (!why) return { ok: false, error: "NEED_REASON" };
  return { ok: true, value: { ...round, status: "done", result: { winner: cand, by: "owner", reason: why, at: now } } };
}

/** 사람마다 같은 무작위 순서(계정 + 라운드 id로 섞음). */
export function orderFor<T extends { id: string }>(items: T[], account: string, roundId: string): T[] {
  const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };
  return [...items].sort((a, b) => hash(`${account}:${roundId}:${a.id}`) - hash(`${account}:${roundId}:${b.id}`));
}
