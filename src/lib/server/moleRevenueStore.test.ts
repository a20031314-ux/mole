import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { linkSource, readRevenue, readSource, recentRevenue, recordRevenue, unlinkSource } from "./moleRevenueStore.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOV = Date.parse("2026-11-10T00:00:00Z");
const entry = (ref: string, minor: number, at = NOV) => ({ ref, minor, currency: "krw", at });

test("결제 가게를 프로젝트에 이으면 그 가게 매출이 달마다 쌓이고, 같은 건은 한 번, 환불은 빠진다", async () => {
  assert.equal(await recordRevenue("shop-a", entry("pay:x:paid", 1000)), false, "잇기 전 결제는 안 셈");
  await runWithTenant("mole-hq", async () => {
    assert.deepEqual(await linkSource("card1", "shop-a", "owner"), { ok: true });
    assert.equal((await readSource("card1"))?.tenant, "shop-a");
  });
  // 결제는 결제 가게 안에서 난다
  await runWithTenant("shop-a", async () => {
    assert.equal(await recordRevenue("shop-a", entry("pay:i1:paid", 30000)), true);
    assert.equal(await recordRevenue("shop-a", entry("pay:i1:paid", 30000)), false, "같은 결제 두 번");
    assert.equal(await recordRevenue("shop-a", entry("pay:i2:paid", 20000)), true);
    assert.equal(await recordRevenue("shop-a", entry("pay:i2:refund", -20000)), true);
    assert.equal(await recordRevenue("shop-a", { ref: "rc:e9", minor: 100, currency: "usd", at: Date.parse("2026-12-02T00:00:00Z") }), true);
  });
  await runWithTenant("mole-hq", async () => {
    assert.deepEqual(await readRevenue("card1", "2026-11"), { month: "2026-11", won: 30000, count: 2, refunds: 1 });
    const recent = await recentRevenue("card1", Date.parse("2026-12-05T00:00:00Z"), 2);
    assert.deepEqual(recent.map((m) => m.won), [1400, 30000]);
  });
  // 카드가 사는 가게 밖에서는 안 보인다
  assert.equal((await readRevenue("card1", "2026-11")).won, 0);
});

test("결제 가게 하나는 프로젝트 하나에만 — 다른 가게로 옮기거나 끊으면 옛 연결이 풀린다", async () => {
  await runWithTenant("mole-hq", async () => {
    assert.deepEqual(await linkSource("p1", "shop-b", "o1"), { ok: true });
    assert.deepEqual(await linkSource("p2", "shop-b", "o2"), { ok: false, error: "TENANT_LINKED" });
    assert.deepEqual(await linkSource("p1", "shop-c", "o1"), { ok: true });
    assert.deepEqual(await linkSource("p2", "shop-b", "o2"), { ok: true }, "p1이 shop-c로 옮겨 shop-b가 풀림");
    await unlinkSource("p2");
    assert.equal(await readSource("p2"), null);
    assert.deepEqual(await linkSource("p1", "Bad Id", "o1"), { ok: false, error: "BAD_TENANT" });
  });
  assert.equal(await recordRevenue("shop-b", entry("pay:z:paid", 500)), false, "끊은 가게 결제는 안 셈");
});
