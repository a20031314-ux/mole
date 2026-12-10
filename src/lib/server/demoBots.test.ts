import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { createTenant, updateTenant } from "@community/core/server/tenantStore.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { kvGetJson } from "@community/core/server/kv.ts";
import { DEMO_SCRIPT } from "../ideas/demoScript.ts";
import { addComment, createPost, listComments, listPosts, readPost } from "./ideasStore.ts";
import { botAccounts, demoOn, onHumanComment, onHumanPost, runDue, startScript } from "./demoBots.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.ANTHROPIC_API_KEY;

const NOW = Date.UTC(2026, 11, 11, 3);

test("데모 가게가 아니면 아무것도 안 함", async () => {
  await createTenant({ id: "bot-off" });
  await runWithTenant("bot-off", async () => {
    assert.equal(await demoOn(), false);
    const made = await createPost("human", { kind: "idea", text: "앱", tags: [] }, NOW);
    assert.ok(made.ok);
    await onHumanPost(made.value, NOW, () => 0.1);
    assert.equal(await kvGetJson("ideas:v1:botq"), null);
  });
});

test("대본: 가상 계정 8명(이름 그대로, 화면에서 (가상)), 시간이 된 줄만 올라옴, 답글은 원댓글 밑", async () => {
  await createTenant({ id: "bot-on", settings: { app: { demo: true } } });
  await runWithTenant("bot-on", async () => {
    assert.equal(await demoOn(), true);
    await startScript(NOW);
    const bots = await botAccounts();
    assert.equal(bots.size, 8);
    const rows = await readAccounts([...bots.keys()]);
    assert.ok(rows.every((r) => r && /·/.test(r.profile.nickname)));

    await runDue(NOW + 3 * 60_000);
    const posts = await listPosts();
    assert.equal(posts.length, 1, "3분까지는 첫 글 하나");
    const comments = await listComments(posts[0].id);
    assert.equal(comments.length, 3, "댓글 둘 + 답글 하나");
    const reply = comments.find((c) => c.replyTo);
    assert.ok(reply && comments.some((c) => c.id === reply.replyTo));
    assert.equal((await readPost(posts[0].id))?.reacts.want.length, 1);

    for (let i = 0; i < 6; i += 1) await runDue(NOW + 3 * 86_400_000);
    assert.equal((await listPosts()).length, DEMO_SCRIPT.filter((l) => l.kind === "post").length, "이틀 뒤에는 대본 글 모두");
  });
});

test("반응: 사람 글에는 1~2명이 써보고 싶어요(키 없으면 댓글 없이), 1~10분 뒤", async () => {
  await createTenant({ id: "bot-react", settings: { app: { demo: true } } });
  await runWithTenant("bot-react", async () => {
    const made = await createPost("human", { kind: "idea", text: "자취방 화분 센서", tags: ["아두이노"] }, NOW);
    assert.ok(made.ok);
    await onHumanPost(made.value, NOW, () => 0.2);
    assert.equal((await runDue(NOW + 30_000)), 0, "아직 이름");
    await runDue(NOW + 11 * 60_000);
    const post = await readPost(made.value.id);
    assert.ok(post!.reacts.want.length >= 1);
    assert.equal((await listComments(made.value.id)).length, 0);
    const c = await addComment(made.value.id, "human2", { text: "좋아요", can: false }, NOW);
    assert.ok(c.ok);
    await onHumanComment(c.value.post, c.value.comment, null, NOW);
    assert.equal(((await kvGetJson<unknown[]>("ideas:v1:botq")) ?? []).length, 0, "키 없으면 답글 안 함");
  });
});

test("데모를 꺼도 이미 만든 가상 계정은 (가상)으로 표시된다", async () => {
  await runWithTenant("bot-on", async () => {
    await updateTenant("bot-on", { settings: { app: { demo: false } } });
    assert.equal(await demoOn(), false);
    assert.equal((await botAccounts()).size, 8);
  });
});

test("AI 반응: 사람 글에 댓글, 가상 글에 단 사람 댓글엔 그 가상이 답글, 이름은 번호로만 넘김", async () => {
  const prompts: string[] = [];
  const realFetch = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = "test";
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
    prompts.push(body.messages[0].content);
    return new Response(JSON.stringify({ content: [{ type: "text", text: "센서는 습도 하나면 충분해 보여요." }] }), { status: 200 });
  }) as typeof fetch;
  try {
    await createTenant({ id: "bot-ai", settings: { app: { demo: true } } });
    await runWithTenant("bot-ai", async () => {
      const made = await createPost("human", { kind: "idea", text: "자취방 화분 센서", tags: ["아두이노"] }, NOW);
      assert.ok(made.ok);
      await onHumanPost(made.value, NOW, () => 0.2);
      for (let i = 0; i < 3; i += 1) await runDue(NOW + 12 * 60_000);
      const comments = await listComments(made.value.id);
      assert.ok(comments.length >= 1);
      assert.equal(comments[0].text, "센서는 습도 하나면 충분해 보여요.");
      const bots = await botAccounts();
      assert.ok(bots.has(comments[0].author));

      const answer = await addComment(made.value.id, "human2", { text: "방수는요?", can: false, replyTo: comments[0].id }, NOW + 13 * 60_000);
      assert.ok(answer.ok);
      await onHumanComment(answer.value.post, answer.value.comment, answer.value.parent, NOW + 13 * 60_000, () => 0);
      await runDue(NOW + 15 * 60_000);
      const after = await listComments(made.value.id);
      const reply = after.at(-1)!;
      assert.equal(reply.author, comments[0].author, "그 가상이 답함");
      assert.equal(reply.replyTo, comments[0].id);
      assert.ok(prompts.at(-1)!.includes("당신이 답할 댓글"));
      assert.ok(!prompts.some((p) => p.includes("human2")), "계정 id는 넘기지 않음");
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
  }
});
