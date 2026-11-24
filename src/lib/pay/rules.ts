import { DEFAULT_CURRENCY, formatMoney, toMinor } from "@community/core/money.ts";

/**
 * 회원 결제(`pay` 모듈) — 저장소·화면이 같이 쓰는 규칙.
 *
 * 청구서(Invoice) 하나 = 회원이 가게에 낼 돈 한 건(회비·이용권·수강료·참가비 등).
 * - 관리자가 만들거나(청구), 회원이 판매 중인 이용권을 직접 사면(구매) 생김.
 * - 결제(포트원 또는 Stripe) → 서버가 결제사에서 상태·금액·통화를 직접 확인해야 "결제됨". 이용권 청구면 그때 이용권 자동 발급.
 * - 미납 = 결제 전이면서 납부 기한이 지난 것.
 */
export type InvoiceStatus = "open" | "paid" | "canceled" | "refunded";

export type Invoice = {
  id: string;
  account: string;
  title: string;
  /** 그 통화의 가장 작은 단위 정수(원 = 1원, 달러 = 1센트 — @community/core/money.ts). */
  amount: number;
  /** 소문자 통화. 없으면 원(예전 청구). 만들 때 가게 결제사 통화로 정해진다. */
  currency?: string;
  status: InvoiceStatus;
  createdAt: number;
  /** 만든 사람(관리자 계정) 또는 "self"(회원이 직접 구매). */
  by: string;
  /** 납부 기한 YYYYMMDD(한국 날짜). 없으면 기한 없음. */
  due: string | null;
  /** 결제되면 발급할 이용권 종류(예약 모듈). */
  productId: string | null;
  /** 발급한 이용권. */
  passId: string | null;
  /** 결제 시도(포트원 paymentId 또는 Stripe Checkout Session id) — 최근 10개. */
  attempts: string[];
  paymentId: string | null;
  /** 환불할 때 결제사에 넘길 id(Stripe PaymentIntent). 없으면 paymentId(포트원). */
  paymentRef?: string | null;
  paidAt: number | null;
  method: string | null;
  note: string;
  closedAt: number | null;
};

export const PAY_MIN = 100;
export const PAY_MAX = 10_000_000;

export function cleanAmount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= PAY_MIN && value <= PAY_MAX ? value : null;
}

export function cleanTitle(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 40) : "";
}

/** 결제 전이면서 기한이 지났는지. todayYmd = 한국 날짜. */
export function overdue(invoice: Pick<Invoice, "status" | "due">, todayYmd: string): boolean {
  return invoice.status === "open" && invoice.due !== null && invoice.due < todayYmd;
}

export const STATUS_LABELS: Record<InvoiceStatus, string> = { open: "결제 전", paid: "결제됨", canceled: "취소", refunded: "환불" };

export function won(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

/** 청구 금액 표시(통화에 맞게). */
export function invoiceMoney(invoice: Pick<Invoice, "amount" | "currency">): string {
  return formatMoney(invoice.amount, invoice.currency ?? DEFAULT_CURRENCY);
}

/** 이용권 가격(예약 모듈, 큰 단위 — 원·달러) → 청구 금액(가장 작은 단위). 범위 밖이면 null. */
export function productAmount(price: number, currency: string = DEFAULT_CURRENCY): number | null {
  const minor = toMinor(price, currency);
  return minor === null ? null : cleanAmount(minor);
}
