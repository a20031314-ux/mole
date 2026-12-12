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

export const MOLE_KIND_NAMES: Record<MoleKind | "grant", string> = { merge: "합친 PR", task: "끝낸 할 일", decision: "결정", meeting: "회의 참여", grant: "직접 받음" };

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

/** mole 한 줄(어디서 받았나). ref = 타임라인·회의·직접 주기 id. */
export type MoleEvent = { ref: string; kind: MoleKind | "grant"; account: string; units: number; text: string; at: number };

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

export const MOLE_LIMITS = { share: 50, rate: 20, grant: 100, reason: 80, grants: 500, settlements: 120, revenue: 10_000_000_000 } as const;
/** 1크레딧 = ₩10(ideas/credits.ts CREDIT_PACKS와 같은 값). */
export const WON_PER_CREDIT = 10;

export const MOLE_TERMS = [
  "mole(기여 지분)은 프로젝트에 기여해서만 받습니다. 돈으로 살 수 없고, 다른 사람에게 넘기거나 팔 수 없으며, 거래소나 회원 사이 거래도 없습니다.",
  "mole은 그 프로젝트 수익 정산에서 내 몫을 정하는 기여 기록일 뿐, 회사 지분·투자상품·가상자산이 아니며 원금이나 수익을 보장하지 않습니다.",
  "1 mole의 값은 누구도 정하지 않고 달마다 그 프로젝트 매출 × 기여자 몫 ÷ 전체 mole로 계산됩니다. 기여자 몫·기여마다 주는 mole·직접 주기는 프로젝트를 만든 사람이 정하며, 몫을 내려도 이미 받은 mole에는 받을 때의 몫이 그대로 적용됩니다. 이미 끝난 정산은 바꾸지 않습니다.",
  "정산 금액은 서비스 크레딧으로 지급합니다(1크레딧 = 10원, 현금으로 바꿀 수 없음). 받은 크레딧은 서비스 안 기능에만 씁니다. 현금 지급을 열면 사업소득 원천징수(3.3%)를 뗀 금액을 지급하며, 이때 본인 확인과 지급 정보가 필요합니다.",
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

/** 기록에서 mole 줄을 만든다(새 것 먼저). 값이 0인 기여는 뺀다. */
export function eventsOf(rates: MoleRates, timeline: TimelineLike[], meetings: MeetingLike[], grants: MoleGrant[]): MoleEvent[] {
  const out: MoleEvent[] = [];
  for (const t of timeline) {
    if (!t.account || (t.kind !== "merge" && t.kind !== "task" && t.kind !== "decision")) continue;
    const units = rates[t.kind];
    if (units > 0) out.push({ ref: `t:${t.id}`, kind: t.kind, account: t.account, units, text: t.text, at: t.at });
  }
  if (rates.meeting > 0) {
    for (const m of meetings) {
      for (const account of new Set(m.people ?? [])) out.push({ ref: `m:${m.id}`, kind: "meeting", account, units: rates.meeting, text: m.title, at: m.endedAt });
    }
  }
  for (const g of grants) out.push({ ref: `g:${g.id}`, kind: "grant", account: g.to, units: g.units, text: g.reason, at: g.at });
  return out.sort((a, b) => b.at - a.at);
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
