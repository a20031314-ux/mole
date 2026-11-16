import { test } from "node:test";
import assert from "node:assert/strict";
import { kvGetJson, kvSetJson } from "./kv.ts";
import { currentTenant, runWithTenant } from "./tenant.ts";
import { forgetSoloSpace, runInSoloSpace, soloDailyLeft, soloDailyLimit, soloDailyRefund, soloSpaceId } from "./soloSpace.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

test("개인 공간 id: 서비스·계정마다 다르고 가게 id 규칙에 맞음", () => {
  const a = soloSpaceId("exam-book", "acct1");
  assert.match(a, /^s-[0-9a-f]{24}$/);
  assert.equal(a, soloSpaceId("exam-book", "acct1"));
  assert.notEqual(a, soloSpaceId("exam-book", "acct2"));
  assert.notEqual(a, soloSpaceId("other", "acct1"));
  assert.throws(() => soloSpaceId("Bad Id", "acct1"));
});

test("공간마다 데이터가 나뉘고, 계정을 지우면 그 공간만 지워짐", async () => {
  await runInSoloSpace("exam-book", "acct1", async () => {
    assert.equal(currentTenant(), soloSpaceId("exam-book", "acct1"));
    await kvSetJson("learn:v1:books", ["민지 교재"]);
  });
  await runInSoloSpace("exam-book", "acct2", () => kvSetJson("learn:v1:books", ["준호 교재"]));
  await runWithTenant("academy-a", () => kvSetJson("learn:v1:books", ["학원 교재"]));
  assert.deepEqual(await runInSoloSpace("exam-book", "acct1", () => kvGetJson("learn:v1:books")), ["민지 교재"]);

  assert.equal(await forgetSoloSpace("exam-book", "acct1"), 1);
  assert.equal(await runInSoloSpace("exam-book", "acct1", () => kvGetJson("learn:v1:books")), null);
  assert.deepEqual(await runInSoloSpace("exam-book", "acct2", () => kvGetJson("learn:v1:books")), ["준호 교재"]);
  assert.deepEqual(await runWithTenant("academy-a", () => kvGetJson("learn:v1:books")), ["학원 교재"]);
});

test("하루 한도: 사람별·서비스 전체, 실패하면 되돌림", async () => {
  const limits = { perUser: 2, total: 3 };
  const now = Date.parse("2026-11-16T03:00:00Z");
  assert.deepEqual(await soloDailyLimit("svc", "a", "photo", limits, now), { ok: true, left: 1 });
  assert.deepEqual(await soloDailyLimit("svc", "a", "photo", limits, now), { ok: true, left: 0 });
  assert.deepEqual(await soloDailyLimit("svc", "a", "photo", limits, now), { ok: false, error: "SOLO_LIMIT" });
  await soloDailyRefund("svc", "a", "photo", now);
  assert.equal(await soloDailyLeft("svc", "a", "photo", 2, now), 1);
  assert.deepEqual(await soloDailyLimit("svc", "b", "photo", limits, now), { ok: true, left: 1 });
  assert.deepEqual(await soloDailyLimit("svc", "b", "photo", limits, now), { ok: true, left: 0 });
  // 전체 3을 넘음(a 1 + b 2) → b의 셋째는 사람 한도, c의 첫째는 전체 한도
  assert.deepEqual(await soloDailyLimit("svc", "c", "photo", limits, now), { ok: false, error: "SOLO_BUSY" });
  assert.equal(await soloDailyLeft("svc", "c", "photo", 2, now), 2);
  // 다음 날은 새로
  assert.deepEqual(await soloDailyLimit("svc", "c", "photo", limits, now + 86_400_000), { ok: true, left: 1 });
});
