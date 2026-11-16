import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { openSecret, payKeysFor, savePayKeys, sealSecret, type PayKeys } from "@community/core/server/memberPay.ts";
import { buyProduct, cancelInvoice, confirmInvoice, createInvoice, listAll, listMine, refundInvoice, startAttempt } from "./payStore.ts";
import { readPasses, saveProduct } from "./bookStore.ts";
import { cleanProduct } from "../book/rules.ts";
import { overdue } from "../pay/rules.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const A = "lb_" + "a".repeat(24);
const OWNER = "lb_" + "o".repeat(24);
const KEYS: PayKeys = { storeId: "store-x", channelKey: "channel-key-x", secret: "test-secret", source: "tenant" };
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

test("환불: 포트원 취소 + 안 쓴 이용권은 지움, 결제 전 취소", async () => {
  await runWithTenant("pay-c", async () => {
    await saveProduct(TEN);
    const bought = await buyProduct(A, TEN.id);
    assert.ok(bought.ok && bought.invoice.by === "self");
    const same = await buyProduct(A, TEN.id);
    assert.ok(same.ok && same.invoice.id === bought.invoice.id, "결제 전 구매는 하나만");
    const s = await startAttempt(bought.invoice.id, A);
    assert.ok(s.ok);
    const pg = fakePortone({ [s.paymentId]: { status: "PAID", amount: 300000 } });
    await confirmInvoice(bought.invoice.id, KEYS, s.paymentId, pg.fetcher);
    const refund = await refundInvoice(bought.invoice.id, KEYS, "단순 변심", pg.fetcher);
    assert.ok(refund.ok && refund.passRemoved && refund.invoice.status === "refunded");
    assert.deepEqual(pg.cancels, [s.paymentId]);
    assert.equal((await readPasses(A)).length, 0);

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
