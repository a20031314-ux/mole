import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { setRunnerForTest, type AgentRunner } from "./agentRunner.ts";
import { openSession, prepareSession, readSession, saveCred } from "./agentStore.ts";
import { createThread, startTurn } from "./workbenchStore.ts";
import { runnerOf, settleOne, turnRunner } from "./workbench.ts";
import type { IdeaCard } from "../ideas/rules.ts";

delete process.env.KV_REST_API_URL;
delete process.env.ANTHROPIC_API_KEY;
process.env.AGENT_KEYS_SECRET = "x".repeat(40);

const API_KEY = "sk-ant-api03-" + "k".repeat(40);
const GH = "github_pat_" + "g".repeat(60);

function fakeRunner(logs: Map<string, string>, prompts: string[]): AgentRunner {
  return {
    ready: () => true,
    prepare: async () => ({ ok: true }),
    start: async (_name, env) => {
      prompts.push(env.MOLE_PROMPT);
      logs.set(env.MOLE_LOG, "");
      return { ok: true };
    },
    read: async (_name, path, offset) => {
      const text = logs.get(path);
      return text === undefined ? null : Buffer.from(text).subarray(offset).toString("utf8");
    },
    stop: async () => {},
  };
}

test("스레드 차례 → 연결된 사람의 Claude Code 작업 공간 → 끝나면 답·작업 브랜치", async () => {
  const logs = new Map<string, string>();
  const prompts: string[] = [];
  setRunnerForTest(fakeRunner(logs, prompts));
  const later = () => {};
  await runWithTenant("wb-agent", async () => {
    const card = { id: "cw", title: "같이 공부", problem: "시간 맞추기", creator: "acc-a", members: ["acc-a"] } as unknown as IdeaCard;
    assert.equal(await runnerOf("cw", "acc-a"), "mock");
    await saveCred("acc-a", { claude: API_KEY, github: GH }, 1);
    await openSession("cw", "acc-a", "me/app", 2);
    await prepareSession("cw", "acc-a", { title: "같이 공부", problem: "", model: "claude-sonnet-5-5" }, 3);
    assert.equal(await runnerOf("cw", "acc-a"), "claude");
    assert.equal(await turnRunner("cw", "acc-a", "로그인 버튼", "고쳐 줘"), "claude");
    assert.equal(await turnRunner("cw", "acc-a", "다음 주", "계획 정리해 줘"), "mock");

    const made = await createThread("cw", { title: "로그인 버튼", role: "dev", by: "acc-a", now: 10 });
    assert.ok(made.ok);
    const started = await startTurn("cw", made.value.id, "acc-a", "버튼 고쳐 줘", 100, "claude", "acc-a");
    assert.ok(started.ok);
    // 보냄 — 앞에 스레드 이름·역할
    let t = await settleOne(card, started.value, 100, later);
    assert.equal(t.pending?.agent?.sent, true);
    assert.equal(t.pending?.agent?.mark, "u100");
    assert.match(prompts[0], /^\[스레드 "로그인 버튼" · 개발자/);
    assert.match(t.items.at(-1)!.text, /^Claude Code로 넘김 · mole\/agent-/);
    // 도는 중이면 그대로
    t = await settleOne(card, t, 110, later);
    assert.equal(t.status, "working");

    const session = await readSession("cw", "acc-a");
    const path = session!.turn!.path;
    logs.set(
      path,
      [
        JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "/vercel/sandbox/repo/src/a.tsx" } }] } }),
        JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "버튼을 고쳤어요." }] } }),
        JSON.stringify({ type: "mole_push", ok: true, branch: session!.branch }),
        JSON.stringify({ type: "mole_exit", code: 0 }),
      ].join("\n") + "\n",
    );
    t = await settleOne(card, t, 120, later);
    assert.equal(t.status, "review");
    assert.equal(t.pending, null);
    assert.equal(t.items.at(-1)?.text, "버튼을 고쳤어요.");
    assert.equal(t.outputs[0].url, `https://github.com/me/app/compare/${session!.branch}?expand=1`);
    // 다시 읽어도 두 번 붙지 않음
    const again = await settleOne(card, started.value, 130, later);
    assert.equal(again.items.filter((x) => x.who === "agent").length, 1);
    assert.equal(prompts.length, 1);
  });
  setRunnerForTest(null);
});
