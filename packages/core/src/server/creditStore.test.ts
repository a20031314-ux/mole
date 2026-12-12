import assert from "node:assert/strict";
import test from "node:test";

delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const { addCredits, daysUntilEmpty, isWalletId, readCreditDays, readCredits, refundCredits, spendCredits } = await import("./creditStore.ts");

const originalWarn = console.warn;
console.warn = () => {};
test.after(() => {
  console.warn = originalWarn;
});

const NOW = Date.UTC(2026, 11, 10, 3);
const NEXT_MONTH = Date.UTC(2027, 0, 5, 3);

test("지갑 id 모양", () => {
  assert.equal(isWalletId("card_abc-1"), true);
  assert.equal(isWalletId(""), false);
  assert.equal(isWalletId("a:b"), false);
  assert.equal(isWalletId(12), false);
});

test("무료를 먼저 쓰고, 달이 바뀌면 무료가 다시 찬다", async () => {
  const w = "w-free";
  assert.deepEqual(await readCredits(w, 10, NOW), { free: 10, paid: 0, total: 10 });
  const first = await spendCredits(w, 6, 10, NOW);
  assert.ok(first.ok);
  assert.deepEqual(first.take, { wallet: w, month: "2026-12", free: 6, paid: 0, day: "2026-12-10", label: "etc" });
  assert.deepEqual(first.balance, { free: 4, paid: 0, total: 4 });
  const short = await spendCredits(w, 6, 10, NOW);
  assert.equal(short.ok, false);
  assert.equal(!short.ok && short.error, "CREDITS_SHORT");
  assert.deepEqual(await readCredits(w, 10, NOW), { free: 4, paid: 0, total: 4 }, "모자라면 아무것도 깎지 않는다");
  assert.deepEqual(await readCredits(w, 10, NEXT_MONTH), { free: 10, paid: 0, total: 10 });
});

test("무료가 모자라면 충전 칸에서 나머지를 뺀다", async () => {
  const w = "w-mix";
  assert.equal(await addCredits(w, 20), 20);
  const spent = await spendCredits(w, 8, 5, NOW);
  assert.ok(spent.ok);
  assert.deepEqual(spent.ok && spent.take, { wallet: w, month: "2026-12", free: 5, paid: 3, day: "2026-12-10", label: "etc" });
  assert.deepEqual(await readCredits(w, 5, NOW), { free: 0, paid: 17, total: 17 });
  const all = await spendCredits(w, 18, 5, NOW);
  assert.equal(all.ok, false);
  assert.deepEqual(await readCredits(w, 5, NOW), { free: 0, paid: 17, total: 17 });
});

test("실패하면 뺀 그대로 돌려준다", async () => {
  const w = "w-refund";
  await addCredits(w, 10);
  const spent = await spendCredits(w, 7, 3, NOW);
  assert.ok(spent.ok);
  if (spent.ok) await refundCredits(spent.take);
  assert.deepEqual(await readCredits(w, 3, NOW), { free: 3, paid: 10, total: 13 });
});

test("0 크레딧은 늘 통과, 잘못된 지갑은 막는다", async () => {
  const zero = await spendCredits("w-zero", 0, 0, NOW);
  assert.ok(zero.ok);
  const bad = await spendCredits("나쁜:지갑", 1, 10, NOW);
  assert.equal(!bad.ok && bad.error, "BAD_WALLET");
});

test("날마다 기능별로 쓴 양을 쌓고, 실패해 돌려준 것은 뺀다", async () => {
  const w = "w-days";
  const DAY = 24 * 60 * 60 * 1000;
  assert.ok((await spendCredits(w, 2, 100, NOW - 2 * DAY, "group")).ok);
  assert.ok((await spendCredits(w, 1, 100, NOW, "draft")).ok);
  assert.ok((await spendCredits(w, 3, 100, NOW, "draft")).ok);
  const failed = await spendCredits(w, 5, 100, NOW, "summary");
  if (failed.ok) await refundCredits(failed.take);
  assert.ok((await spendCredits(w, 1, 100, NOW, "이상한:이름")).ok);
  const days = await readCreditDays(w, 3, NOW);
  assert.deepEqual(days.map((d) => d.day), ["2026-12-08", "2026-12-09", "2026-12-10"]);
  assert.deepEqual(days[0].byLabel, { group: 2 });
  assert.equal(days[1].total, 0);
  assert.deepEqual(days[2].byLabel, { draft: 4, etc: 1 });
  assert.equal(daysUntilEmpty(30, days), 12, "3일에 7 → 하루 약 2.3, 30이면 12일");
  assert.equal(daysUntilEmpty(30, [{ day: "x", byLabel: {}, total: 0 }]), null);
});
