import { test } from "node:test";
import assert from "node:assert/strict";
import { createCheckoutSession, fetchCheckoutSession, signStripePayload, stripeForm, verifyStripeSignature } from "./stripePay.ts";
import { cleanCurrency, formatMoney, toMinor } from "../money.ts";

test("Stripe 폼 인코딩: 중첩·배열", () => {
  const body = new URLSearchParams(stripeForm({ mode: "payment", line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 2950 } }], metadata: { invoice: "abc" }, skip: undefined }));
  assert.equal(body.get("mode"), "payment");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "2950");
  assert.equal(body.get("metadata[invoice]"), "abc");
  assert.equal(body.has("skip"), false);
});

test("웹훅 서명: 맞는 서명만, 5분 넘은 서명·바뀐 본문·다른 비밀 값은 거절", () => {
  const secret = "whsec_test123";
  const payload = '{"type":"checkout.session.completed"}';
  const now = 1_800_000_000;
  const header = signStripePayload(payload, secret, now);
  assert.ok(verifyStripeSignature(payload, header, secret, now));
  assert.ok(verifyStripeSignature(payload, `${header},v1=${"0".repeat(64)}`, secret, now), "여러 서명 중 하나만 맞아도 됨(비밀 값 교체 중)");
  assert.ok(!verifyStripeSignature(payload + " ", header, secret, now), "본문이 바뀌면 안 됨");
  assert.ok(!verifyStripeSignature(payload, header, "whsec_other", now));
  assert.ok(!verifyStripeSignature(payload, header, secret, now + 301), "오래된 서명");
  assert.ok(!verifyStripeSignature(payload, null, secret, now));
  assert.ok(!verifyStripeSignature(payload, "t=abc,v1=zz", secret, now));
});

test("Checkout Session 만들기·읽기: 비밀 키·멱등 키로 부르고 결과를 한 모양으로", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    if (init?.method === "POST") return Response.json({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    return Response.json({ status: "complete", payment_status: "paid", amount_total: 2950, currency: "usd", metadata: { invoice: "inv" }, payment_intent: "pi_1", payment_method_types: ["card"] });
  }) as typeof fetch;
  const made = await createCheckoutSession("sk_test_x", { invoiceId: "inv", attempt: "pay-inv-1", title: "Monthly", amount: 2950, currency: "usd", successUrl: "https://a/s", cancelUrl: "https://a/c", customerRef: "acc" }, fetcher);
  assert.deepEqual(made, { ok: true, id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer sk_test_x");
  assert.equal(headers["Idempotency-Key"], "pay-inv-1");
  assert.ok(calls[0].url.endsWith("/v1/checkout/sessions"));
  const s = await fetchCheckoutSession("sk_test_x", "cs_test_1", fetcher);
  assert.deepEqual(s, { status: "PAID", amount: 2950, currency: "USD", invoice: "inv", paymentIntent: "pi_1", method: "card" });
  assert.equal(await fetchCheckoutSession("sk_test_x", "../evil", fetcher), null, "세션 id 모양이 아니면 안 부름");
});

test("통화: 가장 작은 단위로 바꾸고 표시", () => {
  assert.equal(toMinor(29.5, "usd"), 2950);
  assert.equal(toMinor(19.99, "eur"), 1999);
  assert.equal(toMinor(3000, "jpy"), 3000);
  assert.equal(formatMoney(2950, "usd"), "$29.50");
  assert.equal(formatMoney(30000), "30,000원");
  assert.equal(formatMoney(500, "jpy"), "¥500");
  assert.equal(cleanCurrency("USD"), "usd");
  assert.equal(cleanCurrency("xyz"), null);
});
