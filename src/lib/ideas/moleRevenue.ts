/**
 * mole 매출 자동 집계 규칙 — 프로젝트에 이은 가게의 결제가 그 프로젝트의 달 매출로 쌓인다.
 * 저장·연결은 server/moleRevenueStore.ts, 정산은 mole.ts settle.
 *
 * - 회원 결제(`pay`, 포트원·Stripe): 결제됨이 되면 +, 환불되면 −(청구 금액 그대로, 가장 작은 단위).
 * - 앱 안 결제(`iap`, RevenueCat 웹훅): 구매·갱신·한 번 사기는 +, 환불(CANCELLATION의 음수 가격)은 −.
 *   스토어 몫을 뺀 금액(takehome_percentage가 오면 곱함). 시험 결제(SANDBOX)는 세지 않는다.
 * - 달은 한국 시각 기준 결제 시각의 달. 원이 아닌 통화는 WON_PER 대략 환율로 원에 맞춘다(정산 때 만든 사람이 고칠 수 있음).
 */

/** 원이 아닌 통화 → 원(대략, 큰 단위 1 = n원). 정확한 금액이 필요하면 정산 때 직접 넣는다. */
export const WON_PER: Record<string, number> = {
  krw: 1,
  usd: 1400,
  eur: 1500,
  gbp: 1800,
  cad: 1000,
  aud: 920,
  nzd: 830,
  sgd: 1050,
  hkd: 180,
  chf: 1600,
  sek: 130,
  nok: 130,
  dkk: 200,
  jpy: 9.5,
};

const ZERO_DECIMAL = new Set(["krw", "jpy"]);

/** 가장 작은 단위 금액(부호 있음) → 원(정수, 0 쪽으로 버림). 모르는 통화는 null. */
export function wonOf(minor: number, currency: string): number | null {
  const cur = currency.toLowerCase();
  const rate = WON_PER[cur];
  if (!rate || !Number.isFinite(minor)) return null;
  const major = ZERO_DECIMAL.has(cur) ? minor : minor / 100;
  return Math.trunc(major * rate);
}

/** 한국 시각 기준 YYYY-MM. */
export function monthKst(ms: number): string {
  return new Date(ms + 9 * 3600_000).toISOString().slice(0, 7);
}

/** 그 달부터 거꾸로 n달(YYYY-MM, 새 것 먼저). */
export function recentMonths(ms: number, n: number): string[] {
  const [y, m] = monthKst(ms).split("-").map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** 한 건의 매출 변화 — ref는 같은 건을 두 번 세지 않는 열쇠. */
export type RevenueEntry = { ref: string; minor: number; currency: string; at: number };

/** 회원 결제 청구 → 결제됨(+)·환불(−). */
export function payEntry(invoice: { id: string; amount: number; currency?: string; paidAt?: number | null; closedAt?: number | null }, kind: "paid" | "refund", now: number): RevenueEntry {
  const currency = (invoice.currency ?? "krw").toLowerCase();
  const sign = kind === "paid" ? 1 : -1;
  const at = kind === "paid" ? invoice.paidAt ?? now : invoice.closedAt ?? now;
  return { ref: `pay:${invoice.id}:${kind}`, minor: sign * Math.round(invoice.amount), currency, at };
}

const RC_SALE = new Set(["INITIAL_PURCHASE", "RENEWAL", "NON_RENEWING_PURCHASE", "PRODUCT_CHANGE", "CANCELLATION"]);

/**
 * RevenueCat 웹훅 본문 → 매출 한 건(없으면 null). 가격이 원이면 price_in_purchased_currency를, 아니면 price(USD)를 쓴다.
 * CANCELLATION은 가격이 음수(환불)일 때만. 금액은 takehome_percentage(0~1)를 곱한 순매출.
 */
export function rcEntry(body: unknown, now: number): RevenueEntry | null {
  const event = (body as { event?: Record<string, unknown> } | null)?.event;
  if (!event || typeof event !== "object") return null;
  const type = typeof event.type === "string" ? event.type : "";
  const id = typeof event.id === "string" ? event.id : "";
  if (!RC_SALE.has(type) || !id) return null;
  if (event.environment === "SANDBOX") return null;
  const usd = typeof event.price === "number" && Number.isFinite(event.price) ? event.price : 0;
  if (!usd || (type === "CANCELLATION" && usd > 0)) return null;
  const take = typeof event.takehome_percentage === "number" && event.takehome_percentage > 0 && event.takehome_percentage <= 1 ? event.takehome_percentage : 1;
  const local = typeof event.price_in_purchased_currency === "number" && Number.isFinite(event.price_in_purchased_currency) ? event.price_in_purchased_currency : null;
  const krw = typeof event.currency === "string" && event.currency.toUpperCase() === "KRW" && local !== null;
  const sign = usd < 0 ? -1 : 1;
  const at = typeof event.event_timestamp_ms === "number" ? event.event_timestamp_ms : now;
  if (krw) return { ref: `rc:${id}`, minor: sign * Math.round(Math.abs(local!) * take), currency: "krw", at };
  return { ref: `rc:${id}`, minor: Math.round(usd * 100 * take), currency: "usd", at };
}

/** 저장된 달 해시(won·n·refund·cur:<통화>) → 보이는 값. */
export type RevenueMonth = { month: string; won: number; count: number; refunds: number };

export function revenueMonth(month: string, hash: Record<string, number>): RevenueMonth {
  return { month, won: hash.won ?? 0, count: hash.n ?? 0, refunds: hash.refund ?? 0 };
}

/** 한 건 → 달 해시에 더할 칸. 원으로 못 바꾸면 null. */
export function monthIncrement(entry: RevenueEntry): Record<string, number> | null {
  const won = wonOf(entry.minor, entry.currency);
  if (won === null) return null;
  return { won, n: entry.minor > 0 ? 1 : 0, refund: entry.minor < 0 ? 1 : 0, [`cur:${entry.currency}`]: entry.minor };
}
