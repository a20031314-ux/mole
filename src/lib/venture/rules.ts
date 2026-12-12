/**
 * 공동창업 프로젝트(`venture` 모듈) — 앱·서버가 같이 쓰는 모양과 계산. 순수 함수만.
 *
 * 가게 하나 = 프로젝트 하나. 돈은 가게 명의 PG(회원 결제 `pay` 모듈의 청구서)로 그 가게(프로젝트 법인) 계좌에 바로 들어간다.
 * 플랫폼은 돈을 맡아 두지 않고, 주문·출자·실적·배당을 기록하고 계산해서 보여 준다.
 *
 * - 선구매(Reward): 수익을 나누지 않고 제품·이용권을 먼저 사는 것. 주문 하나 = 청구서 하나.
 * - 출자(Holding): 관리자가 기록하는 지분(정식 경로·협동조합 출자 등 앱 밖에서 받은 것). 지분은 만분율(1% = 100).
 * - 실적(Perf): 달마다 매출·비용. 순자산 = 출자 총액 + 누적 순이익 − 지급한 배당(세전).
 * - 지금 가치 = 그 달 순자산 × 지분(추정, 장부가 기준). 수익률 = (지금 가치 + 받은 배당(세후) − 넣은 돈) ÷ 넣은 돈.
 *
 * 금액은 모두 원(정수).
 */

export type VentureStatus = "draft" | "open" | "launched" | "canceled";

export type Reward = {
  id: string;
  name: string;
  /** 원. */
  price: number;
  /** 팔 수 있는 개수. 0 = 제한 없음. */
  limit: number;
  /** 언제 무엇을 받는지 한 줄. */
  note: string;
  active: boolean;
};

export type VentureProject = {
  title: string;
  summary: string;
  /** 목표 금액(원). 0 = 금액 조건 없음. */
  goal: number;
  /** 최소 참여 인원. 0 = 인원 조건 없음. */
  minPeople: number;
  /** 마감 YYYYMMDD(한국 날짜). null = 마감 없음. */
  deadline: string | null;
  status: VentureStatus;
  rewards: Reward[];
  /** 출자 총액(원). null이면 출자 기록의 넣은 돈 합. */
  capital: number | null;
  updatedAt: number;
};

export type OrderStatus = "open" | "paid" | "canceled" | "refunded";

export type Order = {
  id: string;
  account: string;
  rewardId: string;
  rewardName: string;
  amount: number;
  invoiceId: string;
  status: OrderStatus;
  at: number;
  paidAt: number | null;
};

export type Holding = {
  account: string;
  /** 넣은 돈(원). */
  paid: number;
  /** 지분 만분율(1% = 100). */
  share: number;
  note: string;
  at: number;
};

export type PerfMonth = {
  /** YYYYMM. */
  month: string;
  revenue: number;
  cost: number;
  note: string;
};

export type Dividend = {
  id: string;
  account: string;
  /** 지급 기록 시각. */
  at: number;
  gross: number;
  tax: number;
  net: number;
};

export const VENTURE_LIMITS = {
  title: 40,
  summary: 500,
  rewardName: 30,
  rewardNote: 80,
  rewards: 12,
  holdNote: 60,
  perfNote: 80,
  perfMonths: 60,
  holdings: 500,
} as const;

export const MONEY_MAX = 10_000_000_000;
export const REWARD_MIN = 100;
export const REWARD_MAX = 10_000_000;
/** 배당소득세 원천징수(소득세 14% + 지방소득세 1.4%). 만분율. */
export const DIVIDEND_TAX_BP = 1540;

export const STATUS_LABELS: Record<VentureStatus, string> = { draft: "준비 중", open: "모집 중", launched: "성사", canceled: "취소" };
export const ORDER_LABELS: Record<OrderStatus, string> = { open: "결제 전", paid: "결제됨", canceled: "취소", refunded: "환불" };

export function emptyProject(): VentureProject {
  return { title: "", summary: "", goal: 0, minPeople: 0, deadline: null, status: "draft", rewards: [], capital: null, updatedAt: 0 };
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ").slice(0, max) : "");
const wholeIn = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

export function isYmd(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{8}$/.test(value)) return false;
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(4, 6));
  const d = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{6}$/.test(value) && Number(value.slice(4)) >= 1 && Number(value.slice(4)) <= 12;
}

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

/** 관리자가 고친 프로젝트 기본 정보(상품·상태 빼고). */
export function cleanProjectInput(input: Record<string, unknown>, before: VentureProject): Clean<VentureProject> {
  const title = text(input.title, VENTURE_LIMITS.title);
  if (!title) return { ok: false, error: "BAD_TITLE" };
  const goal = wholeIn(input.goal ?? 0, 0, MONEY_MAX);
  if (goal === null) return { ok: false, error: "BAD_GOAL" };
  const minPeople = wholeIn(input.minPeople ?? 0, 0, 100_000);
  if (minPeople === null) return { ok: false, error: "BAD_PEOPLE" };
  const rawDeadline = input.deadline ?? null;
  if (rawDeadline !== null && rawDeadline !== "" && !isYmd(rawDeadline)) return { ok: false, error: "BAD_DAY" };
  const capitalRaw = input.capital ?? null;
  const capital = capitalRaw === null || capitalRaw === "" ? null : wholeIn(capitalRaw, 0, MONEY_MAX);
  if (capitalRaw !== null && capitalRaw !== "" && capital === null) return { ok: false, error: "BAD_AMOUNT" };
  return {
    ok: true,
    value: {
      ...before,
      title,
      summary: typeof input.summary === "string" ? input.summary.trim().slice(0, VENTURE_LIMITS.summary) : before.summary,
      goal,
      minPeople,
      deadline: rawDeadline ? (rawDeadline as string) : null,
      capital,
    },
  };
}

export function cleanReward(input: Record<string, unknown>, id: string): Clean<Reward> {
  const name = text(input.name, VENTURE_LIMITS.rewardName);
  if (!name) return { ok: false, error: "BAD_TITLE" };
  const price = wholeIn(input.price, REWARD_MIN, REWARD_MAX);
  if (price === null) return { ok: false, error: "BAD_AMOUNT" };
  const limit = wholeIn(input.limit ?? 0, 0, 100_000);
  if (limit === null) return { ok: false, error: "BAD_LIMIT" };
  return { ok: true, value: { id, name, price, limit, note: text(input.note, VENTURE_LIMITS.rewardNote), active: input.active !== false } };
}

export function cleanPerf(input: Record<string, unknown>): Clean<PerfMonth> {
  if (!isMonth(input.month)) return { ok: false, error: "BAD_MONTH" };
  const revenue = wholeIn(input.revenue ?? 0, 0, MONEY_MAX);
  const cost = wholeIn(input.cost ?? 0, 0, MONEY_MAX);
  if (revenue === null || cost === null) return { ok: false, error: "BAD_AMOUNT" };
  return { ok: true, value: { month: input.month, revenue, cost, note: text(input.note, VENTURE_LIMITS.perfNote) } };
}

/** 지분은 화면에서 % (소수 둘째 자리까지)로 받아 만분율로. */
export function cleanHolding(input: Record<string, unknown>, account: string, now: number): Clean<Holding> {
  const paid = wholeIn(input.paid ?? 0, 0, MONEY_MAX);
  if (paid === null) return { ok: false, error: "BAD_AMOUNT" };
  const pct = input.sharePct;
  if (typeof pct !== "number" || !Number.isFinite(pct) || pct <= 0 || pct > 100) return { ok: false, error: "BAD_SHARE" };
  const share = Math.round(pct * 100);
  if (share < 1) return { ok: false, error: "BAD_SHARE" };
  return { ok: true, value: { account, paid, share, note: text(input.note, VENTURE_LIMITS.holdNote), at: now } };
}

/** 지분 합이 100%를 넘으면 안 된다(account를 바꿔 넣을 때는 그 사람 것을 빼고 센다). */
export function shareTotal(holdings: Holding[], except?: string): number {
  return holdings.filter((h) => h.account !== except).reduce((sum, h) => sum + h.share, 0);
}

export type Progress = { raised: number; people: number; goalPct: number; met: boolean; open: boolean; daysLeft: number | null };

/** 결제된 주문만 센다. open = 지금 주문을 받을 수 있나(모집 중이고 마감 전). */
export function progressOf(project: VentureProject, orders: Order[], todayYmd: string): Progress {
  const paid = orders.filter((o) => o.status === "paid");
  const raised = paid.reduce((sum, o) => sum + o.amount, 0);
  const people = new Set(paid.map((o) => o.account)).size;
  const goalPct = project.goal > 0 ? Math.min(100, Math.floor((raised / project.goal) * 100)) : 100;
  const met = raised >= project.goal && people >= project.minPeople;
  const beforeDeadline = project.deadline === null || todayYmd <= project.deadline;
  return { raised, people, goalPct, met, open: project.status === "open" && beforeDeadline, daysLeft: project.deadline ? daysBetween(todayYmd, project.deadline) : null };
}

export function daysBetween(fromYmd: string, toYmd: string): number {
  const at = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)));
  return Math.round((at(toYmd) - at(fromYmd)) / 86_400_000);
}

/** 그 상품을 더 살 수 있는 개수(결제됨 + 결제 전 주문이 자리를 차지). null = 제한 없음. */
export function rewardLeft(reward: Reward, orders: Order[]): number | null {
  if (reward.limit === 0) return null;
  const taken = orders.filter((o) => o.rewardId === reward.id && (o.status === "paid" || o.status === "open")).length;
  return Math.max(0, reward.limit - taken);
}

/** 주문을 받을 수 있나. 안 되면 오류 코드. */
export function orderBlock(project: VentureProject, reward: Reward | undefined, orders: Order[], todayYmd: string): string | null {
  if (!progressOf(project, orders, todayYmd).open) return "VENTURE_CLOSED";
  if (!reward || !reward.active) return "NOT_FOUND";
  const left = rewardLeft(reward, orders);
  if (left !== null && left <= 0) return "SOLD_OUT";
  return null;
}

export const capitalOf = (project: VentureProject, holdings: Holding[]) => project.capital ?? holdings.reduce((sum, h) => sum + h.paid, 0);

export const monthOfMs = (ms: number) => {
  const d = new Date(ms + 9 * 3_600_000);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

export type NavPoint = { month: string; profit: number; nav: number };

/**
 * 달마다 순자산: 출자 총액 + 그 달까지 누적 순이익 − 그 달까지 지급한 배당(세전).
 * 실적이 없는 달은 건너뛴다(실적을 적은 달만 점으로).
 */
export function navSeries(capital: number, perf: PerfMonth[], dividends: Dividend[]): NavPoint[] {
  const months = [...perf].sort((a, b) => a.month.localeCompare(b.month));
  let cumulative = 0;
  return months.map((row) => {
    cumulative += row.revenue - row.cost;
    const paidOut = dividends.filter((d) => monthOfMs(d.at) <= row.month).reduce((sum, d) => sum + d.gross, 0);
    return { month: row.month, profit: row.revenue - row.cost, nav: capital + cumulative - paidOut };
  });
}

/** 지금 순자산(실적이 없으면 출자 총액 − 배당). */
export function currentNav(capital: number, perf: PerfMonth[], dividends: Dividend[]): number {
  const series = navSeries(capital, perf, dividends);
  const paidAfter = (month: string) => dividends.filter((d) => monthOfMs(d.at) > month).reduce((sum, d) => sum + d.gross, 0);
  if (series.length === 0) return capital - dividends.reduce((sum, d) => sum + d.gross, 0);
  const last = series[series.length - 1];
  return last.nav - paidAfter(last.month);
}

export type HoldingView = { paid: number; share: number; received: number; value: number; returnPct: number | null };

/** 한 사람의 출자 현황. value = 순자산 × 지분(내림, 원). 넣은 돈이 0이면 수익률 없음. */
export function holdingView(holding: Holding, nav: number, dividends: Dividend[]): HoldingView {
  const received = dividends.filter((d) => d.account === holding.account).reduce((sum, d) => sum + d.net, 0);
  const value = Math.max(0, Math.floor((nav * holding.share) / 10_000));
  const returnPct = holding.paid > 0 ? Math.round(((value + received - holding.paid) / holding.paid) * 1000) / 10 : null;
  return { paid: holding.paid, share: holding.share, received, value, returnPct };
}

/** 배당 총액(세전)을 지분대로 나눈다. 원 단위 내림, 세금 15.4%(원 단위 내림). */
export function splitDividend(total: number, holdings: Holding[], at: number, newId: () => string): Dividend[] {
  return holdings
    .map((h) => {
      const gross = Math.floor((total * h.share) / 10_000);
      const tax = Math.floor((gross * DIVIDEND_TAX_BP) / 10_000);
      return { id: newId(), account: h.account, at, gross, tax, net: gross - tax };
    })
    .filter((d) => d.gross > 0);
}

export function won(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function pctLabel(share: number): string {
  return `${(share / 100).toLocaleString("ko-KR", { maximumFractionDigits: 2 })}%`;
}

export function monthLabel(month: string): string {
  return `${Number(month.slice(4))}월`;
}
