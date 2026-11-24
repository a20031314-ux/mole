/**
 * 통화·금액 — 서버·화면이 같이 쓴다(node 전용 모듈을 가져오지 않음).
 *
 * 금액은 늘 **그 통화의 가장 작은 단위 정수**로 저장한다(Stripe와 같은 방식).
 *   원(krw)·엔(jpy)은 소수점이 없어 1 = 1원. 달러(usd)·유로(eur) 등은 1 = 1센트.
 * 통화는 소문자 3글자(ISO 4217). 지정이 없으면 원.
 */

export const DEFAULT_CURRENCY = "krw";

/** 회원 결제에서 받는 통화. Stripe가 받는 통화 중 해외 고객이 주로 쓰는 것만 둔다(늘릴 때 소수점 자리 확인). */
export const PAY_CURRENCIES = ["usd", "eur", "gbp", "cad", "aud", "nzd", "sgd", "hkd", "chf", "sek", "nok", "dkk", "jpy", "krw"] as const;
export type PayCurrency = (typeof PAY_CURRENCIES)[number];

/** 소수점이 없는 통화(가장 작은 단위 = 1). */
const ZERO_DECIMAL = new Set(["krw", "jpy"]);

export function cleanCurrency(value: unknown): PayCurrency | null {
  const lower = typeof value === "string" ? value.trim().toLowerCase() : "";
  return (PAY_CURRENCIES as readonly string[]).includes(lower) ? (lower as PayCurrency) : null;
}

/** 큰 단위 1이 가장 작은 단위 몇 개인지(원 1, 달러 100). */
export function minorPerMajor(currency: string): number {
  return ZERO_DECIMAL.has(currency.toLowerCase()) ? 1 : 100;
}

/** 사람이 적은 금액(예: 달러 29.5) → 가장 작은 단위 정수(2950). 숫자가 아니면 null. */
export function toMinor(major: number, currency: string): number | null {
  if (!Number.isFinite(major) || major < 0) return null;
  return Math.round(major * minorPerMajor(currency));
}

/** 가장 작은 단위 정수 → 사람이 읽는 큰 단위 숫자. */
export function toMajor(minor: number, currency: string): number {
  return minor / minorPerMajor(currency);
}

/** 화면 표시: 원은 "30,000원", 나머지는 "$29.50"·"€12.00" 등. */
export function formatMoney(minor: number, currency: string = DEFAULT_CURRENCY): string {
  const code = currency.toLowerCase();
  if (code === "krw") return `${minor.toLocaleString("ko-KR")}원`;
  const digits = minorPerMajor(code) === 1 ? 0 : 2;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code.toUpperCase(), minimumFractionDigits: digits, maximumFractionDigits: digits }).format(toMajor(minor, code));
  } catch {
    return `${toMajor(minor, code).toFixed(digits)} ${code.toUpperCase()}`;
  }
}
