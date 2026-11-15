import { postAction } from "@community/core/api.ts";
import { loadPortOne } from "@community/core/portone/sdk.ts";
import type { Invoice } from "./rules";
import type { PassProduct } from "../book/rules";

/** 앱 → /api/pay. 서버 동작 설명은 app/api/pay/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/pay", { action, ...body });

export type PayHome = { invoices: Invoice[]; ready: boolean; products: PassProduct[]; today: string };
export type AdminInvoice = Invoice & { name?: string; overdue: boolean };
type Start = { paymentId: string; storeId: string; channelKey: string; orderName: string; amount: number };

export const payApi = {
  home: () => call<PayHome>("home"),
  buy: (productId: string) => call<{ invoice: Invoice }>("buy", { productId }),
  confirm: (id: string, paymentId?: string) => call<{ invoice: Invoice; issued: boolean }>("confirm", { id, paymentId }),
  cancel: (id: string) => call<{ invoice: Invoice }>("cancel", { id }),
};

export const payAdmin = {
  list: () => call<{ invoices: AdminInvoice[]; ready: boolean; totals: { open: number; overdue: number; paidThisMonth: number } }>("list"),
  create: (input: { targets: string[] | "all"; title?: string; amount?: number; productId?: string; due?: string; note?: string }) => call<{ created: number; missing: string[] }>("create", input),
  cancel: (id: string) => call<{ invoice: Invoice }>("cancel.any", { id }),
  refund: (id: string, reason: string) => call<{ invoice: Invoice; passRemoved: boolean }>("refund", { id, reason }),
  remind: (id: string) => call<{ ok: true }>("remind", { id }),
  check: (id: string) => call<{ invoice: Invoice }>("check", { id }),
};

type PaySdk = {
  requestPayment: (request: {
    storeId: string;
    channelKey: string;
    paymentId: string;
    orderName: string;
    totalAmount: number;
    currency: "CURRENCY_KRW";
    payMethod: "CARD";
    customer?: { customerId?: string };
    redirectUrl?: string;
  }) => Promise<{ code?: string; message?: string; paymentId?: string } | undefined>;
};

/**
 * 결제 창 열기 → 끝나면 서버 확인까지. 모바일은 결제 뒤 redirectUrl(지금 주소 + i=청구)로 돌아오고,
 * 그때는 takeReturnedPayment()로 꺼내 confirm한다.
 */
export async function payInvoice(id: string, accountId: string): Promise<{ invoice: Invoice; issued: boolean } | { error: string }> {
  const start = await call<Start>("start", { id });
  const sdk = await loadPortOne<PaySdk>();
  const back = new URL(window.location.href);
  back.searchParams.set("i", id);
  const result = await sdk.requestPayment({
    storeId: start.storeId,
    channelKey: start.channelKey,
    paymentId: start.paymentId,
    orderName: start.orderName,
    totalAmount: start.amount,
    currency: "CURRENCY_KRW",
    payMethod: "CARD",
    customer: { customerId: accountId },
    redirectUrl: back.toString(),
  });
  if (!result || result.code) return { error: result?.message ?? "CANCELED" };
  return payApi.confirm(id, start.paymentId);
}

/** 모바일 결제 뒤 돌아온 주소: ?i=<청구>&paymentId=…(&code=… 실패) — 한 번 꺼내고 주소에서 지운다. */
export function takeReturnedPayment(): { id: string; paymentId: string; failed: string | null } | null {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const paymentId = url.searchParams.get("paymentId");
  const id = url.searchParams.get("i");
  if (!paymentId || !id) return null;
  const failed = url.searchParams.get("code") ? (url.searchParams.get("message") ?? "CANCELED") : null;
  for (const name of ["paymentId", "code", "message", "transactionType", "pgCode", "pgMessage", "txId"]) url.searchParams.delete(name);
  window.history.replaceState(null, "", url.toString());
  return { id, paymentId, failed };
}
