import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRevRange } from "@community/core/server/kv.ts";
import { cancelPayment, fetchPayment, type PayKeys } from "@community/core/server/memberPay.ts";
import { ymdOf } from "../book/rules.ts";
import { cleanAmount, cleanTitle, type Invoice } from "../pay/rules.ts";
import { issuePass, readPasses, readProducts, removePass } from "./bookStore.ts";

/**
 * 회원 결제 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "pay").
 *
 *   pay:v1:i:<청구>        청구서 한 건(Invoice)
 *   pay:v1:all             모든 청구(점수 = 만든 시각)
 *   pay:v1:mine:<계정>     내 청구(점수 = 만든 시각)
 *   pay:v1:lock:<청구>     결제 확인·환불을 한 번에 하나씩(10초)
 *
 * 결제됨은 포트원에서 서버가 직접 읽은 상태가 PAID이고 금액·통화가 청구와 같을 때만.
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

export type CreateInvoice = { account: string; title: unknown; amount: unknown; due?: unknown; productId?: unknown; note?: unknown; by: string };
export type CreateResult = { ok: true; invoice: Invoice } | { ok: false; error: "BAD_TITLE" | "BAD_AMOUNT" | "BAD_PRODUCT" };

/** 청구 만들기. 이용권 종류를 고르면 이름·금액 비울 때 그 값으로. */
export async function createInvoice(input: CreateInvoice, now = Date.now()): Promise<CreateResult> {
  let productId: string | null = null;
  let title = cleanTitle(input.title);
  let amount = cleanAmount(input.amount);
  if (typeof input.productId === "string" && input.productId) {
    const product = (await readProducts()).find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: "BAD_PRODUCT" };
    productId = product.id;
    title ||= product.name;
    amount ??= cleanAmount(product.price);
  }
  if (!title) return { ok: false, error: "BAD_TITLE" };
  if (amount === null) return { ok: false, error: "BAD_AMOUNT" };
  const due = typeof input.due === "string" && /^\d{8}$/.test(input.due) ? input.due : null;
  const invoice: Invoice = {
    id: newId(),
    account: input.account,
    title,
    amount,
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
export async function buyProduct(account: string, productId: string, now = Date.now()): Promise<CreateResult> {
  const product = (await readProducts()).find((p) => p.id === productId && p.active);
  if (!product || cleanAmount(product.price) === null) return { ok: false, error: "BAD_PRODUCT" };
  const open = (await listMine(account)).find((i) => i.status === "open" && i.by === "self" && i.productId === productId);
  if (open) return { ok: true, invoice: open };
  return createInvoice({ account, title: product.name, amount: product.price, productId, by: "self" }, now);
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

export type ConfirmResult =
  | { ok: true; invoice: Invoice; issued: boolean }
  | { ok: false; error: "NOT_FOUND" | "NOT_OPEN" | "NOT_PAID" | "AMOUNT_MISMATCH" | "PAY_NOT_READY" };

/**
 * 결제 확인: 포트원에서 그 시도를 읽어 PAID·금액·KRW가 맞으면 결제됨 + (이용권 청구면) 이용권 발급.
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
    for (const attempt of tries) {
      const payment = await fetchPayment(keys, attempt, fetcher);
      if (!payment || payment.status !== "PAID") continue;
      if (payment.amount !== invoice.amount || payment.currency !== "KRW") {
        mismatch = true;
        continue;
      }
      invoice.status = "paid";
      invoice.paymentId = attempt;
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

/** 결제 전액 환불(포트원 취소). 발급한 이용권은 한 번도 안 썼으면 지우고, 썼으면 그대로 둔다(관리자가 고침). */
export async function refundInvoice(id: string, keys: PayKeys | null, reason: string, fetcher: Fetcher = fetch, now = Date.now()): Promise<RefundResult> {
  if (!keys) return { ok: false, error: "PAY_NOT_READY" };
  return locked(id, async () => {
    const invoice = await readInvoice(id);
    if (!invoice) return { ok: false, error: "NOT_FOUND" };
    if (invoice.status !== "paid" || !invoice.paymentId) return { ok: false, error: "NOT_PAID" };
    const result = await cancelPayment(keys, invoice.paymentId, reason, fetcher);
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
    return { ok: true, invoice, passRemoved };
  });
}
