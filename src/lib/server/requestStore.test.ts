import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addRequest, likeRequest, listRequests, markTried, readTried, setRequestStatus, takeRequest } from "./requestStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 11, 3);

test("요청: 남기기(하루 10개) · 공감(내 것 빼고) · 맡기는 열린 것만 · 다시 열면 맡은 사람 비움", async () => {
  await runWithTenant("req-a", async () => {
    const card = "card1";
    const added = await addRequest(card, "u1", { text: "글쓰기 칸을 위로", kind: "bug", ref: { kind: "screen", id: "ideas", label: "아이디어" } }, NOW);
    assert.ok(added.ok);
    const first = (await listRequests(card))[0];
    assert.equal(first.kind, "bug");
    assert.equal(first.ref?.label, "아이디어");

    assert.deepEqual(await likeRequest(card, first.id, "u1"), { ok: false, error: "OWN_POST" });
    await likeRequest(card, first.id, "u2");
    assert.deepEqual((await listRequests(card))[0].likes, ["u2"]);
    await likeRequest(card, first.id, "u2");
    assert.deepEqual((await listRequests(card))[0].likes, []);

    assert.ok((await takeRequest(card, first.id, "dev", "task1")).ok);
    assert.deepEqual(await takeRequest(card, first.id, "dev2", "task2"), { ok: false, error: "REQ_TAKEN" });
    await setRequestStatus(card, first.id, "open");
    const reopened = (await listRequests(card))[0];
    assert.equal(reopened.taker, null);
    assert.equal(reopened.taskId, null);

    for (let i = 1; i < 10; i += 1) assert.ok((await addRequest(card, "u3", { text: `요청 ${i}`, kind: "change", ref: null }, NOW)).ok);
    assert.ok((await addRequest(card, "u3", { text: "열 번째", kind: "x", ref: null }, NOW)).ok);
    assert.deepEqual(await addRequest(card, "u3", { text: "열한 번째", kind: "change", ref: null }, NOW), { ok: false, error: "TOO_MANY_POSTS" });
    assert.ok((await addRequest(card, "u3", { text: "다음 날", kind: "change", ref: null }, NOW + 86_400_001)).ok);
  });
});

test("데모를 써 본 사람은 한 번만 적힌다", async () => {
  await runWithTenant("req-b", async () => {
    await markTried("c", "u1");
    await markTried("c", "u1");
    assert.deepEqual([...(await readTried("c"))], ["u1"]);
  });
});
