import { test } from "node:test";
import assert from "node:assert/strict";
import { addMonth, cancelBilling, chargeDueTenants, chargeTenant, publicBilling, readBilling, registerCard, setMonthlyPrice } from "./billing.ts";
import { createTenant } from "./tenantStore.ts";

// KV 접속 정보 없이 메모리로(kv.ts).
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

type Call = { url: string; method: string; body: Record<string, unknown> | null };

/** 포트원 대신: 빌링키 조회는 ISSUED, 결제는 payOk에 따라. */
function fakePortone(payOk: () => boolean) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.includes("/billing-keys/") && method === "GET") {
      return new Response(JSON.stringify({ status: "ISSUED", methods: [{ card: { name: "테스트카드" } }] }), { status: 200 });
    }
    if (url.includes("/billing-key") && method === "POST") {
      return payOk() ? new Response(JSON.stringify({ payment: { paidAt: "now" } }), { status: 200 }) : new Response(JSON.stringify({ type: "PG_PROVIDER", message: "한도 초과" }), { status: 400 });
    }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  return { calls, fetcher };
}

test("한 달 뒤: 말일은 그 달 말일로", () => {
  assert.equal(new Date(addMonth(Date.UTC(2026, 0, 31))).toISOString().slice(0, 10), "2026-02-28");
  assert.equal(new Date(addMonth(Date.UTC(2026, 10, 13))).toISOString().slice(0, 10), "2026-12-13");
  assert.equal(new Date(addMonth(Date.UTC(2026, 11, 15))).toISOString().slice(0, 10), "2027-01-15");
});

test("카드 등록 → 첫 달 결제 → 한 달 뒤 크론이 결제", async () => {
  process.env.PORTONE_API_SECRET = "test-secret";
  await createTenant({ id: "pay-shop" });
  await setMonthlyPrice("pay-shop", 29000);
  const { calls, fetcher } = fakePortone(() => true);
  const now = Date.UTC(2026, 10, 13);
  const registered = await registerCard("pay-shop", "billing-key-123456", now, fetcher);
  assert.ok(registered.ok);
  const billing = registered.billing;
  assert.equal(billing.status, "active");
  assert.equal(billing.cardLabel, "테스트카드");
  assert.equal(billing.payments.length, 1);
  assert.equal(billing.payments[0].amount, 29000);
  assert.equal(billing.nextChargeAt, addMonth(now));
  const pay = calls.find((call) => call.method === "POST")!;
  assert.deepEqual(pay.body?.amount, { total: 29000 });
  assert.equal(pay.body?.currency, "KRW");
  assert.equal(calls[0].url.endsWith("/billing-keys/billing-key-123456"), true);

  // 결제일 전에는 크론이 건드리지 않는다.
  assert.deepEqual(await chargeDueTenants(now + 1000, fetcher), []);
  const later = addMonth(now) + 1000;
  assert.deepEqual(await chargeDueTenants(later, fetcher), [{ tenant: "pay-shop", ok: true }]);
  assert.equal((await readBilling("pay-shop")).payments.length, 2);
  // 화면으로는 빌링키가 나가지 않는다.
  assert.ok(!JSON.stringify(publicBilling(await readBilling("pay-shop"))).includes("billing-key-123456"));
});

test("결제 실패: 다음 날 다시, 3번 실패하면 멈춤, 성공하면 되살아남", async () => {
  process.env.PORTONE_API_SECRET = "test-secret";
  await createTenant({ id: "fail-shop" });
  await setMonthlyPrice("fail-shop", 10000);
  let ok = false;
  const { fetcher } = fakePortone(() => ok);
  const now = Date.UTC(2026, 10, 13);
  const first = await registerCard("fail-shop", "billing-key-fail01", now, fetcher);
  assert.ok(first.ok);
  assert.equal(first.billing.status, "past_due");
  assert.equal(first.billing.failures, 1);
  assert.equal(first.billing.payments[0].message, "한도 초과");
  let billing = await chargeTenant("fail-shop", now + 86_400_000, fetcher);
  billing = await chargeTenant("fail-shop", now + 2 * 86_400_000, fetcher);
  assert.equal(billing.failures, 3);
  assert.equal(billing.nextChargeAt, null);
  assert.deepEqual(await chargeDueTenants(now + 10 * 86_400_000, fetcher), []);
  // 카드를 바꾸면 바로 다시 결제.
  ok = true;
  const again = await registerCard("fail-shop", "billing-key-fail02", now + 11 * 86_400_000, fetcher);
  assert.ok(again.ok && again.billing.status === "active" && again.billing.failures === 0);
});

test("해지하면 카드가 지워지고 더 결제하지 않음, 다시 등록하면 처음처럼", async () => {
  process.env.PORTONE_API_SECRET = "test-secret";
  await createTenant({ id: "quit-shop" });
  await setMonthlyPrice("quit-shop", 5000);
  const { fetcher, calls } = fakePortone(() => true);
  await registerCard("quit-shop", "billing-key-quit01", Date.UTC(2026, 0, 1), fetcher);
  const canceled = await cancelBilling("quit-shop", fetcher);
  assert.equal(canceled.status, "canceled");
  assert.equal(canceled.billingKey, null);
  assert.ok(calls.some((call) => call.method === "DELETE"));
  assert.deepEqual(await chargeDueTenants(Date.UTC(2026, 5, 1), fetcher), []);
  const back = await registerCard("quit-shop", "billing-key-quit02", Date.UTC(2026, 5, 2), fetcher);
  assert.ok(back.ok && back.billing.status === "active");
});

test("키가 없으면 결제 꺼짐, 이상한 빌링키는 거절", async () => {
  delete process.env.PORTONE_API_SECRET;
  assert.deepEqual(await registerCard("pay-shop", "billing-key-xxxxxx"), { ok: false, error: "BILLING_DISABLED" });
  process.env.PORTONE_API_SECRET = "test-secret";
  assert.deepEqual(await registerCard("pay-shop", "<script>"), { ok: false, error: "BAD_BILLING_KEY" });
});
