import { test } from "node:test";
import assert from "node:assert/strict";
import { forgetSoloSpace } from "@community/core/server/soloSpace.ts";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { SERVICES } from "../../services.ts";
import { readBooks } from "./learnBook.ts";
import { soloBook } from "./soloBook.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const svc = SERVICES["exam-book"];
const ok = async (account: string, action: string, body: Record<string, unknown> = {}) => {
  const r = await soloBook(svc, account, action, body);
  if (!r.ok) throw new Error(r.error);
  return r.value as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const IMAGE = `data:image/jpeg;base64,${"A".repeat(400)}`;

test("혼자 쓰기: 계정마다 자기 교재만, 학원 데이터와 섞이지 않음, 계정 지우면 사라짐", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const home = await ok("acct-a", "home");
  assert.deepEqual(home, { books: [], ai: { enabled: false, left: 3 } });
  const { book } = await ok("acct-a", "book.save", { book: { title: "수학 유형서", classIds: ["남의반"], parts: [{ name: "이차방정식", from: 1, to: 5 }], answers: {} } });
  assert.equal(book.classIds.length, 1); // 저절로 "나" 반
  const pid = book.parts[0].id;
  let view = (await ok("acct-a", "book.step", { book: book.id, op: "mark", item: `${pid}:2`, result: "x" })).book;
  assert.deepEqual(view.review, [`${pid}:2`]);
  view = (await ok("acct-a", "book.step", { book: book.id, op: "round" })).book;
  assert.deepEqual(view.targets, [`${pid}:2`]);
  assert.equal((await ok("acct-a", "home")).books[0].summary.round, 2);

  // 다른 계정·학원 가게에는 안 보임
  assert.deepEqual((await ok("acct-b", "home")).books, []);
  assert.deepEqual(await soloBook(svc, "acct-b", "book", { id: book.id }), { ok: false, error: "NOT_FOUND" });
  assert.deepEqual(await runWithTenant("main", () => readBooks()), []);

  await forgetSoloSpace(svc.id, "acct-a");
  assert.deepEqual((await ok("acct-a", "home")).books, []);
});

test("혼자 쓰기 정답 사진: 사람당 하루 3장, 못 읽으면 세지 않음", async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  let reply = '{"sections":[{"name":"1단원","answers":[{"n":1,"a":"③"}]}]}';
  globalThis.fetch = (async () => new Response(JSON.stringify({ content: [{ type: "text", text: reply }] }), { status: 200 })) as typeof fetch;
  const r1 = await ok("acct-c", "book.answers", { parts: [], image: IMAGE });
  assert.equal(r1.left, 2);
  assert.deepEqual(r1.read.newParts, [{ name: "1단원", from: 1, to: 1, answers: { 1: "③" } }]);
  reply = '{"sections":[]}';
  assert.deepEqual(await soloBook(svc, "acct-c", "book.answers", { parts: [], image: IMAGE }), { ok: false, error: "UNREADABLE" });
  reply = '{"sections":[{"name":"","answers":[{"n":1,"a":"1"}]}]}';
  await ok("acct-c", "book.answers", { parts: [], image: IMAGE });
  await ok("acct-c", "book.answers", { parts: [], image: IMAGE });
  assert.deepEqual(await soloBook(svc, "acct-c", "book.answers", { parts: [], image: IMAGE }), { ok: false, error: "SOLO_LIMIT" });
  assert.equal((await ok("acct-c", "home")).ai.left, 0);
  delete process.env.ANTHROPIC_API_KEY;
});
