import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { createTenant, updateTenant } from "@community/core/server/tenantStore.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { kvGetJson } from "@community/core/server/kv.ts";
import { addComment, createPost, listComments, listPosts, readPost } from "./ideasStore.ts";
import { readPosts as readClubPosts } from "./clubStore.ts";
import { agentAccounts, agentStatus, agentsActive, disableAgents, enableAgents, generatePool, labelAgents, onHumanComment, onHumanPost, readPersonas, runDue, saveAmbient, savePersonas, saveScript, startScript, stopAgents } from "./agents.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.ANTHROPIC_API_KEY;

const NOW = Date.UTC(2026, 11, 11, 3);
const sample = JSON.parse(readFileSync(new URL("../../../scripts/agents-sample/campus-community.json", import.meta.url), "utf8")) as { personas: unknown[]; script: unknown[] };
const ON = { ideas: true, agents: true };

async function setup(id: string, opts: { demo: boolean; modules?: Record<string, boolean> }) {
  await createTenant({ id, modules: opts.modules ?? ON, settings: { app: { demo: opts.demo } } });
}

test("데모 가게가 아니거나 모듈이 꺼지면 아무것도 안 함(설정은 저장됨)", async () => {
  await setup("ag-off", { demo: false });
  await runWithTenant("ag-off", async () => {
    assert.ok((await savePersonas(sample.personas)).ok);
    assert.equal(await agentsActive(), false);
    const made = await createPost("human", { kind: "idea", text: "앱", tags: [] }, NOW);
    assert.ok(made.ok);
    await onHumanPost("ideas", made.value, NOW, () => 0.1);
    assert.equal(await kvGetJson("agents:v1:queue"), null);
    assert.equal(await runDue(NOW + 86_400_000), 0);
  });
  await setup("ag-nomod", { demo: true, modules: { ideas: true } });
  await runWithTenant("ag-nomod", async () => assert.equal(await agentsActive(), false));
});

test("대본: 계정 8명(이름 그대로, 표시할 때 (가상)), 시간 된 줄만, 답글은 원댓글 밑, 이틀 뒤 모두", async () => {
  await setup("ag-on", { demo: true });
  await runWithTenant("ag-on", async () => {
    assert.ok((await savePersonas(sample.personas)).ok);
    assert.ok((await saveScript(sample.script)).ok);
    assert.ok((await startScript(NOW)).ok);
    const agents = await agentAccounts();
    assert.equal(agents.size, 8);
    const ids = [...agents.keys()];
    const rows = await readAccounts(ids);
    assert.ok(rows.every((r) => r && /·/.test(r.profile.nickname) && !r.profile.nickname.includes("가상")));
    const labeled = await labelAgents(new Map([[ids[0], "김가온 · 경영"], ["human", "사람"]]));
    assert.equal(labeled.get(ids[0]), "김가온 · 경영 (AI)");
    assert.equal(labeled.get("human"), "사람");

    await runDue(NOW + 3 * 60_000);
    const posts = await listPosts();
    assert.equal(posts.length, 1);
    const comments = await listComments(posts[0].id);
    assert.equal(comments.length, 3);
    const reply = comments.find((c) => c.replyTo);
    assert.ok(reply && comments.some((c) => c.id === reply.replyTo));
    assert.equal((await readPost(posts[0].id))?.reacts.want.length, 1);

    for (let i = 0; i < 6; i += 1) await runDue(NOW + 3 * 86_400_000);
    assert.equal((await listPosts()).length, sample.script.filter((l) => (l as { kind: string }).kind === "post").length);
    const status = await agentStatus(NOW);
    assert.equal(status.run?.next, 25);

    await stopAgents();
    assert.equal((await agentStatus(NOW)).run, null);
  });
});

test("게시판 연결: 대본의 club 글은 club 모듈이 켜졌을 때만", async () => {
  await setup("ag-club", { demo: true, modules: { ideas: true, club: true, agents: true } });
  await runWithTenant("ag-club", async () => {
    await savePersonas(sample.personas);
    assert.ok((await saveScript([{ after: 0, persona: "p1", kind: "post", board: "club", ref: "a", text: "이번 주 모임 장소 어디가 좋을까요?" }])).ok);
    await startScript(NOW);
    await runDue(NOW + 60_000);
    const club = await readClubPosts();
    assert.equal(club.length, 1);
    assert.equal(club[0].text, "이번 주 모임 장소 어디가 좋을까요?");
  });
});

test("반응: 사람 글에 1~2명이 써보고 싶어요(키 없으면 댓글 없음), 키 없으면 답글도 없음", async () => {
  await setup("ag-react", { demo: true });
  await runWithTenant("ag-react", async () => {
    await savePersonas(sample.personas);
    const made = await createPost("human", { kind: "idea", text: "자취방 화분 센서", tags: ["아두이노"] }, NOW);
    assert.ok(made.ok);
    await onHumanPost("ideas", made.value, NOW, () => 0.2);
    assert.equal(await runDue(NOW + 30_000), 0);
    await runDue(NOW + 11 * 60_000);
    assert.ok((await readPost(made.value.id))!.reacts.want.length >= 1);
    assert.equal((await listComments(made.value.id)).length, 0);
    const c = await addComment(made.value.id, "human2", { text: "좋아요", can: false }, NOW);
    assert.ok(c.ok);
    await onHumanComment("ideas", { postId: made.value.id, postAuthor: "human", commentId: c.value.comment.id, author: "human2", parent: null }, NOW);
    assert.equal(((await kvGetJson<unknown[]>("agents:v1:queue")) ?? []).length, 0);
  });
});

test("AI 반응: 사람 글에 댓글, 가상 댓글에 단 사람 답글엔 그 가상이 답, 앱 이름이 프롬프트에, 계정 id는 안 넘김", async () => {
  const prompts: string[] = [];
  const realFetch = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = "test";
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
    prompts.push(body.messages[0].content);
    return new Response(JSON.stringify({ content: [{ type: "text", text: "센서는 습도 하나면 충분해 보여요." }] }), { status: 200 });
  }) as typeof fetch;
  try {
    await createTenant({ id: "ag-ai", brand: { name: "캠퍼스톡", description: "우리 학교 커뮤니티" }, modules: ON, settings: { app: { demo: true } } });
    await runWithTenant("ag-ai", async () => {
      await savePersonas(sample.personas);
      const made = await createPost("human", { kind: "idea", text: "자취방 화분 센서", tags: ["아두이노"] }, NOW);
      assert.ok(made.ok);
      await onHumanPost("ideas", made.value, NOW, () => 0.2);
      for (let i = 0; i < 3; i += 1) await runDue(NOW + 12 * 60_000);
      const comments = await listComments(made.value.id);
      assert.equal(comments[0].text, "센서는 습도 하나면 충분해 보여요.");
      assert.ok((await agentAccounts()).has(comments[0].author));
      assert.match(prompts[0], /"캠퍼스톡"\(우리 학교 커뮤니티\)/);

      const answer = await addComment(made.value.id, "human2", { text: "방수는요?", can: false, replyTo: comments[0].id }, NOW + 13 * 60_000);
      assert.ok(answer.ok);
      await onHumanComment("ideas", { postId: made.value.id, postAuthor: "human", commentId: answer.value.comment.id, author: "human2", parent: { id: comments[0].id, author: comments[0].author } }, NOW + 13 * 60_000, () => 0);
      await runDue(NOW + 15 * 60_000);
      const reply = (await listComments(made.value.id)).at(-1)!;
      assert.equal(reply.author, comments[0].author);
      assert.equal(reply.replyTo, comments[0].id);
      assert.ok(!prompts.some((p) => p.includes("human2")));
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
  }
});

test("데모를 꺼도 만든 가상 계정은 (가상)으로 표시", async () => {
  await runWithTenant("ag-on", async () => {
    await updateTenant("ag-on", { settings: { app: { demo: false } } });
    assert.equal(await agentsActive(), false);
    assert.equal((await agentAccounts()).size, 8);
  });
});


test("사용자 풀 50명: 한 번에 만들고(이어 붙이기), 시작하면 계정 50개, 100명 넘게는 못 만듦", async () => {
  await setup("ag-pool", { demo: true });
  await runWithTenant("ag-pool", async () => {
    assert.ok((await generatePool(50, ["맛집", "운동"])).ok);
    assert.equal((await readPersonas()).length, 50);
    assert.ok((await generatePool(30, [])).ok);
    const all = await readPersonas();
    assert.equal(all.length, 80);
    assert.equal(new Set(all.map((p) => p.key)).size, 80);
    assert.ok((await startScript(NOW)).ok);
    assert.equal((await agentAccounts()).size, 80);
    assert.ok((await generatePool(50, [])).ok, "100명까지 채움");
    assert.equal((await readPersonas()).length, 100);
    assert.deepEqual(await generatePool(5, []), { ok: false, error: "BAD_PERSONAS" });
  });
});

test("사람 글 반응: 여러 명이 2분~3시간에 걸쳐 누름(서로 다른 사람)", async () => {
  await setup("ag-many", { demo: true });
  await runWithTenant("ag-many", async () => {
    await generatePool(50, []);
    await saveAmbient({ postsPerDay: 0, reactsPerPost: 8, commentsPerPost: 0 });
    const made = await createPost("human", { kind: "idea", text: "같이 뛸 사람", tags: [] }, NOW);
    assert.ok(made.ok);
    let i = 0;
    await onHumanPost("ideas", made.value, NOW, () => [0.95, 0.3, 0.7, 0.1, 0.5, 0.9, 0.2, 0.8][i++ % 8]);
    for (let k = 0; k < 3; k += 1) await runDue(NOW + 4 * 3_600_000);
    const wants = (await readPost(made.value.id))!.reacts.want;
    assert.ok(wants.length >= 2, `반응 ${wants.length}`);
    assert.equal(new Set(wants).size, wants.length);
  });
});

test("평소 활동: 대본 없이도 AI 재료로 글을 올리고, 한 번에 몰아 쓰지 않음, 새벽엔 쉼", async () => {
  const realFetch = globalThis.fetch;
  process.env.ANTHROPIC_API_KEY = "test";
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    const prompt = (JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] }).messages[0].content;
    const text = prompt.includes("평소에 올릴 글")
      ? JSON.stringify({ posts: Array.from({ length: 12 }, (_, i) => ({ board: "ideas", text: `오늘 동네 산책 코스 추천 ${i}`, tags: ["운동"] })) })
      : "저도 가 볼게요!";
    return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
  }) as typeof fetch;
  try {
    await setup("ag-amb", { demo: true });
    await runWithTenant("ag-amb", async () => {
      await generatePool(20, ["운동"]);
      await saveAmbient({ postsPerDay: 24, reactsPerPost: 4, commentsPerPost: 2 });
      await runDue(NOW);
      assert.equal((await listPosts()).length, 0, "처음엔 다음 글 시각만 정함");
      const next = (await agentStatus(NOW)).nextPostAt!;
      assert.ok(next > NOW);
      await runDue(next + 1);
      const posts = await listPosts();
      assert.equal(posts.length, 1);
      assert.match(posts[0].text, /산책 코스/);
      assert.ok((await agentAccounts()).has(posts[0].author));
      assert.equal((await agentStatus(next)).pool, 11);
      // 하루 넘게 비워 둬도 한 번에 하나만
      await runDue(next + 30 * 3_600_000);
      assert.ok((await listPosts()).length <= 2);
      // 새벽(한국 3시)엔 글을 안 올림
      const before = (await listPosts()).length;
      const night = Date.UTC(2026, 11, 12, 18);
      await runDue(night);
      await runDue(night + 10 * 3_600_000 - 1);
      assert.ok((await listPosts()).length - before <= 1);
    });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ANTHROPIC_API_KEY;
  }
});


test("N명 켜기: 이름만 있는 N명, 늘리고 줄이기, 글당 반응 인원 맞춤, 끄면 멈춤(쓴 글은 계속 (AI))", async () => {
  await setup("ag-enable", { demo: true });
  await runWithTenant("ag-enable", async () => {
    assert.deepEqual(await enableAgents(0), { ok: false, error: "BAD_COUNT" });
    assert.deepEqual(await enableAgents(101), { ok: false, error: "BAD_COUNT" });
    assert.ok((await enableAgents(20)).ok);
    let st = await agentStatus(NOW);
    assert.equal(st.personas.length, 20);
    assert.ok(st.enabled && st.active);
    assert.equal(st.ambient.reactsPerPost, 4);
    assert.equal(st.ambient.postsPerDay, 0, "기본은 반응만");
    assert.equal((await agentAccounts()).size, 20);
    const first = st.personas.map((p) => p.key);
    assert.ok((await enableAgents(35)).ok);
    st = await agentStatus(NOW);
    assert.equal(st.personas.length, 35);
    assert.deepEqual(st.personas.slice(0, 20).map((p) => p.key), first, "있던 사람은 그대로");
    assert.ok((await enableAgents(10)).ok);
    assert.equal((await agentStatus(NOW)).personas.length, 10);
    assert.equal((await agentAccounts()).size, 35, "빠진 사람의 계정도 (AI) 표시용으로 남음");

    await disableAgents();
    st = await agentStatus(NOW);
    assert.equal(st.enabled, false);
    assert.equal(await agentsActive(), false);
    const made = await createPost("human", { kind: "idea", text: "글", tags: [] }, NOW);
    assert.ok(made.ok);
    await onHumanPost("ideas", made.value, NOW);
    assert.equal(((await kvGetJson<unknown[]>("agents:v1:queue")) ?? []).length, 0);
    assert.ok((await enableAgents(10)).ok);
    assert.equal(await agentsActive(), true);
  });
});
