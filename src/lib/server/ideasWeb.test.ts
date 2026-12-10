import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { kvSetJson } from "@community/core/server/kv.ts";
import type { IdeaCard } from "../ideas/rules.ts";
import { addTask, readRoom, setDemoUrl, setWeb, toggleWaitlist, updateTask } from "./roomStore.ts";
import { webCard, webCards } from "./ideasWeb.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 10, 3);
const card = (id: string, over: Partial<IdeaCard> = {}): IdeaCard => ({
  id,
  postId: null,
  creator: "c",
  title: `카드 ${id}`,
  problem: "문제",
  roles: [
    { id: "r1", name: "개발", need: 2, members: ["c"] },
    { id: "r2", name: "디자인", need: 1, members: [] },
  ],
  status: "forming",
  at: NOW - 1000,
  until: NOW + 86_400_000,
  ...over,
});

test("웹 공개: 켠 카드만, 이름 없이 자리·진행만, 보관은 빼고 모집 중 먼저", async () => {
  await runWithTenant("web-a", async () => {
    await kvSetJson("ideas:v1:card:a", card("a"));
    await kvSetJson("ideas:v1:card:b", card("b", { status: "started", roles: [{ id: "r1", name: "개발", need: 1, members: ["c"] }] }));
    await kvSetJson("ideas:v1:card:old", card("old", { until: NOW - 1 }));
    await kvSetJson("ideas:v1:card:hidden", card("hidden"));
    await readRoom("hidden");
    for (const id of ["b", "a", "old"]) await setWeb(id, true, NOW);
    await setDemoUrl("a", "https://demo.example");
    await toggleWaitlist("a", "v1");
    const added = await addTask("a", { title: "첫 화면", area: "r1", assignee: "c" }, NOW);
    assert.ok(added.ok);
    await updateTask("a", added.value.tasks[0].id, { status: "done" }, "c", NOW);

    const list = await webCards({ sort: "open" }, NOW);
    assert.deepEqual(list.map((c) => c.id), ["a", "b"], "꺼진 카드·보관 카드는 없음, 빈 자리 많은 순");
    const a = list[0];
    assert.deepEqual(a.roles, [{ name: "개발", need: 2, filled: 1 }, { name: "디자인", need: 1, filled: 0 }]);
    assert.equal(a.open, 2);
    assert.equal(a.waitlist, 1);
    assert.equal(a.demo, "https://demo.example/");
    assert.equal(a.doneTasks, 1);
    assert.ok(!JSON.stringify(a).includes('"c"'), "계정 id가 나가지 않음");

    assert.deepEqual((await webCards({ q: "카드 B" }, NOW)).map((c) => c.id), ["b"], "이름으로 찾기");
    assert.deepEqual(await webCards({ category: "event" }, NOW), [], "분류로 거르기");
    assert.equal(a.look.kind, "icon", "꾸미지 않은 카드는 아이콘형 기본");
    await setWeb("a", false, NOW);
    assert.equal(await webCard("a", NOW), null);
    assert.equal((await webCards({}, NOW)).length, 1);
  });
});
