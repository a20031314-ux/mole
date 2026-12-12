import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRevRange } from "@community/core/server/kv.ts";
import { readPayment, refundPayment, type PayKeys, type StripeKeys } from "@community/core/server/memberPay.ts";
import { createCheckoutSession, verifyStripeSignature } from "@community/core/server/stripePay.ts";
import { DEFAULT_CURRENCY } from "@community/core/money.ts";
import { ymdOf } from "../book/rules.ts";
import { cleanAmount, cleanTitle, productAmount, type Invoice } from "../pay/rules.ts";

export { productAmount };
import { issuePass, readPasses, readProducts, removePass } from "./bookStore.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { payEntry } from "../ideas/moleRevenue.ts";
import { recordRevenue } from "./moleRevenueStore.ts";

/**
 * 회원 결제 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "pay").
 *
 *   pay:v1:i:<청구>        청구서 한 건(Invoice)
 *   pay:v1:all             모든 청구(점수 = 만든 시각)
 *   pay:v1:mine:<계정>     내 청구(점수 = 만든 시각)
 *   pay:v1:lock:<청구>     결제 확인·환불을 한 번에 하나씩(10초)
 *
 * 결제됨은 결제사(포트원·Stripe)에서 서버가 직접 읽은 상태가 PAID이고 금액·통화가 청구와 같을 때만.
 * 금액은 청구 통화의 가장 작은 단위(원·센트). 이용권 가격(예약 모듈)은 큰 단위(원·달러)로 적혀 있어 바꿔 넣는다.
 */

const ALL = "pay:v1:all";
const invoiceKey = (id: string) => `pay:v1:i:${id}`;
const mineKey = (account: string) => `pay:v1:mine:${account}`;
const lockKey = (id: string) => `pay:v1:lock:${id}`;
const newId = () => randomBytes(8).toString("hex");

type Fetcher = typeof fetch;

async function locked<T>(id: string, fn: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 40; i += 1) {
    if (await kvSetJsonIfAbsent(lockKey(id), 1, 10)) {
      try {
        return await fn();
      } finally {
        await kvDelete([lockKey(id)]);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("PAY_BUSY");
}

export async function readInvoice(id: string): Promise<Invoice | null> {
  return /^[0-9a-f]{16}$/.test(id) ? await kvGetJson<Invoice>(invoiceKey(id)) : null;
}

async function save(invoice: Invoice): Promise<void> {
  await kvSetJson(invoiceKey(invoice.id), invoice);
}

export type CreateInvoice = { account: string; title: unknown; amount: unknown; due?: unknown; productId?: unknown; note?: unknown; by: string; currency?: string };
export type CreateResult = { ok: true; invoice: Invoice } | { ok: false; error: "BAD_TITLE" | "BAD_AMOUNT" | "BAD_PRODUCT" };

/** 청구 만들기. 이용권 종류를 고르면 이름·금액 비울 때 그 값으로. */
export async function createInvoice(input: CreateInvoice, now = Date.now()): Promise<CreateResult> {
  const currency = input.currency ?? DEFAULT_CURRENCY;
  let productId: string | null = null;
  let title = cleanTitle(input.title);
  let amount = cleanAmount(input.amount);
  if (typeof input.productId === "string" && input.productId) {
    const product = (await readProducts()).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: "BAD_PRODUCT" };
    productId = product.id;
    title ||= product.name;
    amount ??= productAmount(product.price, currency);
  }
  if (!title) return { ok: false, error: "BAD_TITLE" };
  if (amount === null) return { ok: false, error: "BAD_AMOUNT" };
  const due = typeof input.due === "string" && /^\d{8}$/.test(input.due) ? input.due : null;
  const invoice: Invoice = {
    id: newId(),
    account: input.account,
    title,
    amount,
    currency,
    status: "open",
    createdAt: now,
    by: input.by,
    due,
    productId,
    passId: null,
    attempts: [],
    paymentId: null,
    paidAt: null,
    method: null,
    note: typeof input.note === "string" ? input.note.trim().slice(0, 100) : "",
    closedAt: null,
  };
  await save(invoice);
  await kvZAdd(ALL, now, invoice.id);
  await kvZAdd(mineKey(input.account), now, invoice.id);
  return { ok: true, invoice };
}

/** 회원이 판매 중인 이용권을 직접 삼 — 같은 이용권의 결제 전 구매가 있으면 그것을 다시 씀. */
export async function buyProduct(account: string, productId: string, now = Date.now(), currency: string = DEFAULT_CURRENCY): Promise<CreateResult> {
  const product = (await readProducts()).find((p) => p.id === productId && p.active);
  const amount = product ? productAmount(product.price, currency) : null;
  if (!product || amount === null) return { ok: false, error: "BAD_PRODUCT" };
  const open = (await listMine(account)).find((i) => i.status === "open" && i.by === "self" && i.productId === productId && (i.currency ?? DEFAULT_CURRENCY) === currency);
  if (open) return { ok: true, invoice: open };
  return createInvoice({ account, title: product.name, amount, productId, by: "self", currency }, now);
}

async function many(ids: string[]): Promise<Invoice[]> {
  return (await kvGetJsonMany<Invoice>(ids.map(invoiceKey))).filter((row): row is Invoice => row !== null);
}

export async function listMine(account: string, limit = 50): Promise<Invoice[]> {
  return many((await kvZRevRange(mineKey(account), 0, limit - 1)).map((row) => row.member));
}

export async function listAll(limit = 300): Promise<Invoice[]> {
  return many((await kvZRevRange(ALL, 0, limit - 1)).map((row) => row.member));
}

/** 결제 창을 열기 전: 이번 시도의 paymentId를 만들어 청구에 남긴다(포트원은 같은 id로 두 번 결제하지 않음). */
export async function startAttempt(id: string, account: string, now = Date.now()): Promise<{ ok: true; invoice: Invoice; paymentId: string } | { ok: false; error: "NOT_FOUND" | "NOT_OPEN" }> {
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.account !== account) return { ok: false, error: "NOT_FOUND" };
    if (invoice.status !== "open") return { ok: false, error: "NOT_OPEN" };
    const paymentId = `pay-${invoice.id}-${now.toString(36)}`;
    invoice.attempts = [paymentId, ...invoice.attempts].slice(0, 10);
    await save(invoice);
    return { ok: true, invoice, paymentId };
  });
}

export type CheckoutResult = { ok: true; url: string; sessionId: string } | { ok: false; error: "NOT_FOUND" | "NOT_OPEN" | "CURRENCY_MISMATCH" | "CHECKOUT_FAILED"; message?: string };

/**
 * Stripe: 결제 페이지(Checkout Session)를 서버가 만들고 세션 id를 시도로 남긴다. 금액·통화는 청구 값 그대로.
 * successUrl에는 `{CHECKOUT_SESSION_ID}`를 넣어 둔다 — Stripe가 세션 id로 바꿔서 돌려보냄.
 */
export async function startCheckout(
  id: string,
  account: string,
  keys: StripeKeys,
  urls: { successUrl: string; cancelUrl: string },
  fetcher: Fetcher = fetch,
  now = Date.now(),
): Promise<CheckoutResult> {
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.account !== account) return { ok: false, error: "NOT_FOUND" };
    if (invoice.status !== "open") return { ok: false, error: "NOT_OPEN" };
    const currency = invoice.currency ?? DEFAULT_CURRENCY;
    if (currency !== keys.currency) return { ok: false, error: "CURRENCY_MISMATCH" };
    const attempt = `pay-${invoice.id}-${now.toString(36)}`;
    const session = await createCheckoutSession(
      keys.secret,
      { invoiceId: invoice.id, attempt, title: invoice.title, amount: invoice.amount, currency, successUrl: urls.successUrl, cancelUrl: urls.cancelUrl, customerRef: account },
      fetcher,
    );
    if (!session.ok) return { ok: false, error: "CHECKOUT_FAILED", message: session.message };
    invoice.attempts = [session.id, ...invoice.attempts.filter((a) => a !== session.id)].slice(0, 10);
    await save(invoice);
    return { ok: true, url: session.url, sessionId: session.id };
  });
}

export type ConfirmResult =
  | { ok: true; invoice: Invoice; issued: boolean }
  | { ok: false; error: "NOT_FOUND" | "NOT_OPEN" | "NOT_PAID" | "AMOUNT_MISMATCH" | "PAY_NOT_READY" };

/**
 * 결제 확인: 결제사에서 그 시도를 읽어 PAID·금액·통화(·Stripe는 청구 id)가 맞으면 결제됨 + (이용권 청구면) 이용권 발급.
 * Stripe 웹훅도 이 함수로 — 웹훅 본문은 믿지 않고 세션을 다시 읽는다.
 * paymentId를 안 주면 최근 시도부터 확인(창을 닫아 버린 경우 "결제 확인" 버튼). 이미 결제됨이면 그대로 돌려줌.
 */
export async function confirmInvoice(id: string, keys: PayKeys | null, paymentId?: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<ConfirmResult> {
  if (!keys) return { ok: false, error: "PAY_NOT_READY" };
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice) return { ok: false, error: "NOT_FOUND" };
    if (invoice.status === "paid") return { ok: true, invoice, issued: false };
    if (invoice.status !== "open") return { ok: false, error: "NOT_OPEN" };
    const tries = paymentId ? invoice.attempts.filter((a) => a === paymentId) : invoice.attempts.slice(0, 3);
    let mismatch = false;
    const currency = (invoice.currency ?? DEFAULT_CURRENCY).toUpperCase();
    for (const attempt of tries) {
      const payment = await readPayment(keys, attempt, fetcher);
      if (!payment || payment.status !== "PAID") continue;
      if (payment.amount !== invoice.amount || payment.currency !== currency || (payment.invoice !== null && payment.invoice !== invoice.id)) {
        mismatch = true;
        continue;
      }
      invoice.status = "paid";
      invoice.paymentId = attempt;
      invoice.paymentRef = payment.ref;
      invoice.paidAt = payment.paidAt ? Date.parse(payment.paidAt) || now : now;
      invoice.method = payment.method;
      let issued = false;
      if (invoice.productId) {
        const product = (await readProducts()).find((p) => p.id === invoice.productId);
        if (product) {
          const pass = await issuePass(invoice.account, product, ymdOf(now), "pay", `결제 ${invoice.id}`, now);
          invoice.passId = pass.id;
          issued = true;
        }
      }
      await save(invoice);
      await recordRevenue(currentTenant(), payEntry(invoice, "paid", now));
      return { ok: true, invoice, issued };
    }
    return { ok: false, error: mismatch ? "AMOUNT_MISMATCH" : "NOT_PAID" };
  });
}

/** 결제 전 청구 취소(관리자, 또는 회원이 직접 산 것). */
export async function cancelInvoice(id: string, now = Date.now()): Promise<Invoice | null> {
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.status !== "open") return null;
    invoice.status = "canceled";
    invoice.closedAt = now;
    await save(invoice);
    return invoice;
  });
}

export type RefundResult = { ok: true; invoice: Invoice; passRemoved: boolean } | { ok: false; error: "NOT_FOUND" | "NOT_PAID" | "PAY_NOT_READY" | "REFUND_FAILED"; message?: string };

/** 결제 전액 환불(포트원 취소·Stripe 환불). 발급한 이용권은 한 번도 안 썼으면 지우고, 썼으면 그대로 둔다(관리자가 고침). */
export async function refundInvoice(id: string, keys: PayKeys | null, reason: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<RefundResult> {
  if (!keys) return { ok: false, error: "PAY_NOT_READY" };
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice) return { ok: false, error: "NOT_FOUND" };
    if (invoice.status !== "paid" || !invoice.paymentId) return { ok: false, error: "NOT_PAID" };
    const ref = invoice.paymentRef ?? (keys.provider === "portone" ? invoice.paymentId : null);
    if (!ref) return { ok: false, error: "REFUND_FAILED", message: "NO_PAYMENT_REF" };
    const result = await refundPayment(keys, ref, reason, fetcher);
    if (!result.ok) return { ok: false, error: "REFUND_FAILED", message: result.message };
    let passRemoved = false;
    if (invoice.passId) {
      const pass = (await readPasses(invoice.account)).find((p) => p.id === invoice.passId);
      if (pass && (pass.kind === "period" ? now < pass.start + 24 * 3600_000 : pass.left === pass.total)) {
        passRemoved = await removePass(invoice.account, pass.id);
      }
    }
    invoice.status = "refunded";
    invoice.closedAt = now;
    await save(invoice);
    await recordRevenue(currentTenant(), payEntry(invoice, "refund", now));
    return { ok: true, invoice, passRemoved };
  });
}

export type WebhookResult = { status: number; body: Record<string, unknown> };

/**
 * Stripe 웹훅 — 서명이 맞을 때만, 결제 끝 이벤트(checkout.session.completed·async_payment_succeeded)면
 * 메타데이터의 청구 id로 confirmInvoice(세션을 Stripe에서 다시 읽음). 모르는 이벤트·모르는 청구는 200으로 넘긴다
 * (Stripe가 계속 다시 보내지 않게). 잠금이 안 잡히면 503 → Stripe가 나중에 다시 보냄.
 */
export async function handleStripeWebhook(payload: string, signature: string | null, keys: PayKeys | null, fetcher: Fetcher = fetch, nowSec?: number): Promise<WebhookResult> {
  if (!keys || keys.provider !== "stripe" || !keys.webhookSecret) return { status: 404, body: { error: "PAY_NOT_READY" } };
  if (!verifyStripeSignature(payload, signature, keys.webhookSecret, nowSec)) return { status: 400, body: { error: "BAD_SIGNATURE" } };
  let event: { type?: string; data?: { object?: { id?: string; metadata?: Record<string, string> } } };
  try {
    event = JSON.parse(payload);
  } catch {
    return { status: 400, body: { error: "Invalid JSON" } };
  }
  if (event.type !== "checkout.session.completed" && event.type !== "checkout.session.async_payment_succeeded") return { status: 200, body: { ignored: true } };
  const session = event.data?.object;
  const invoiceId = session?.metadata?.invoice ?? "";
  if (!session?.id || !(await readInvoice(invoiceId))) return { status: 200, body: { ignored: true } };
  try {
    const result = await confirmInvoice(invoiceId, keys, session.id, fetcher);
    return { status: 200, body: result.ok ? { paid: true, issued: result.issued } : { paid: false, error: result.error } };
  } catch {
    return { status: 503, body: { error: "PAY_BUSY" } };
  }
}
