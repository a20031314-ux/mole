import { test } from "node:test";
import assert from "node:assert/strict";
import { claudeKeyKind, completeLines, githubTokenOk, hostedRepoName, maskKey, parseStream, repoOk, toolLine, turnScript } from "./chat.ts";

test("Claude 키 종류: API 키·구독 토큰만", () => {
  assert.equal(claudeKeyKind("sk-ant-api03-" + "a".repeat(40)), "api");
  assert.equal(claudeKeyKind(" sk-ant-oat01-" + "b".repeat(40) + " "), "oauth");
  assert.equal(claudeKeyKind("sk-ant-xyz"), null);
  assert.equal(claudeKeyKind("ghp_" + "a".repeat(36)), null);
  assert.equal(maskKey("sk-ant-api03-" + "a".repeat(30) + "wxyz"), "sk-ant-api…wxyz");
});

test("GitHub 토큰·저장소 모양", () => {
  assert.ok(githubTokenOk("ghp_" + "A1".repeat(18)));
  assert.ok(githubTokenOk("github_pat_" + "x".repeat(60)));
  assert.ok(!githubTokenOk("hello"));
  assert.ok(repoOk("mole-hq/app-1"));
  assert.ok(!repoOk("mole-hq/app.git"));
  assert.ok(!repoOk("nope"));
});

test("mole이 맡는 저장소 이름: 한글 이름이면 project, 뒤에 카드 id", () => {
  assert.equal(hostedRepoName("Study Buddy!", "AbC123xyz"), "study-buddy-abc123");
  assert.equal(hostedRepoName("같이 공부", "k9z"), "project-k9z");
  assert.equal(hostedRepoName("Café Map", "q1"), "cafe-map-q1");
});

test("stream-json → 채팅 줄: 글·도구·푸시·끝", () => {
  const lines = [
    JSON.stringify({ type: "system", subtype: "init", session_id: "s" }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "로그인 버튼을 고칠게요." }, { type: "tool_use", name: "Edit", input: { file_path: "/vercel/sandbox/repo/src/Login.tsx" } }] } }),
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "npm test\necho done" } }] } }),
    JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "끝", total_cost_usd: 0.1 }),
    JSON.stringify({ type: "mole_push", ok: true, branch: "mole/agent-abc123" }),
    JSON.stringify({ type: "mole_exit", code: 0 }),
  ];
  const { items, finished } = parseStream(lines, "t1", 0, 5);
  assert.equal(finished, true);
  assert.deepEqual(
    items.map((i) => [i.kind, i.text]),
    [
      ["text", "로그인 버튼을 고칠게요."],
      ["tool", "고침 src/Login.tsx"],
      ["tool", "$ npm test"],
      ["done", "mole/agent-abc123에 올림"],
    ],
  );
  // 같은 줄을 다시 읽으면 같은 id
  assert.deepEqual(parseStream(lines, "t1", 0, 9).items.map((i) => i.id), items.map((i) => i.id));
});

test("stream-json: 인증 실패·도중 멈춤은 오류 줄", () => {
  const { items, finished } = parseStream(
    ["Invalid API key · Please run /login", JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true }), JSON.stringify({ type: "mole_exit", code: 1 })],
    "t2",
    3,
    1,
  );
  assert.equal(finished, true);
  assert.equal(items[0].kind, "error");
  assert.equal(items[0].id, "t2-3");
  assert.equal(items[1].kind, "error");
  assert.equal(items.length, 2);
});

test("다 쓴 줄만 읽고 덜 쓴 마지막 줄은 남김(바이트 위치)", () => {
  const { lines, next } = completeLines('{"a":"가"}\n{"b":', 10);
  assert.deepEqual(lines, ['{"a":"가"}']);
  assert.equal(next, 10 + Buffer.byteLength('{"a":"가"}\n'));
  assert.deepEqual(completeLines("partial", 4), { lines: [], next: 4 });
});

test("도구 한 줄", () => {
  assert.equal(toolLine("Read", { file_path: "/vercel/sandbox/repo/a.ts" }), "읽기 a.ts");
  assert.equal(toolLine("Grep", { pattern: "login" }), "찾기 login");
  assert.equal(toolLine("Mystery"), "Mystery");
});

test("차례 스크립트에 키·프롬프트 글이 들어가지 않는다(환경 변수로만)", () => {
  const script = turnScript();
  assert.ok(script.includes('"$MOLE_PROMPT"'));
  assert.ok(!/sk-ant|ghp_/.test(script));
  assert.ok(script.includes("--continue"));
  assert.ok(script.includes("HEAD:refs/heads/$MOLE_BRANCH"));
});
