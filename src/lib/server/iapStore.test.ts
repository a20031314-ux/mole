import { test } from "node:test";
import assert from "node:assert/strict";
import { claimPurchases, entitlementsOf, forgetEntitlements, hasEntitlement, iapConfigured, type Fetcher } from "./iapStore.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.parse("2026-12-11T00:00:00Z");
const A = "lb_" + "a".repeat(24);

function fake(body: unknown, status = 200): Fetcher & { calls: number } {
  const f = (async () => {
    f.calls++;
    return { ok: status < 400, status, json: async () => body };
  }) as Fetcher & { calls: number };
  f.calls = 0;
  return f;
}

test("키가 없으면 알 수 없음(null) — 산 게 없음과 다르다", async () => {
  delete process.env.IAP_REVENUECAT_SECRET_KEY;
  assert.equal(iapConfigured(), false);
  assert.equal(await entitlementsOf("lb_nokey", fake({})), null);
});

test("권한 조회는 5분 캐시, 웹훅이 지우면 다시 묻는다", async () => {
  process.env.IAP_REVENUECAT_SECRET_KEY = "sk_test";
  const f = fake({ subscriber: { entitlements: { premium: { expires_date: "2027-01-01T00:00:00Z", product_identifier: "monthly" } } } });
  assert.deepEqual((await entitlementsOf(A, f, NOW))?.map((e) => e.id), ["premium"]);
  assert.equal(await hasEntitlement(A, "premium", f), true);
  assert.equal(f.calls, 1);
  await forgetEntitlements([A]);
  await entitlementsOf(A, f, NOW);
  assert.equal(f.calls, 2);
});

test("RevenueCat 장애는 null, 처음 보는 계정(404)은 빈 목록", async () => {
  process.env.IAP_REVENUECAT_SECRET_KEY = "sk_test";
  assert.equal(await entitlementsOf("lb_down", fake({}, 500), NOW), null);
  assert.deepEqual(await entitlementsOf("lb_new", fake({}, 404), NOW), []);
});

test("한 번 산 것은 거래마다 한 번만 지급", async () => {
  process.env.IAP_REVENUECAT_SECRET_KEY = "sk_test";
  const f = fake({ subscriber: { non_subscriptions: { credits_100: [{ id: "tx-1", purchase_date: "2026-12-10T00:00:00Z" }] } } });
  assert.deepEqual((await claimPurchases(A, f, NOW))?.map((p) => p.transactionId), ["tx-1"]);
  assert.deepEqual(await claimPurchases(A, f, NOW), []);
});
