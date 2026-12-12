import assert from "node:assert/strict";
import test from "node:test";

delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const { cancelDeposit, confirmDeposit, createDeposit, matchDeposit, openDeposits, parseDepositText, strayDeposits, dismissStray, walletDeposits, OPEN_PER_WALLET } = await import("./depositStore.ts");
const { readCredits } = await import("./creditStore.ts");
const { runWithTenant } = await import("./tenant.ts");

const originalWarn = console.warn;
console.warn = () => {};
test.after(() => {
  console.warn = originalWarn;
});

const NOW = Date.UTC(2026, 11, 11, 3);
const HOUR = 60 * 60 * 1000;

test("신청마다 금액이 다르고, 가격보다 1~99원 적다", async () => {
  const amounts = new Set<number>();
  for (let i = 0; i < 3; i++) {
    const made = await createDeposit({ tenant: "main", wallet: `w-amt-${i}`, credits: 500, price: 5000, by: "acc1" }, NOW);
    assert.ok(made.ok);
    if (!made.ok) return;
    assert.ok(made.request.amount >= 4901 && made.request.amount <= 4999);
    assert.match(made.request.code, /^\d{4}$/);
    amounts.add(made.request.amount);
  }
  assert.equal(amounts.size, 3);
});

test("지갑마다 열린 신청은 몇 개까지", async () => {
  for (let i = 0; i < OPEN_PER_WALLET; i++) assert.ok((await createDeposit({ tenant: "main", wallet: "w-many", credits: 100, price: 1000, by: "a" }, NOW)).ok);
  const over = await createDeposit({ tenant: "main", wallet: "w-many", credits: 100, price: 1000, by: "a" }, NOW);
  assert.equal(!over.ok && over.error, "TOO_MANY_OPEN");
  assert.equal((await createDeposit({ tenant: "main", wallet: "w-many", credits: 0, price: 1000, by: "a" }, NOW)).ok, false);
});

test("입금 알림 금액이 맞으면 그 가게 지갑에 크레딧이 들어간다(한 번만)", async () => {
  const made = await createDeposit({ tenant: "shop-a", wallet: "w-hook", credits: 500, price: 5000, by: "a" }, NOW);
  assert.ok(made.ok);
  if (!made.ok) return;
  const match = await matchDeposit({ amount: made.request.amount, name: "홍길동" }, NOW + HOUR);
  assert.ok(match.matched);
  assert.equal((await runWithTenant("shop-a", () => readCredits("w-hook", 0, NOW))).paid, 500);
  assert.equal((await readCredits("w-hook", 0, NOW)).paid, 0, "다른 가게 지갑에는 안 들어감");
  const again = await matchDeposit({ amount: made.request.amount, name: "홍길동" }, NOW + HOUR);
  assert.equal(again.matched, false, "같은 금액 알림이 또 오면 안 맞은 입금으로");
  assert.equal((await confirmDeposit(made.request.id, "ops", NOW)).ok, false);
  assert.equal((await runWithTenant("shop-a", () => readCredits("w-hook", 0, NOW))).paid, 500);
  const [row] = await walletDeposits("shop-a", "w-hook", NOW);
  assert.equal(row.status, "paid");
  assert.equal(row.via, "hook");
});

test("안 맞은 입금은 남고, 운영자가 지울 수 있다", async () => {
  const miss = await matchDeposit({ amount: 12345, name: "김철수", raw: "입금 12,345 김철수" }, NOW);
  assert.equal(miss.matched, false);
  const strays = await strayDeposits();
  const found = strays.find((s) => s.raw === "입금 12,345 김철수");
  assert.ok(found);
  await dismissStray(found!.at, found!.raw);
  assert.equal((await strayDeposits()).some((s) => s.raw === "입금 12,345 김철수"), false);
});

test("기한이 지나면 만료되고, 금액 자리가 비고, 운영자는 늦은 입금도 확인할 수 있다", async () => {
  const made = await createDeposit({ tenant: "main", wallet: "w-late", credits: 300, price: 3000, by: "a" }, NOW, 1);
  assert.ok(made.ok);
  if (!made.ok) return;
  const later = NOW + 2 * HOUR;
  assert.equal((await openDeposits(later)).some((r) => r.id === made.request.id), false);
  assert.equal((await matchDeposit({ amount: made.request.amount }, later)).matched, false);
  const late = await confirmDeposit(made.request.id, "ops", later);
  assert.ok(late.ok);
  assert.equal((await readCredits("w-late", 0, later)).paid, 300);
});

test("취소하면 웹훅이 못 맞춘다", async () => {
  const made = await createDeposit({ tenant: "main", wallet: "w-cancel", credits: 100, price: 1000, by: "a" }, NOW);
  assert.ok(made.ok);
  if (!made.ok) return;
  assert.ok(await cancelDeposit(made.request.id, NOW));
  assert.equal((await matchDeposit({ amount: made.request.amount }, NOW)).matched, false);
  assert.equal(await cancelDeposit(made.request.id, NOW), null);
});

test("은행 입금 알림 글 읽기", () => {
  assert.deepEqual(parseDepositText("[KB]12/11 11:20\n123456**789\n홍길동\n입금\n4,963\n잔액12,345"), { amount: 4963, name: "홍길동" });
  assert.deepEqual(parseDepositText("[Web발신]\n신한12/11 11:20\n110-***-123456\n입금 4,963\n잔액 1,234,567\n 홍길동1234"), { amount: 4963, name: "홍길동1234" });
  assert.deepEqual(parseDepositText("홍길동님이 4,963원을 보냈어요"), { amount: 4963, name: "홍길동" });
  assert.deepEqual(parseDepositText("우리 12/11 11:20 입금 9,950원 김영희 잔액 50,000원"), { amount: 9950, name: "김영희" });
  assert.equal(parseDepositText("[KB]12/11 출금 5,000 잔액 1,000").amount, null);
  assert.equal(parseDepositText("오늘 날씨 맑음").amount, null);
});
