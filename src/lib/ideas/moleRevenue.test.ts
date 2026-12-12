import { test } from "node:test";
import assert from "node:assert/strict";
import { monthIncrement, monthKst, payEntry, rcEntry, recentMonths, wonOf } from "./moleRevenue.ts";

const DEC_1_KST = Date.parse("2026-11-30T15:30:00Z"); // 한국 12월 1일 00:30

test("원 환산·한국 시각 달·최근 달", () => {
  assert.equal(wonOf(30000, "krw"), 30000);
  assert.equal(wonOf(-1000, "KRW"), -1000);
  assert.equal(wonOf(499, "usd"), 6986, "센트 → 달러 × 1400");
  assert.equal(wonOf(100, "jpy"), 950);
  assert.equal(wonOf(100, "xyz"), null);
  assert.equal(monthKst(DEC_1_KST), "2026-12");
  assert.deepEqual(recentMonths(DEC_1_KST, 3), ["2026-12", "2026-11", "2026-10"]);
  assert.deepEqual(recentMonths(Date.parse("2027-01-10T00:00:00Z"), 2), ["2027-01", "2026-12"]);
});

test("회원 결제: 결제됨 +, 환불 −, 같은 청구라도 ref가 다름", () => {
  const inv = { id: "inv1", amount: 50000, currency: "krw", paidAt: 10, closedAt: 20 };
  assert.deepEqual(payEntry(inv, "paid", 99), { ref: "pay:inv1:paid", minor: 50000, currency: "krw", at: 10 });
  assert.deepEqual(payEntry(inv, "refund", 99), { ref: "pay:inv1:refund", minor: -50000, currency: "krw", at: 20 });
  assert.deepEqual(monthIncrement(payEntry(inv, "refund", 99)), { won: -50000, n: 0, refund: 1, "cur:krw": -50000 });
});

test("RevenueCat: 원이면 현지 가격, 아니면 USD — 스토어 몫 빼고, 시험 결제·가격 없는 취소는 안 셈", () => {
  const ev = (event: Record<string, unknown>) => ({ event: { id: "e1", type: "INITIAL_PURCHASE", environment: "PRODUCTION", event_timestamp_ms: 5, ...event } });
  assert.deepEqual(rcEntry(ev({ price: 3.5, price_in_purchased_currency: 4900, currency: "KRW", takehome_percentage: 0.85 }), 0), { ref: "rc:e1", minor: 4165, currency: "krw", at: 5 });
  assert.deepEqual(rcEntry(ev({ type: "RENEWAL", price: 9.99, currency: "USD", takehome_percentage: 0.7 }), 0), { ref: "rc:e1", minor: 699, currency: "usd", at: 5 });
  assert.deepEqual(rcEntry(ev({ type: "CANCELLATION", price: -3.5, price_in_purchased_currency: -4900, currency: "KRW" }), 0)?.minor, -4900, "환불");
  assert.equal(rcEntry(ev({ type: "CANCELLATION", price: 0 }), 0), null, "그냥 해지");
  assert.equal(rcEntry(ev({ price: 3.5, environment: "SANDBOX" }), 0), null);
  assert.equal(rcEntry(ev({ type: "EXPIRATION", price: 3.5 }), 0), null);
  assert.equal(rcEntry({ event: { type: "RENEWAL", price: 1 } }, 0), null, "id 없음");
  assert.equal(rcEntry(null, 0), null);
});
