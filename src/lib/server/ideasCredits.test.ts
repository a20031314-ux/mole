import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";

delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const originalWarn = console.warn;
const originalError = console.error;
console.warn = () => {};
console.error = () => {};

// 가짜 Anthropic: fail이 켜져 있으면 500, 아니면 짧은 글.
let fail = false;
let calls = 0;
const server = createServer((_req, res) => {
  calls += 1;
  if (fail) {
    res.writeHead(500).end("boom");
    return;
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ content: [{ type: "text", text: "정리" }], usage: { input_tokens: 10, output_tokens: 5 } }));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
process.env.ANTHROPIC_API_BASE = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;

const { askWithCredits, cancelTopUp, creditsUsage, creditsView, requestTopUp } = await import("./ideasCredits.ts");
const { confirmDeposit } = await import("@community/core/server/depositStore.ts");
const { AI_CREDITS, FREE_MONTHLY_CREDITS } = await import("../ideas/credits.ts");
const { addCredits } = await import("@community/core/server/creditStore.ts");
const { walletOfCard } = await import("../ideas/credits.ts");

test.after(() => {
  server.close();
  console.warn = originalWarn;
  console.error = originalError;
  delete process.env.ANTHROPIC_API_KEY;
});

test("키가 없으면 깎지도 부르지도 않는다", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  assert.deepEqual(await askWithCredits("c-off", "group", "p"), { ok: false, error: "IDEAS_AI_OFF" });
  assert.equal((await creditsView("c-off")).left, FREE_MONTHLY_CREDITS);
});

test("부를 때 기능 값만큼 깎고, 실패하면 돌려준다", async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  fail = false;
  const ok = await askWithCredits("c-ok", "draft", "p");
  assert.deepEqual(ok, { ok: true, text: "정리" });
  assert.equal((await creditsView("c-ok")).left, FREE_MONTHLY_CREDITS - AI_CREDITS.draft);

  fail = true;
  assert.deepEqual(await askWithCredits("c-ok", "draft", "p"), { ok: false, error: "IDEAS_AI_FAILED" });
  assert.equal((await creditsView("c-ok")).left, FREE_MONTHLY_CREDITS - AI_CREDITS.draft, "실패한 호출은 돌려받는다");
});

test("크레딧이 모자라면 AI를 부르지 않는다", async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  fail = false;
  const card = "c-empty";
  for (let i = 0; i < FREE_MONTHLY_CREDITS / AI_CREDITS.summary; i += 1) assert.ok((await askWithCredits(card, "summary", "p")).ok);
  const before = calls;
  assert.deepEqual(await askWithCredits(card, "summary", "p"), { ok: false, error: "CREDITS_SHORT" });
  assert.equal(calls, before);
  await addCredits(walletOfCard(card), 5);
  assert.equal((await creditsView(card)).left, 5);
  assert.ok((await askWithCredits(card, "summary", "p")).ok);
});

test("추이: 오늘 막대에 기능별로 쌓이고, 지금 속도로 남은 날", async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  fail = false;
  const card = "c-usage";
  assert.ok((await askWithCredits(card, "draft", "p")).ok);
  assert.ok((await askWithCredits(card, "group", "p")).ok);
  const usage = await creditsUsage(card);
  assert.equal(usage.days.length, 30);
  assert.deepEqual(usage.days.at(-1)?.byFeature, { group: 1, draft: 1, summary: 0 });
  assert.equal(usage.left, FREE_MONTHLY_CREDITS - 2);
  assert.equal(usage.daysLeft, Math.floor((FREE_MONTHLY_CREDITS - 2) / (2 / 30)));
});

test("무통장입금 충전: 통장이 없으면 꺼짐, 신청 → 확인되면 카드 지갑에 충전", async () => {
  delete process.env.DEPOSIT_ACCOUNT;
  assert.equal((await creditsUsage("card-topup")).topup, null);
  assert.deepEqual(await requestTopUp("card-topup", 0, "acc1"), { ok: false, error: "DEPOSIT_OFF" });

  process.env.DEPOSIT_ACCOUNT = "국민은행 123-45-678 몰";
  assert.deepEqual(await requestTopUp("card-topup", 9, "acc1"), { ok: false, error: "BAD_PACK" });
  assert.deepEqual(await requestTopUp("card-topup", 0, "acc1"), { ok: true });
  const view = await creditsUsage("card-topup");
  assert.equal(view.topup?.account, "국민은행 123-45-678 몰");
  const [open] = view.topup!.requests;
  assert.equal(open.status, "open");
  assert.ok(open.amount < 5000 && open.amount > 4900);

  assert.equal(await cancelTopUp("card-other", open.id), false, "다른 카드 신청은 못 취소");
  assert.ok((await confirmDeposit(open.id, "ops")).ok);
  const after = await creditsUsage("card-topup");
  assert.equal(after.paid, 500);
  assert.equal(after.topup!.requests[0].status, "paid");
  delete process.env.DEPOSIT_ACCOUNT;
});
