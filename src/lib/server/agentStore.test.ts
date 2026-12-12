import { test } from "node:test";
import assert from "node:assert/strict";
import { kvGetJson } from "@community/core/server/kv.ts";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { setRunnerForTest, type AgentRunner } from "./agentRunner.ts";
import { disconnectAgent, openSession, pollAgent, prepareSession, readCred, readSession, saveCred, sayToAgent, sessionView } from "./agentStore.ts";
import { openSecret } from "./agentSecrets.ts";

delete process.env.KV_REST_API_URL;
delete process.env.GITHUB_APP_ID;
process.env.AGENT_KEYS_SECRET = "x".repeat(40);

const API_KEY = "sk-ant-api03-" + "k".repeat(40);
const GH = "github_pat_" + "g".repeat(60);
const ctx = { title: "같이 공부", problem: "스터디 시간 맞추기", model: "claude-sonnet-5-5" };

type Call = { kind: string; name: string; env: Record<string, string> };
function fakeRunner(logs: Map<string, string>, calls: Call[], prepareOk = true): AgentRunner {
  return {
    ready: () => true,
    prepare: async (name, env) => {
      calls.push({ kind: "prepare", name, env });
      return prepareOk ? { ok: true } : { ok: false, error: "clone failed" };
    },
    start: async (name, env) => {
      calls.push({ kind: "start", name, env });
      logs.set(env.MOLE_LOG, "");
      return { ok: true };
    },
    read: async (_name, path, offset) => {
      const text = logs.get(path);
      return text === undefined ? null : Buffer.from(text).subarray(offset).toString("utf8");
    },
    stop: async (name) => {
      calls.push({ kind: "stop", name, env: {} });
    },
  };
}

test("키: 형식이 맞는 것만, 암호화해 저장하고 화면엔 꼬리만", async () => {
  assert.deepEqual(await saveCred("acc-k", { claude: "hello" }, 1), { ok: false, error: "BAD_CLAUDE_KEY" });
  assert.deepEqual(await saveCred("acc-k", {}, 1), { ok: false, error: "NEED_CLAUDE_KEY" });
  const saved = await saveCred("acc-k", { claude: API_KEY, github: GH }, 1);
  assert.ok(saved.ok);
  const stored = await kvGetJson<Record<string, unknown>>("agentchat:v1:cred:acc-k");
  assert.ok(!JSON.stringify(stored).includes(API_KEY));
  assert.equal(openSecret(String(stored?.claude)), API_KEY);
  const view = sessionView(null, await readCred("acc-k"));
  assert.deepEqual(view.key, { kind: "api", tail: "sk-ant-api…kkkk", github: true });
  assert.ok(!JSON.stringify(view).includes(API_KEY));
  // 깃허브만 바꿔도 Claude 키는 그대로
  await saveCred("acc-k", { github: "ghp_" + "z".repeat(36) }, 2);
  assert.equal((await readCred("acc-k"))?.kind, "api");
});

test("연결 → 준비 중에 보낸 말은 준비가 끝나면 바로 → 줄 읽기 → 끝", async () => {
  const logs = new Map<string, string>();
  const calls: Call[] = [];
  setRunnerForTest(fakeRunner(logs, calls));
  await runWithTenant("shop1", async () => {
    await saveCred("acc-a", { claude: API_KEY, github: GH }, 1);
    const opened = await openSession("card1", "acc-a", "me/app", 10);
    assert.equal(opened.state, "preparing");
    assert.match(opened.branch, /^mole\/agent-[0-9a-f]{6}$/);

    const said = await sayToAgent("card1", "acc-a", "로그인 버튼 고쳐 줘", ctx, 20);
    assert.ok(said.ok);
    assert.equal(said.value.session.pending, "로그인 버튼 고쳐 줘");
    assert.deepEqual(await sayToAgent("card1", "acc-a", "또", ctx, 21), { ok: false, error: "AGENT_BUSY" });

    const ready = await prepareSession("card1", "acc-a", ctx, 30);
    assert.equal(ready?.state, "ready");
    assert.equal(ready?.turn?.id, "t1");
    const prep = calls.find((c) => c.kind === "prepare")!;
    assert.equal(prep.env.MOLE_REPO, "me/app");
    assert.equal(prep.env.GIT_TOKEN, GH);
    const start = calls.find((c) => c.kind === "start")!;
    assert.equal(start.env.ANTHROPIC_API_KEY, API_KEY);
    assert.equal(start.env.MOLE_PROMPT, "로그인 버튼 고쳐 줘");
    assert.equal(start.env.MOLE_CONTINUE, "0");
    assert.ok(start.env.MOLE_SYSTEM.includes("같이 공부"));

    // 덜 쓴 줄은 기다림
    const path = start.env.MOLE_LOG;
    logs.set(path, JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "고칠게요" }] } }) + "\n" + '{"type":"assis');
    let s = await pollAgent("card1", "acc-a", 40);
    assert.deepEqual(s?.items.map((i) => i.kind), ["user", "text"]);
    assert.ok(s?.turn);
    // 같은 내용을 다시 읽어도 겹치지 않음
    s = await pollAgent("card1", "acc-a", 41);
    assert.equal(s?.items.length, 2);
    logs.set(
      path,
      logs.get(path)!.replace('{"type":"assis', "") +
        [JSON.stringify({ type: "mole_push", ok: true, branch: s!.branch }), JSON.stringify({ type: "mole_exit", code: 0 })].join("\n") +
        "\n",
    );
    s = await pollAgent("card1", "acc-a", 50);
    assert.equal(s?.turn, null);
    assert.deepEqual(s?.items.map((i) => i.kind), ["user", "text", "done"]);

    // 두 번째 차례는 이어서(--continue)
    const again = await sayToAgent("card1", "acc-a", "테스트도", ctx, 60);
    assert.ok(again.ok && again.value.session.turn?.id === "t2");
    assert.equal(calls.filter((c) => c.kind === "start")[1].env.MOLE_CONTINUE, "1");
    assert.equal(sessionView(again.ok ? again.value.session : null, null).session?.running, true);
  });
  // 다른 가게의 같은 카드·사람은 다른 작업 공간
  await runWithTenant("shop2", async () => {
    assert.equal(await readSession("card1", "acc-a"), null);
  });
  setRunnerForTest(null);
});

test("준비 실패 → 다시 보내면 다시 준비, 연결 끊기는 작업 공간을 끄고 지움", async () => {
  const logs = new Map<string, string>();
  const calls: Call[] = [];
  setRunnerForTest(fakeRunner(logs, calls, false));
  await runWithTenant("shop1", async () => {
    await saveCred("acc-b", { claude: "sk-ant-oat01-" + "o".repeat(40), github: GH }, 1);
    await openSession("card2", "acc-b", "me/app2", 1);
    const failed = await prepareSession("card2", "acc-b", ctx, 2);
    assert.equal(failed?.state, "failed");
    assert.equal(sessionView(failed!, null).session?.error, "clone failed");
    const said = await sayToAgent("card2", "acc-b", "다시", ctx, 3);
    assert.ok(said.ok && said.value.prepare && said.value.session.state === "preparing");

    setRunnerForTest(fakeRunner(logs, calls, true));
    const ok = await prepareSession("card2", "acc-b", ctx, 4);
    assert.equal(ok?.turn?.id, "t1");
    assert.ok(calls.some((c) => c.kind === "start" && c.env.CLAUDE_CODE_OAUTH_TOKEN?.startsWith("sk-ant-oat01-")));

    await disconnectAgent("card2", "acc-b", false);
    assert.equal(await readSession("card2", "acc-b"), null);
    assert.ok(calls.some((c) => c.kind === "stop"));
    assert.ok(await readCred("acc-b"));
    await disconnectAgent("card2", "acc-b", true);
    assert.equal(await readCred("acc-b"), null);
  });
  setRunnerForTest(null);
});

test("GitHub 토큰이 없으면 내 저장소 준비는 실패", async () => {
  setRunnerForTest(fakeRunner(new Map(), []));
  await runWithTenant("shop1", async () => {
    await saveCred("acc-c", { claude: API_KEY }, 1);
    await openSession("card3", "acc-c", "me/app3", 1);
    const s = await prepareSession("card3", "acc-c", ctx, 2);
    assert.equal(s?.state, "failed");
    assert.equal(sessionView(s!, null).session?.error, "저장소에 쓸 권한이 없어요");
  });
  setRunnerForTest(null);
});
