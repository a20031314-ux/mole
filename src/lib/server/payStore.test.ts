import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { openSecret, payCurrency, payKeysFor, payKeysStatus, savePayKeys, saveStripeKeys, sealSecret, type PayKeys } from "@community/core/server/memberPay.ts";
import { signStripePayload } from "@community/core/server/stripePay.ts";
import { buyProduct, cancelInvoice, confirmInvoice, createInvoice, handleStripeWebhook, listAll, listMine, refundInvoice, startAttempt, startCheckout } from "./payStore.ts";
import { readPasses, saveProduct } from "./bookStore.ts";
import { cleanProduct } from "../book/rules.ts";
import { overdue } from "../pay/rules.ts";
import { monthKst } from "../ideas/moleRevenue.ts";
import { linkSource, readRevenue } from "./moleRevenueStore.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const A = "lb_" + "a".repeat(24);
const OWNER = "lb_" + "o".repeat(24);
const KEYS: PayKeys = { provider: "portone", storeId: "store-x", channelKey: "channel-key-x", secret: "test-secret", source: "tenant" };
const TEN_USD = cleanProduct({ id: "ten-usd", name: "10 classes", kind: "count", count: 10, days: 90, price: 49 }, "x")!;
const TEN = cleanProduct({ id: "ten", name: "10회권", kind: "count", count: 10, days: 90, price: 300000 }, "x")!;

/** 포트원 흉내: paymentId → { status, amount, currency }. 취소는 cancels에 남김. */
function fakePortone(payments: Record<string, { status: string; amount: number; currency?: string }>) {
  const cancels: string[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string>)?.Authorization;
    assert.equal(auth, "PortOne test-secret", "가게 비밀 키로 부름");
    const id = decodeURIComponent(url.split("/payments/")[1].split("/")[0]);
    if (url.endsWith("/cancel")) {
      cancels.push(id);
      return new Response("{}", { status: 200 });
    }
    const p = payments[id];
    if (!p) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ status: p.status, amount: { total: p.amount }, currency: p.currency ?? "KRW", paidAt: "2026-11-16T01:00:00Z", method: { card: { name: "테스트카드" } } }), { status: 200 });
  }) as typeof fetch;
  return { fetcher, cancels };
}

test("청구 → 결제 시도 → 포트원 확인(PAID·금액) → 결제됨 + 이용권 자동 발급, 두 번 확인해도 한 번", async () => {
  await runWithTenant("pay-a", async () => {
    await saveProduct(TEN);
    const made = await createInvoice({ account: A, title: "", amount: undefined, productId: TEN.id, due: "20261120", by: OWNER });
    assert.ok(made.ok);
    const invoice = made.invoice;
    assert.equal(invoice.title, "10회권");
    assert.equal(invoice.amount, 300000);
    assert.ok(overdue(invoice, "20261121") && !overdue(invoice, "20261120"));

    assert.deepEqual(await startAttempt(invoice.id, OWNER), { ok: false, error: "NOT_FOUND" }, "남의 청구는 못 냄");
    const start = await startAttempt(invoice.id, A);
    assert.ok(start.ok);
    const { fetcher } = fakePortone({ [start.paymentId]: { status: "PAID", amount: 300000 } });

    const done = await confirmInvoice(invoice.id, KEYS, start.paymentId, fetcher);
    assert.ok(done.ok && done.issued && done.invoice.status === "paid");
    assert.equal(done.invoice.method, "테스트카드");
    const passes = await readPasses(A);
    assert.equal(passes.length, 1);
    assert.equal(passes[0].left, 10);
    const again = await confirmInvoice(invoice.id, KEYS, start.paymentId, fetcher);
    assert.ok(again.ok && !again.issued);
    assert.equal((await readPasses(A)).length, 1, "이용권은 한 장");
    assert.equal((await listMine(A)).length, 1);
  });
});

test("금액이 다르거나 결제 안 됐거나 모르는 paymentId면 결제됨으로 안 바뀜", async () => {
  await runWithTenant("pay-b", async () => {
    const made = await createInvoice({ account: A, title: "11월 회비", amount: 30000, by: OWNER });
    assert.ok(made.ok);
    const s1 = await startAttempt(made.invoice.id, A);
    assert.ok(s1.ok);
    const cheap = fakePortone({ [s1.paymentId]: { status: "PAID", amount: 100 } });
    assert.deepEqual(await confirmInvoice(made.invoice.id, KEYS, s1.paymentId, cheap.fetcher), { ok: false, error: "AMOUNT_MISMATCH" });
    const ready = fakePortone({ [s1.paymentId]: { status: "READY", amount: 30000 } });
    assert.deepEqual(await confirmInvoice(made.invoice.id, KEYS, s1.paymentId, ready.fetcher), { ok: false, error: "NOT_PAID" });
    const other = fakePortone({ "pay-someone-else": { status: "PAID", amount: 30000 } });
    assert.deepEqual(await confirmInvoice(made.invoice.id, KEYS, "pay-someone-else", other.fetcher), { ok: false, error: "NOT_PAID" }, "이 청구의 시도가 아니면 안 봄");
    assert.deepEqual(await confirmInvoice(made.invoice.id, null, s1.paymentId, ready.fetcher), { ok: false, error: "PAY_NOT_READY" });
    // paymentId 없이: 최근 시도부터 확인(창을 닫아 버린 경우)
    const paid = fakePortone({ [s1.paymentId]: { status: "PAID", amount: 30000 } });
    const done = await confirmInvoice(made.invoice.id, KEYS, undefined, paid.fetcher);
    assert.ok(done.ok && !done.issued, "이용권 없는 청구");
  });
});

test("환불: 포트원 취소 + 안 쓴 이용권은 지움, 결제 전 취소 — 이어진 mole 프로젝트 매출은 더했다 뺌", async () => {
  await runWithTenant("mole-pay", () => linkSource("proj", "pay-c", OWNER));
  await runWithTenant("pay-c", async () => {
    await saveProduct(TEN);
    const bought = await buyProduct(A, TEN.id);
    assert.ok(bought.ok && bought.invoice.by === "self");
    const same = await buyProduct(A, TEN.id);
    assert.ok(same.ok && same.invoice.id === bought.invoice.id, "결제 전 구매는 하나만");
    const s = await startAttempt(bought.invoice.id, A);
    assert.ok(s.ok);
    const pg = fakePortone({ [s.paymentId]: { status: "PAID", amount: 300000 } });
    const paid = await confirmInvoice(bought.invoice.id, KEYS, s.paymentId, pg.fetcher);
    assert.ok(paid.ok);
    const month = monthKst(paid.invoice.paidAt!);
    assert.equal((await runWithTenant("mole-pay", () => readRevenue("proj", month))).won, 300000);
    const refund = await refundInvoice(bought.invoice.id, KEYS, "단순 변심", pg.fetcher);
    assert.ok(refund.ok && refund.passRemoved && refund.invoice.status === "refunded");
    assert.deepEqual(pg.cancels, [s.paymentId]);
    assert.equal((await readPasses(A)).length, 0);
    const after = await runWithTenant("mole-pay", () => readRevenue("proj", month));
    assert.equal(after.won, 300000 - 300000 * (monthKst(refund.invoice.closedAt!) === month ? 1 : 0));

    const open = await createInvoice({ account: A, title: "참가비", amount: 5000, by: OWNER });
    assert.ok(open.ok);
    assert.equal((await cancelInvoice(open.invoice.id))?.status, "canceled");
    assert.equal(await cancelInvoice(open.invoice.id), null, "두 번 취소 안 됨");
    assert.equal((await listAll()).length, 2);
    assert.deepEqual(await createInvoice({ account: A, title: "x", amount: 50, by: OWNER }), { ok: false, error: "BAD_AMOUNT" });
  });
});

test("가게 PG 키: 비밀 키는 암호화 저장, 공유 서버에서 환경 변수 키는 기본 가게만", async () => {
  const before = process.env.PAY_KEYS_SECRET;
  delete process.env.PAY_KEYS_SECRET;
  assert.deepEqual(await savePayKeys("shop-k", { storeId: "store-1", channelKey: "channel-key-1", secret: "s" }), { ok: false, error: "PAY_KEYS_SECRET_MISSING" });
  process.env.PAY_KEYS_SECRET = "x".repeat(40);
  const sealed = sealSecret("abc")!;
  assert.ok(!sealed.includes("abc"));
  assert.equal(openSecret(sealed), "abc");
  assert.deepEqual(await savePayKeys("shop-k", { storeId: "store-1", channelKey: "channel-key-1", secret: "real-secret" }), { ok: true });
  assert.equal((await payKeysFor("shop-k"))?.secret, "real-secret");
  const env = { PAY_PORTONE_API_SECRET: "env", NEXT_PUBLIC_PAY_PORTONE_STORE_ID: "store-e", NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY: "channel-key-e" };
  assert.equal(await payKeysFor("other-shop", env), null, "공유 서버: 다른 가게는 환경 변수 키를 안 씀");
  assert.equal((await payKeysFor("main", env))?.source, "env");
  assert.equal((await payKeysFor("other-shop", { ...env, PAY_ENV_ALL_TENANTS: "1" }))?.source, "env");
  if (before === undefined) delete process.env.PAY_KEYS_SECRET;
  else process.env.PAY_KEYS_SECRET = before;
});

// ── Stripe ──

const STRIPE: PayKeys = { provider: "stripe", secret: "sk_test_shop", webhookSecret: "whsec_shop", currency: "usd", source: "tenant" };

/** Stripe 흉내: 세션 만들기·읽기·환불. sessions[세션] = { paid, amount, currency, invoice }. */
function fakeStripe() {
  const sessions: Record<string, { paid: boolean; amount: number; currency: string; invoice: string }> = {};
  const refunds: string[] = [];
  const created: URLSearchParams[] = [];
  let n = 0;
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    assert.equal((init?.headers as Record<string, string>)?.Authorization, "Bearer sk_test_shop", "가게 Stripe 비밀 키로 부름");
    if (url.endsWith("/v1/checkout/sessions") && init?.method === "POST") {
      const body = new URLSearchParams(String(init.body));
      created.push(body);
      const id = `cs_test_${++n}`;
      sessions[id] = { paid: false, amount: Number(body.get("line_items[0][price_data][unit_amount]")), currency: body.get("line_items[0][price_data][currency]")!, invoice: body.get("metadata[invoice]")! };
      return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
    }
    if (url.endsWith("/v1/refunds")) {
      refunds.push(new URLSearchParams(String(init?.body)).get("payment_intent")!);
      return Response.json({ id: "re_1" });
    }
    const id = decodeURIComponent(url.split("/v1/checkout/sessions/")[1] ?? "");
    const s = sessions[id];
    if (!s) return Response.json({ error: { message: "No such checkout.session" } }, { status: 404 });
    return Response.json({
      id,
      status: s.paid ? "complete" : "open",
      payment_status: s.paid ? "paid" : "unpaid",
      amount_total: s.amount,
      currency: s.currency,
      metadata: { invoice: s.invoice },
      payment_intent: s.paid ? `pi_${id}` : null,
      payment_method_types: ["card"],
    });
  }) as typeof fetch;
  return { fetcher, sessions, refunds, created };
}

test("Stripe: 달러 청구 → Checkout Session(서버가 금액·통화·청구 id를 정함) → 결제 확인 → 이용권 발급 → 환불", async () => {
  await runWithTenant("pay-s", async () => {
    await saveProduct(TEN_USD);
    const bought = await buyProduct(A, TEN_USD.id, Date.now(), "usd");
    assert.ok(bought.ok);
    assert.equal(bought.invoice.amount, 4900, "이용권 $49 → 4900센트");
    assert.equal(bought.invoice.currency, "usd");
    const stripe = fakeStripe();
    const urls = { successUrl: "https://app.test/pay?i=x&stripe={CHECKOUT_SESSION_ID}", cancelUrl: "https://app.test/pay?i=x" };
    assert.deepEqual(await startCheckout(bought.invoice.id, OWNER, STRIPE, urls, stripe.fetcher), { ok: false, error: "NOT_FOUND" }, "남의 청구는 못 냄");
    const start = await startCheckout(bought.invoice.id, A, STRIPE, urls, stripe.fetcher);
    assert.ok(start.ok);
    assert.equal(stripe.created[0].get("line_items[0][price_data][unit_amount]"), "4900");
    assert.equal(stripe.created[0].get("line_items[0][price_data][currency]"), "usd");
    assert.equal(stripe.created[0].get("success_url"), urls.successUrl);

    assert.deepEqual(await confirmInvoice(bought.invoice.id, STRIPE, start.sessionId, stripe.fetcher), { ok: false, error: "NOT_PAID" }, "아직 결제 전");
    stripe.sessions[start.sessionId].paid = true;
    const done = await confirmInvoice(bought.invoice.id, STRIPE, start.sessionId, stripe.fetcher);
    assert.ok(done.ok && done.issued && done.invoice.status === "paid");
    assert.equal(done.invoice.paymentRef, `pi_${start.sessionId}`);
    assert.equal((await readPasses(A)).length, 1);

    const refund = await refundInvoice(bought.invoice.id, STRIPE, "changed mind", stripe.fetcher);
    assert.ok(refund.ok && refund.passRemoved);
    assert.deepEqual(stripe.refunds, [`pi_${start.sessionId}`]);
  });
});

test("Stripe: 금액·통화·청구 id가 다른 세션, 통화가 다른 예전 청구는 결제됨이 안 됨", async () => {
  await runWithTenant("pay-s2", async () => {
    const made = await createInvoice({ account: A, title: "Dues", amount: 3000, by: OWNER, currency: "usd" });
    const other = await createInvoice({ account: A, title: "Other", amount: 3000, by: OWNER, currency: "usd" });
    assert.ok(made.ok && other.ok);
    const stripe = fakeStripe();
    const urls = { successUrl: "https://app.test/s", cancelUrl: "https://app.test/c" };
    const s1 = await startCheckout(made.invoice.id, A, STRIPE, urls, stripe.fetcher);
    const s2 = await startCheckout(other.invoice.id, A, STRIPE, urls, stripe.fetcher);
    assert.ok(s1.ok && s2.ok);
    // 다른 청구의 세션을 이 청구 시도로 끼워 넣어도(같은 금액) 청구 id가 달라 안 받음
    stripe.sessions[s2.sessionId].paid = true;
    stripe.sessions[s1.sessionId] = { ...stripe.sessions[s2.sessionId] };
    assert.deepEqual(await confirmInvoice(made.invoice.id, STRIPE, s1.sessionId, stripe.fetcher), { ok: false, error: "AMOUNT_MISMATCH" });
    stripe.sessions[s1.sessionId] = { paid: true, amount: 3000, currency: "eur", invoice: made.invoice.id };
    assert.deepEqual(await confirmInvoice(made.invoice.id, STRIPE, s1.sessionId, stripe.fetcher), { ok: false, error: "AMOUNT_MISMATCH" }, "통화가 다르면 안 됨");

    const won = await createInvoice({ account: A, title: "옛 청구", amount: 30000, by: OWNER });
    assert.ok(won.ok);
    assert.deepEqual(await startCheckout(won.invoice.id, A, STRIPE, urls, stripe.fetcher), { ok: false, error: "CURRENCY_MISMATCH" });
  });
});

test("Stripe 웹훅: 서명 맞고 결제 끝 이벤트면 세션을 다시 읽어 결제됨, 서명 틀리면 400", async () => {
  await runWithTenant("pay-s3", async () => {
    const made = await createInvoice({ account: A, title: "Dues", amount: 3000, by: OWNER, currency: "usd" });
    assert.ok(made.ok);
    const stripe = fakeStripe();
    const s = await startCheckout(made.invoice.id, A, STRIPE, { successUrl: "https://app.test/s", cancelUrl: "https://app.test/c" }, stripe.fetcher);
    assert.ok(s.ok);
    const now = Math.floor(Date.now() / 1000);
    const event = (type: string) => JSON.stringify({ type, data: { object: { id: s.sessionId, metadata: { invoice: made.invoice.id } } } });

    const forged = await handleStripeWebhook(event("checkout.session.completed"), signStripePayload(event("checkout.session.completed"), "whsec_wrong", now), STRIPE, stripe.fetcher, now);
    assert.equal(forged.status, 400);
    const ignored = await handleStripeWebhook(event("customer.created"), signStripePayload(event("customer.created"), "whsec_shop", now), STRIPE, stripe.fetcher, now);
    assert.deepEqual(ignored, { status: 200, body: { ignored: true } });
    // 본문이 "결제 끝"이라고 해도 Stripe에서 다시 읽어 아직 결제 전이면 결제됨으로 안 바뀜
    const early = await handleStripeWebhook(event("checkout.session.completed"), signStripePayload(event("checkout.session.completed"), "whsec_shop", now), STRIPE, stripe.fetcher, now);
    assert.deepEqual(early, { status: 200, body: { paid: false, error: "NOT_PAID" } });
    stripe.sessions[s.sessionId].paid = true;
    const ok = await handleStripeWebhook(event("checkout.session.completed"), signStripePayload(event("checkout.session.completed"), "whsec_shop", now), STRIPE, stripe.fetcher, now);
    assert.deepEqual(ok, { status: 200, body: { paid: true, issued: false } });
    assert.equal((await listMine(A)).find((i) => i.id === made.invoice.id)?.status, "paid");
    assert.equal((await handleStripeWebhook("{}", null, KEYS, stripe.fetcher, now)).status, 404, "포트원 가게에는 Stripe 웹훅 없음");
  });
});

test("가게 Stripe 키: 모양 확인·암호화 저장·test/live 표시, 포트원 키를 대신함, 환경 변수 Stripe", async () => {
  const before = process.env.PAY_KEYS_SECRET;
  process.env.PAY_KEYS_SECRET = "y".repeat(40);
  assert.deepEqual(await saveStripeKeys("shop-st", { secret: "pk_test_abc", currency: "usd" }), { ok: false, error: "BAD_KEYS" }, "공개 키는 안 받음");
  assert.deepEqual(await saveStripeKeys("shop-st", { secret: "sk_test_abc", currency: "xyz" }), { ok: false, error: "BAD_KEYS" });
  assert.deepEqual(await saveStripeKeys("shop-st", { currency: "usd" }), { ok: false, error: "BAD_KEYS" }, "처음엔 비밀 키 필요");
  assert.deepEqual(await savePayKeys("shop-st", { storeId: "store-1", channelKey: "channel-key-1", secret: "portone" }), { ok: true });
  assert.deepEqual(await saveStripeKeys("shop-st", { secret: "sk_test_abc", webhookSecret: "whsec_def", currency: "EUR" }), { ok: true });
  const keys = await payKeysFor("shop-st");
  assert.deepEqual(keys, { provider: "stripe", secret: "sk_test_abc", webhookSecret: "whsec_def", currency: "eur", source: "tenant" });
  const status = await payKeysStatus("shop-st");
  assert.ok(status?.provider === "stripe" && status.mode === "test" && status.hasWebhook);
  assert.ok(!JSON.stringify(status).includes("sk_test_abc"), "운영자 화면에도 비밀 키는 안 나감");
  assert.deepEqual(await saveStripeKeys("shop-st", { currency: "gbp" }), { ok: true }, "비밀 키 비우면 그대로");
  assert.equal((await payKeysFor("shop-st"))?.secret, "sk_test_abc");
  assert.equal(payCurrency(await payKeysFor("shop-st")), "gbp");
  const env = { PAY_STRIPE_SECRET_KEY: "sk_test_env" };
  const fromEnv = await payKeysFor("main", env);
  assert.ok(fromEnv?.provider === "stripe" && fromEnv.currency === "usd" && fromEnv.webhookSecret === "");
  assert.equal(await payKeysFor("other-shop", env), null);
  if (before === undefined) delete process.env.PAY_KEYS_SECRET;
  else process.env.PAY_KEYS_SECRET = before;
});
