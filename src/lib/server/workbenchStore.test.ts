import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { createThread, listSummaries, markSeen, readSeen, readThread, settleThread, startTurn } from "./workbenchStore.ts";
import { defaultWorkflow, mockTurn } from "../ideas/workbench.ts";

delete process.env.KV_REST_API_URL;

test("엔진 저장: 스레드 만들기 → 차례 → 시각이 지나면 한 번만 마무리", () =>
  runWithTenant("wb-test", async () => {
    const made = await createThread("c1", { title: "목록 화면", role: "dev", by: "a", now: 1 });
    assert.ok(made.ok);
    const id = made.value.id;
    const started = await startTurn("c1", id, "a", "고쳐줘", 10, "mock");
    assert.ok(started.ok);
    let runs = 0;
    const run = async (t: Parameters<typeof mockTurn>[0], text: string) => (runs++, mockTurn(t, text, { repo: "", demo: "" }));
    const early = await settleThread("c1", started.value, defaultWorkflow(), 11, run);
    assert.equal(early.status, "working");
    const done = await settleThread("c1", started.value, defaultWorkflow(), 10_000_000, run);
    assert.equal(done.status, "review");
    // 이미 끝난 차례를 옛 사본으로 다시 불러도 두 번 돌지 않는다.
    await settleThread("c1", started.value, defaultWorkflow(), 10_000_001, run);
    assert.equal(runs, 1);
    assert.equal((await readThread("c1", id))?.items.length, 2);
    assert.equal((await listSummaries("c1"))[0].status, "review");
    await markSeen("c1", "v", "viewer", false, 5);
    assert.equal((await readSeen("c1")).v.role, "viewer");
  }));
