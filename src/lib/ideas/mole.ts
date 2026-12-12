/**
 * mole(기여 지분) — 프로젝트 수익을 기여자에게 나누는 규칙(브라우저·서버 공용, 저장 없음).
 *
 * - 단위 이름은 "mole", 화면에서는 늘 숫자 + 단위로(`🐾 37 mole`). 사람 호칭("mole의 n번째 직원")과 헷갈리지 않게 단위 없이 쓰지 않는다.
 * - 프로젝트(카드)마다 만든 사람이 정한다: 켜기 · 기여자 몫(수익의 %) · 기여마다 주는 mole(합친 PR·끝낸 할 일·결정·회의 참여) · 직접 주기(멤버, 이유와 함께).
 * - mole은 기여로만 생긴다. 사기·팔기·넘기기는 없다(그런 동작을 만들지 않는다) — 투자상품·가상자산이 되지 않게.
 * - 쌓이는 곳: 방 타임라인(합침·할 일·결정)·회의 기록(참여)·직접 주기. 정산할 때마다 그때까지의 것을 닫아 정산 기록에 고정한다
 *   (타임라인은 최근 500줄만 남으므로, 닫은 뒤의 것만 다시 센다).
 * - 1 mole 값은 아무도 정하지 않는다 — 달마다 계산: 그달 매출 × 기여자 몫 % ÷ 전체 mole, 사람마다 가진 mole만큼(원 단위 내림).
 *   mole은 프로젝트마다 따로(주식처럼 프로젝트마다 값이 다름). 비교용으로 1 mole 값을 크레딧으로도 보인다.
 * - 몫 %를 내려도 소급하지 않는다: mole마다 받을 때(정산으로 닫힐 때)의 %를 기억하고, 그 뒤 몫이 올라가면 높은 쪽을 쓴다.
 * - 지급: 기본은 크레딧(1크레딧 = ₩10, 사람 지갑). 현금 지급(3.3% 원천징수 계산, 돈은 프로젝트 계좌에서 보냄 — 기록만)은
 *   운영자가 서버에서 허락해야(MOLE_CASH_PAYOUT=1) 고를 수 있고 기본은 꺼짐.
 */

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export const MOLE_KINDS = ["merge", "task", "decision", "meeting"] as const;
export type MoleKind = (typeof MOLE_KINDS)[number];
export type MoleRates = Record<MoleKind, number>;

export type EventKind = MoleKind | "grant" | "job";
export const MOLE_KIND_NAMES: Record<EventKind, string> = { merge: "합친 PR", task: "끝낸 할 일", decision: "결정", meeting: "회의 참여", grant: "직접 받음", job: "맡은 일" };

export type Payout = "credits" | "cash";

export type MolePolicy = {
  on: boolean;
  /** 기여자 몫: 수익의 % (0~50). */
  share: number;
  rates: MoleRates;
  payout: Payout;
  at: number;
};

export type MoleGrant = { id: string; to: string; units: number; reason: string; by: string; at: number };

/**
 * 기여 조건(기여자가 정함): 자동 기여(합친 PR·할 일·결정·회의) 하나에 "n mole 요청" 또는 "무상"(ask 0).
 * 조건이 없으면 프로젝트 규칙 값(기본값). 무상은 바로 확정, n mole은 만든 사람이 수락·거절·역제안 → 역제안은 기여자가 받아야 확정.
 * 확정 전·거절은 0 mole(기록·기여 점수에는 그대로 남음). 확정된 시각에 쌓인 것으로 센다(다음 정산에 들어감).
 */
export type ClaimStatus = "pending" | "accepted" | "rejected" | "countered";
export type MoleClaim = { ref: string; account: string; ask: number; status: ClaimStatus; counter?: number; final?: number; at: number; decidedAt?: number };
export const claimKey = (ref: string, account: string) => `${ref}|${account}`;

/**
 * 업무 입찰: 만든 사람이 할 일을 올리면(open) 누구나(가게 회원) "n mole" 또는 "무상"으로 지원 → 만든 사람이 골라 맡김
 * (지원한 값 그대로면 assigned, 다른 값이면 offered → 지원자가 받으면 assigned) → 끝나면 평가 1~5와 함께 done(그때 mole 확정).
 */
export type JobStatus = "open" | "offered" | "assigned" | "done" | "closed";
export type MoleBid = { account: string; ask: number; note: string; at: number };
export type MoleJob = { id: string; title: string; due: string; by: string; at: number; status: JobStatus; bids: MoleBid[]; pick?: { account: string; units: number }; rating?: number; doneAt?: number };

/** 지원자 평판(가게 안, 프로젝트를 넘어): 맡은 수·끝낸 수·평가 합·평가 수. */
export type Reputation = { picked: number; done: number; ratingSum: number; rated: number };
export const emptyReputation = (): Reputation => ({ picked: 0, done: 0, ratingSum: 0, rated: 0 });

/** mole 한 줄(어디서 받았나). ref = 타임라인·회의·직접 주기·맡은 일 id. claim = 기여자가 건 조건(있으면). */
export type MoleEvent = { ref: string; kind: EventKind; account: string; units: number; text: string; at: number; claim?: Pick<MoleClaim, "ask" | "status" | "counter"> };

export type SettleRow = {
  account: string;
  /** 이번 정산에서 새로 닫힌 mole. */
  earned: number;
  /** 이번 정산 때 가진 mole(누적). */
  units: number;
  /** 가진 mole을 받을 때의 기여자 몫 %별로(키 = %). 몫을 내려도 이미 받은 mole은 그때 % 그대로. 예전 기록에는 없음(= 그 정산의 share). */
  byShare?: Record<string, number>;
  /** 몫(원). */
  won: number;
  /** 크레딧 지급이면 넣은 크레딧. */
  credits: number;
  /** 현금 지급이면 원천징수(소득세 3% + 지방소득세 0.3%). */
  tax: number;
  /** 현금 지급이면 세후. */
  net: number;
};

export type Settlement = {
  /** "YYYY-MM". 프로젝트마다 한 달 한 번. */
  month: string;
  revenue: number;
  share: number;
  pool: number;
  totalUnits: number;
  /** 1 mole 값(원, 소수). */
  perUnit: number;
  payout: Payout;
  /** 이 시각까지의 기여를 닫음(다음 정산은 이 뒤부터 센다). */
  closedUntil: number;
  rows: SettleRow[];
  by: string;
  at: number;
};

export const MOLE_LIMITS = { share: 50, rate: 20, grant: 100, reason: 80, grants: 500, settlements: 120, revenue: 10_000_000_000, ask: 100, claims: 1000, jobs: 100, bids: 30, jobTitle: 80, bidNote: 140 } as const;
/** 1크레딧 = ₩10(ideas/credits.ts CREDIT_PACKS와 같은 값). */
export const WON_PER_CREDIT = 10;

export const MOLE_TERMS = [
  "mole(기여 지분)은 프로젝트에 기여해서만 받습니다. 돈으로 살 수 없고, 다른 사람에게 넘기거나 팔 수 없으며, 거래소나 회원 사이 거래도 없습니다.",
  "mole은 그 프로젝트 수익 정산에서 내 몫을 정하는 기여 기록일 뿐, 회사 지분·투자상품·가상자산이 아니며 원금이나 수익을 보장하지 않습니다.",
  "1 mole의 값은 누구도 정하지 않고 달마다 그 프로젝트 매출 × 기여자 몫 ÷ 전체 mole로 계산됩니다. 기여자 몫·기여마다 주는 mole·직접 주기는 프로젝트를 만든 사람이 정하며, 몫을 내려도 이미 받은 mole에는 받을 때의 몫이 그대로 적용됩니다. 이미 끝난 정산은 바꾸지 않습니다.",
  "정산 금액은 서비스 크레딧으로 지급합니다(1크레딧 = 10원, 현금으로 바꿀 수 없음). 받은 크레딧은 서비스 안 기능에만 씁니다. 현금 지급을 열면 사업소득 원천징수(3.3%)를 뗀 금액을 지급하며, 이때 본인 확인과 지급 정보가 필요합니다.",
  "기여자는 기여마다 받을 mole을 요청하거나 무상으로 기여할 수 있고, 요청한 mole은 프로젝트를 만든 사람이 받아들여야 확정됩니다. 할 일 모집에 지원할 때도 같습니다. 프로젝트를 떠나도 이미 받은 mole은 남습니다.",
  "올리는 자료는 내가 만든 것이거나 쓸 권리가 있는 것이어야 합니다. 남의 저작물(강의 슬라이드·시험 원본 등)을 올린 기여는 mole을 받지 못하고, 이미 받은 mole은 되돌릴 수 있습니다.",
] as const;

export function defaultPolicy(): MolePolicy {
  return { on: false, share: 10, rates: { merge: 3, task: 1, decision: 1, meeting: 1 }, payout: "credits", at: 0 };
}

const int = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/** 정책 고치기. cashAllowed = 서버가 현금 지급을 허락함. */
export function cleanPolicy(input: Record<string, unknown>, current: MolePolicy, cashAllowed: boolean, now: number): Clean<MolePolicy> {
  const next: MolePolicy = { ...current, rates: { ...current.rates }, at: now };
  if ("on" in input) {
    if (typeof input.on !== "boolean") return { ok: false, error: "BAD_POLICY" };
    next.on = input.on;
  }
  if ("share" in input) {
    const share = int(input.share, 0, MOLE_LIMITS.share);
    if (share === null) return { ok: false, error: "BAD_MOLE_SHARE" };
    next.share = share;
  }
  if ("rates" in input) {
    const rates = input.rates as Record<string, unknown> | null;
    if (!rates || typeof rates !== "object") return { ok: false, error: "BAD_RATE" };
    for (const kind of MOLE_KINDS) {
      if (!(kind in rates)) continue;
      const rate = int(rates[kind], 0, MOLE_LIMITS.rate);
      if (rate === null) return { ok: false, error: "BAD_RATE" };
      next.rates[kind] = rate;
    }
  }
  if ("payout" in input) {
    if (input.payout !== "credits" && input.payout !== "cash") return { ok: false, error: "BAD_POLICY" };
    if (input.payout === "cash" && !cashAllowed) return { ok: false, error: "CASH_OFF" };
    next.payout = input.payout;
  }
  if (next.payout === "cash" && !cashAllowed) next.payout = "credits";
  return { ok: true, value: next };
}

export function cleanGrant(input: Record<string, unknown>, members: string[]): Clean<{ to: string; units: number; reason: string }> {
  const to = typeof input.to === "string" ? input.to : "";
  if (!members.includes(to)) return { ok: false, error: "NOT_TEAM_MEMBER" };
  const units = int(input.units, 1, MOLE_LIMITS.grant);
  if (units === null) return { ok: false, error: "BAD_UNITS" };
  const reason = typeof input.reason === "string" ? input.reason.replace(/\s+/g, " ").trim().slice(0, MOLE_LIMITS.reason) : "";
  if (!reason) return { ok: false, error: "EMPTY_TEXT" };
  return { ok: true, value: { to, units, reason } };
}

/** "YYYY-MM"만. */
export function cleanMonth(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
}

type TimelineLike = { id: string; kind: string; text: string; account: string | null; at: number };
type MeetingLike = { id: string; title: string; endedAt: number; people?: string[] };

/** 조건을 반영한 값·시각. 조건이 없으면 규칙 값 그대로. */
function applyClaim(e: MoleEvent, claims: Map<string, MoleClaim>): MoleEvent {
  const c = claims.get(claimKey(e.ref, e.account));
  if (!c) return e;
  const claim = { ask: c.ask, status: c.status, counter: c.counter };
  if (c.status === "accepted") return { ...e, units: c.final ?? c.ask, at: Math.max(e.at, c.decidedAt ?? c.at), claim };
  return { ...e, units: 0, claim };
}

/**
 * 기록에서 mole 줄을 만든다(새 것 먼저). 규칙 값이 0이고 조건도 없는 기여는 뺀다.
 * 무상·확정 전 조건이 걸린 줄은 0 mole로 남는다(기록에는 보이게).
 */
export function eventsOf(rates: MoleRates, timeline: TimelineLike[], meetings: MeetingLike[], grants: MoleGrant[], claims: MoleClaim[] = [], jobs: MoleJob[] = []): MoleEvent[] {
  const byKey = new Map(claims.map((c) => [claimKey(c.ref, c.account), c]));
  const auto: MoleEvent[] = [];
  for (const t of timeline) {
    if (!t.account || (t.kind !== "merge" && t.kind !== "task" && t.kind !== "decision")) continue;
    auto.push({ ref: `t:${t.id}`, kind: t.kind, account: t.account, units: rates[t.kind], text: t.text, at: t.at });
  }
  for (const m of meetings) {
    for (const account of new Set(m.people ?? [])) auto.push({ ref: `m:${m.id}`, kind: "meeting", account, units: rates.meeting, text: m.title, at: m.endedAt });
  }
  const out = auto.map((e) => applyClaim(e, byKey)).filter((e) => e.units > 0 || e.claim);
  for (const g of grants) out.push({ ref: `g:${g.id}`, kind: "grant", account: g.to, units: g.units, text: g.reason, at: g.at });
  for (const j of jobs) if (j.status === "done" && j.pick) out.push({ ref: `j:${j.id}`, kind: "job", account: j.pick.account, units: j.pick.units, text: j.title, at: j.doneAt ?? j.at });
  return out.sort((a, b) => b.at - a.at);
}

/** 기여자가 조건 걸기. 이미 정산으로 닫힌 기여·확정된 조건은 못 바꾼다. ask 0 = 무상(바로 확정). */
export function makeClaim(input: { ref: string; account: string; ask: unknown; eventAt: number; closed: number; current: MoleClaim | undefined; now: number }): Clean<MoleClaim> {
  const { ref, account, eventAt, closed, current, now } = input;
  if (eventAt <= closed) return { ok: false, error: "CLAIM_CLOSED" };
  if (current && current.status === "accepted") return { ok: false, error: "CLAIM_DONE" };
  const ask = int(input.ask, 0, MOLE_LIMITS.ask);
  if (ask === null) return { ok: false, error: "BAD_UNITS" };
  return { ok: true, value: ask === 0 ? { ref, account, ask, status: "accepted", final: 0, at: now, decidedAt: now } : { ref, account, ask, status: "pending", at: now } };
}

/** 만든 사람의 답: 수락 · 거절 · 역제안(counter). 기다리는 조건에만. */
export function answerClaim(claim: MoleClaim, answer: "accept" | "reject" | "counter", counter: unknown, now: number): Clean<MoleClaim> {
  if (claim.status !== "pending") return { ok: false, error: "CLAIM_DONE" };
  if (answer === "accept") return { ok: true, value: { ...claim, status: "accepted", final: claim.ask, decidedAt: now } };
  if (answer === "reject") return { ok: true, value: { ...claim, status: "rejected", decidedAt: now } };
  const n = int(counter, 1, MOLE_LIMITS.ask);
  if (n === null || n === claim.ask) return { ok: false, error: "BAD_UNITS" };
  return { ok: true, value: { ...claim, status: "countered", counter: n, decidedAt: now } };
}

/** 기여자가 역제안 받기(받으면 확정) 또는 거절(무상이 아니라 0 — 다시 조건을 걸 수 있음). */
export function agreeCounter(claim: MoleClaim, agree: boolean, now: number): Clean<MoleClaim> {
  if (claim.status !== "countered" || !claim.counter) return { ok: false, error: "CLAIM_DONE" };
  return { ok: true, value: agree ? { ...claim, status: "accepted", final: claim.counter, decidedAt: now } : { ...claim, status: "rejected", decidedAt: now } };
}

// ── 업무 입찰 ──

export function cleanJob(input: Record<string, unknown>): Clean<{ title: string; due: string }> {
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim().slice(0, MOLE_LIMITS.jobTitle) : "";
  if (!title) return { ok: false, error: "EMPTY_TEXT" };
  const due = typeof input.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : "";
  return { ok: true, value: { title, due } };
}

/** 지원(다시 지원하면 바꿔 씀). 모집 중인 일에만, 만든 사람은 못 함. */
export function placeBid(job: MoleJob, account: string, input: Record<string, unknown>, now: number): Clean<MoleJob> {
  if (job.status !== "open") return { ok: false, error: "JOB_CLOSED" };
  if (account === job.by) return { ok: false, error: "SELF" };
  const ask = int(input.ask, 0, MOLE_LIMITS.ask);
  if (ask === null) return { ok: false, error: "BAD_UNITS" };
  const note = typeof input.note === "string" ? input.note.replace(/\s+/g, " ").trim().slice(0, MOLE_LIMITS.bidNote) : "";
  const others = job.bids.filter((b) => b.account !== account);
  if (others.length >= MOLE_LIMITS.bids) return { ok: false, error: "BIDS_FULL" };
  return { ok: true, value: { ...job, bids: [...others, { account, ask, note, at: now }] } };
}

/** 고르기: units를 안 주거나 지원 값과 같으면 바로 맡김, 다르면 역제안(offered). */
export function pickBid(job: MoleJob, account: string, units: unknown): Clean<MoleJob> {
  if (job.status !== "open" && job.status !== "offered") return { ok: false, error: "JOB_CLOSED" };
  const bid = job.bids.find((b) => b.account === account);
  if (!bid) return { ok: false, error: "NOT_FOUND" };
  const n = units === undefined || units === null || units === "" ? bid.ask : int(units, 0, MOLE_LIMITS.ask);
  if (n === null) return { ok: false, error: "BAD_UNITS" };
  return { ok: true, value: { ...job, status: n === bid.ask ? "assigned" : "offered", pick: { account, units: n } } };
}

/** 고른 사람이 역제안을 받거나(맡음) 거절(다시 모집). */
export function answerOffer(job: MoleJob, account: string, agree: boolean): Clean<MoleJob> {
  if (job.status !== "offered" || job.pick?.account !== account) return { ok: false, error: "NOT_FOUND" };
  return { ok: true, value: agree ? { ...job, status: "assigned" } : { ...job, status: "open", pick: undefined, bids: job.bids.filter((b) => b.account !== account) } };
}

/** 끝냄 + 평가(1~5). 그때 mole 확정. */
export function finishJob(job: MoleJob, rating: unknown, now: number): Clean<MoleJob> {
  if (job.status !== "assigned" || !job.pick) return { ok: false, error: "JOB_CLOSED" };
  const r = int(rating, 1, 5);
  if (r === null) return { ok: false, error: "BAD_RATING" };
  return { ok: true, value: { ...job, status: "done", rating: r, doneAt: now } };
}

/**
 * 지원자 비교 순서 — 가장 싼 사람이 아니라 "값 대비 평판".
 * 평판 = 평균 평가(없으면 3) × (0.5 + 0.5 × 끝낸 비율, 맡은 적 없으면 1) × (1 + log10(1 + 기여 점수) ÷ 2), 값 = 평판 ÷ (1 + 요청 mole ÷ 10).
 */
export function bidValue(ask: number, rep: Reputation, score: number): number {
  const rating = rep.rated > 0 ? rep.ratingSum / rep.rated : 3;
  const completion = rep.picked > 0 ? 0.5 + (0.5 * rep.done) / rep.picked : 1;
  return (rating * completion * (1 + Math.log10(1 + Math.max(0, score)) / 2)) / (1 + ask / 10);
}

/** 사람마다 합(from < at ≤ to). */
export function sumUnits(events: MoleEvent[], from = 0, to = Infinity): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) if (e.at > from && e.at <= to) out[e.account] = (out[e.account] ?? 0) + e.units;
  return out;
}

/** 정산 기록은 새 것 먼저. 마지막 정산이 닫은 시각. */
export const lastClosed = (settlements: Settlement[]) => settlements[0]?.closedUntil ?? 0;

/** 지금 가진 mole = 마지막 정산 때 가진 것 + 그 뒤에 받은 것. */
export function holdingsOf(settlements: Settlement[], events: MoleEvent[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of settlements[0]?.rows ?? []) out[r.account] = r.units;
  for (const [account, units] of Object.entries(sumUnits(events, lastClosed(settlements)))) out[account] = (out[account] ?? 0) + units;
  return out;
}

/** 사업소득 원천징수: 소득세 3%(10원 미만 버림) + 지방소득세 = 소득세의 10%(10원 미만 버림). */
export function withholding(won: number): number {
  const income = Math.floor((won * 3) / 100 / 10) * 10;
  const local = Math.floor(income / 10 / 10) * 10;
  return income + local;
}

/**
 * 한 달 정산표. 지난 정산의 누적 + 이번에 닫는 것(closedUntil까지) = 이번 정산의 mole.
 * 몫 = floor(매출 × Σ(내 mole × 그 mole의 %) ÷ 100 ÷ 전체 mole) — 몫이 한 번도 안 바뀌었으면 매출 × % × 내 mole ÷ 전체 mole.
 * 나눌 돈(pool) = 몫의 합(끝전은 나누지 않음).
 */
export function settle(input: {
  month: string;
  revenue: number;
  policy: MolePolicy;
  settlements: Settlement[];
  events: MoleEvent[];
  closedUntil: number;
  by: string;
  now: number;
}): Clean<Settlement> {
  const { month, revenue, policy, settlements, events, closedUntil, by, now } = input;
  if (!policy.on) return { ok: false, error: "MOLE_OFF" };
  if (!Number.isInteger(revenue) || revenue < 0 || revenue > MOLE_LIMITS.revenue) return { ok: false, error: "BAD_REVENUE" };
  if (settlements.some((s) => s.month === month)) return { ok: false, error: "ALREADY_SETTLED" };
  if (settlements[0] && month < settlements[0].month) return { ok: false, error: "OLD_MONTH" };
  const earned = sumUnits(events, lastClosed(settlements), closedUntil);
  // 사람마다 %별 mole: 지난 정산 누적 + 이번에 닫는 것은 지금 %.
  const buckets: Record<string, Record<string, number>> = {};
  const add = (account: string, share: number, n: number) => {
    const b = (buckets[account] ??= {});
    b[share] = (b[share] ?? 0) + n;
  };
  for (const r of settlements[0]?.rows ?? []) for (const [sh, n] of Object.entries(r.byShare ?? { [settlements[0].share]: r.units })) add(r.account, Number(sh), n);
  for (const [account, n] of Object.entries(earned)) add(account, policy.share, n);
  const unitsOf = (b: Record<string, number>) => Object.values(b).reduce((n, x) => n + x, 0);
  const totalUnits = Object.values(buckets).reduce((n, b) => n + unitsOf(b), 0);
  if (totalUnits === 0) return { ok: false, error: "NO_MOLE" };
  // 받을 때 %와 지금 % 중 높은 쪽.
  const weight = (b: Record<string, number>) => Object.entries(b).reduce((n, [sh, u]) => n + u * Math.max(Number(sh), policy.share), 0);
  const cash = policy.payout === "cash";
  const rows: SettleRow[] = Object.entries(buckets)
    .filter(([, b]) => unitsOf(b) > 0)
    .map(([account, b]) => {
      const won = Math.floor((revenue * weight(b)) / 100 / totalUnits);
      const tax = cash ? withholding(won) : 0;
      return { account, earned: earned[account] ?? 0, units: unitsOf(b), byShare: b, won, credits: cash ? 0 : Math.floor(won / WON_PER_CREDIT), tax, net: cash ? won - tax : 0 };
    })
    .sort((a, b) => b.units - a.units || a.account.localeCompare(b.account));
  const pool = rows.reduce((n, r) => n + r.won, 0);
  return { ok: true, value: { month, revenue, share: policy.share, pool, totalUnits, perUnit: pool / totalUnits, payout: policy.payout, closedUntil, rows, by, at: now } };
}

/** 1 mole 값(원) → 크레딧(프로젝트끼리 비교용, 소수 한 자리). */
export const perUnitCredits = (perUnit: number) => Math.round((perUnit / WON_PER_CREDIT) * 10) / 10;

/**
 * 서비스 전체 기여 점수 — 돈과 무관, 프로젝트를 넘어 합친다(프로필). mole과 달리 프로젝트 규칙이 아니라 고정 무게.
 * 합친 PR 3 · 끝낸 할 일 1 · 결정 1 · 회의 참여 1 · 맡은 화면 1 · 데모 2 · 아이디어 글 1.
 */
export function contributionScore(t: { merges: number; tasks: number; decisions: number; meetings: number; screens: number; demos: number; ideas: number }): number {
  return t.merges * 3 + t.tasks + t.decisions + t.meetings + t.screens + t.demos * 2 + t.ideas;
}

/** 화면 표시: `🐾 37 mole`. 단위 없이 숫자만 쓰지 않는다. */
export const moleLabel = (n: number) => `🐾 ${n.toLocaleString("ko-KR")} mole`;
export const wonLabel = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
