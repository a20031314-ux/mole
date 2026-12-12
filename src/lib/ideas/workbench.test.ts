import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WB_LIMITS,
  agentPrompt,
  agentResult,
  needsCode,
  cleanWorkflow,
  decide,
  defaultWorkflow,
  finishTurn,
  mockTurn,
  newThread,
  parseCoord,
  parseTurn,
  pickRole,
  planCoordinator,
  projectStatus,
  sayInThread,
  splitTasks,
  statusChips,
  summarize,
  touchSeen,
  type Thread,
} from "./workbench.ts";
import { AGENT_KINDS, KINDS_FOR, cleanSpace, defaultSpace, pageFromRecipe, publicSpace, recipeFor, workflowOf } from "./space.ts";

let n = 0;
const rand = () => `r${(n++).toString(36)}`;

function thread(role = "dev"): Thread {
  const made = newThread({ id: "t-1", title: "로그인 화면 고치기", role, by: "a", now: 1, session: "s-1" });
  assert.ok(made.ok);
  return made.value;
}

test("일하는 방식: 모르는 값은 기본으로, 역할 id가 겹치거나 틀리면 뺀다", () => {
  assert.deepEqual(cleanWorkflow(null), defaultWorkflow());
  const w = cleanWorkflow({ roles: [{ id: "dev", name: "개발" }, { id: "dev", name: "겹침" }, { id: "Bad Id", name: "x" }, { id: "pm", name: "기획", note: "일정" }], ask: "always", auto: { requests: true } });
  assert.deepEqual(
    w.roles.map((r) => r.id),
    ["dev", "pm"],
  );
  assert.equal(w.ask, "always");
  assert.deepEqual(w.auto, { coordinator: true, requests: true, meeting: false });
  assert.equal(cleanWorkflow({ roles: [] }).roles.length, defaultWorkflow().roles.length);
});

test("스레드 차례: 말하면 작업 중 → 끝나면 결과 나옴, 도는 중에는 또 못 건다", () => {
  const said = sayInThread(thread(), { id: "m1", by: "a", text: "버튼 색 바꿔줘", now: 10, runner: "mock" });
  assert.ok(said.ok);
  assert.equal(said.value.status, "working");
  assert.equal(said.value.pending?.due, 10 + WB_LIMITS.mockMs);
  assert.equal(sayInThread(said.value, { id: "m2", by: "a", text: "또", now: 11, runner: "mock" }).ok, false);
  const done = finishTurn(said.value, mockTurn(said.value, "버튼 색 바꿔줘", { repo: "o/r", demo: "https://d.example" }), defaultWorkflow(), 20, rand);
  assert.equal(done.status, "review");
  assert.equal(done.pending, null);
  assert.deepEqual(
    done.outputs.map((o) => o.kind),
    ["pr", "demo"],
  );
  assert.equal(done.outputs[0].url, "https://github.com/o/r/pulls");
  assert.equal(summarize(done).count, 2);
});

test("되돌릴 수 없는 일은 사람에게 묻는다 — 작업 방식이 '묻지 않음'이면 묻지 않음", () => {
  const t = sayInThread(thread(), { id: "m1", by: "a", text: "main에 합쳐줘", now: 1, runner: "mock" });
  assert.ok(t.ok);
  const result = mockTurn(t.value, "main에 합쳐줘", { repo: "", demo: "" });
  const asking = finishTurn(t.value, result, defaultWorkflow(), 2, rand);
  assert.equal(asking.status, "asking");
  assert.match(asking.ask, /합쳐줘/);
  const never = finishTurn(t.value, result, { ...defaultWorkflow(), ask: "never" }, 2, rand);
  assert.equal(never.status, "review");
  const yes = decide(asking, true, "a", 3, rand);
  assert.ok(yes.ok);
  assert.equal(yes.value.status, "done");
  assert.equal(decide(yes.value, true, "a", 4, rand).ok, false);
});

test("'결과물마다' 묻기는 결과물이 있으면 확인 필요", () => {
  const t = sayInThread(thread(), { id: "m1", by: "a", text: "고쳐줘", now: 1, runner: "mock" });
  assert.ok(t.ok);
  const asking = finishTurn(t.value, mockTurn(t.value, "고쳐줘", { repo: "", demo: "" }), { ...defaultWorkflow(), ask: "always" }, 2, rand);
  assert.equal(asking.status, "asking");
});

test("코디네이터: 일이면 나눠 역할을 고르고, 아니면 지금 상황", () => {
  const w = defaultWorkflow();
  const plan = planCoordinator("로그인 화면 디자인 시안 그려줘\n결제 API 고쳐줘\nPR 검토해줘", w, []);
  assert.deepEqual(
    plan.tasks.map((t) => t.role),
    ["designer", "dev", "reviewer"],
  );
  assert.equal(planCoordinator("지금 어때?", w, []).tasks.length, 0);
  assert.equal(planCoordinator("고쳐줘", { ...w, auto: { ...w.auto, coordinator: false } }, []).tasks.length, 0);
  assert.deepEqual(splitTasks("a는 이것 그리고 b는 저것"), ["a는 이것", "b는 저것"]);
  assert.equal(pickRole("시안", [{ id: "pm", name: "기획", note: "" }]), "pm");
});

test("AI 답 읽기 — JSON만, 모르는 역할은 낱말로", () => {
  const w = defaultWorkflow();
  const plan = parseCoord('설명 {"reply":"나눴어요","tasks":[{"title":"화면 시안","role":"nobody"}]}', w);
  assert.equal(plan?.tasks[0].role, "designer");
  assert.equal(parseCoord("없음", w), null);
  const turn = parseTurn('{"reply":"했어요","outputs":[{"kind":"pr","title":"PR"},{"kind":"x"}],"ask":""}');
  assert.equal(turn?.outputs.length, 1);
});

test("상태창: 참여(멤버·기여·통화)와 구경(숫자, 이름은 켠 사람만)", () => {
  let seen = touchSeen({}, "m", "member", true, 100);
  seen = touchSeen(seen, "v1", "viewer", false, 100);
  seen = touchSeen(seen, "v2", "viewer", true, 100);
  seen = touchSeen(seen, "h", "viewer", false, 100);
  seen = touchSeen(seen, "h", "helper", false, 110);
  // 기여한 사람은 같은 창 안에 다시 구경해도 참여로 남는다.
  seen = touchSeen(seen, "h", "viewer", false, 120);
  seen = touchSeen(seen, "old", "viewer", false, 120 - WB_LIMITS.seenMs - 1);
  const names = new Map([
    ["m", "민"],
    ["h", "한"],
    ["v2", "보라"],
    ["c", "철"],
  ]);
  const s = projectStatus({ threads: [{ status: "working" }, { status: "asking" }, { status: "done" }], meeting: false, seen, voice: ["c"], onDuty: 2, names, runner: "mock", now: 130 });
  assert.deepEqual(s.participants.map((p) => p.id).sort(), ["c", "h", "m"]);
  assert.equal(s.viewers, 2);
  assert.deepEqual(s.viewerNames, ["보라"]);
  assert.equal(s.meeting, true);
  assert.deepEqual(statusChips(s), ["작업 중 1", "확인 필요 1", "회의 중", "참여 3명", "구경 2명"]);
});

test("기본 템플릿 첫 페이지는 작업 공간(상태창·코디네이터·스레드·결과물), 일하는 방식도 같이 저장된다", () => {
  const space = defaultSpace();
  assert.deepEqual(
    space.pages[0].blocks.map((b) => b.kind),
    ["status", "coordinator", "threads", "thread", "outputs"],
  );
  const cleaned = cleanSpace({ ...space, workflow: { ...defaultWorkflow(), ask: "never" } }, 3, rand);
  assert.ok(cleaned.ok);
  assert.equal(workflowOf(cleaned.value).ask, "never");
  // 에이전트 블록은 공개로 바꿔도 멤버만(상태창은 공개 가능).
  const open = cleanSpace({ ...space, visibility: "public", pages: [{ ...space.pages[0], blocks: space.pages[0].blocks.map((b) => ({ ...b, share: "public" })) }] }, 4, rand);
  assert.ok(open.ok);
  const shown = publicSpace(open.value);
  assert.deepEqual(
    shown?.pages[0].blocks.map((b) => b.kind),
    ["status"],
  );
  assert.equal(shown && "workflow" in shown, false);
  // 프로필 공간은 에이전트 블록을 못 쓴다.
  assert.ok(AGENT_KINDS.every((k) => !KINDS_FOR.profile.includes(k)));
});

test("✦ 만들기: 칸반·회의록·입찰 보드는 키 없이 레시피로", () => {
  const kanban = recipeFor("칸반 보드 만들어줘");
  assert.equal(kanban?.title, "칸반");
  const page = pageFromRecipe(kanban!, "칸반", rand);
  assert.match(page.blocks.find((b) => b.kind === "custom")?.html ?? "", /mole\.threads\(\)/);
  assert.equal(recipeFor("회의록 페이지")?.title, "회의록");
  const bid = recipeFor("입찰 보드 만들어줘");
  assert.equal(bid?.title, "입찰 보드");
  assert.ok(bid?.blocks.every((b) => b.share === "public"));
});

test("Claude Code 차례: 연결된 사람의 말은 agent 차례로, 끝난 줄은 답·작업 브랜치·확인으로", () => {
  const made = newThread({ id: "t1", title: "로그인 고치기", role: "dev", by: "a", now: 1, from: "hand", session: "s" });
  assert.ok(made.ok);
  const said = sayInThread(made.value, { id: "m1", by: "a", text: "버튼 고쳐 줘", now: 10, runner: "claude", agent: "a" });
  assert.ok(said.ok);
  assert.deepEqual(said.value.pending, { text: "버튼 고쳐 줘", due: 10, agent: { account: "a", sent: false, mark: "" } });
  const plain = sayInThread(made.value, { id: "m2", by: "a", text: "x", now: 10, runner: "ai" });
  assert.ok(plain.ok && !plain.value.pending?.agent);

  const prompt = agentPrompt(made.value, { id: "dev", name: "개발자", note: "코드를 고친다" }, "버튼 고쳐 줘");
  assert.match(prompt, /로그인 고치기/);
  assert.match(prompt, /확인 필요:/);

  const items = [
    { id: "u5", kind: "user" as const, text: "옛 말" },
    { id: "x", kind: "text" as const, text: "옛 답" },
    { id: "u10", kind: "user" as const, text: "버튼 고쳐 줘" },
    { id: "r.0", kind: "tool" as const, text: "읽기 src/a.tsx" },
    { id: "r.1", kind: "tool" as const, text: "고침 src/a.tsx" },
    { id: "r.2", kind: "text" as const, text: "버튼 색을 고쳤어요.\n확인 필요: main에 합칠까요?" },
    { id: "r-push", kind: "done" as const, text: "mole/agent-abc에 올림" },
  ];
  const r = agentResult(items, "u10", { repo: "o/r", branch: "mole/agent-abc" });
  assert.equal(r.reply, "버튼 색을 고쳤어요.");
  assert.equal(r.ask, "main에 합칠까요?");
  assert.deepEqual(r.outputs, [{ kind: "pr", title: "작업 브랜치 mole/agent-abc", url: "https://github.com/o/r/compare/mole/agent-abc?expand=1" }]);

  const read = agentResult([{ id: "u1", kind: "user", text: "q" }, { id: "t", kind: "tool", text: "읽기 a" }], "u1", { repo: "o/r", branch: "b" });
  assert.equal(read.reply, "도구 1번");
  assert.deepEqual(read.outputs, []);
  assert.equal(agentResult([], "u1", { repo: "", branch: "" }).reply, "답이 없어요");
});

test("코드를 바꾸는 일만 Claude Code로", () => {
  assert.equal(needsCode("로그인 버튼", "색 고쳐 줘"), true);
  assert.equal(needsCode("결제 오류", "재현해서 수정"), true);
  assert.equal(needsCode("다음 주 계획", "정리해 줘"), false);
  assert.equal(needsCode("경쟁 서비스", "비교해 줘"), false);
  assert.equal(needsCode("회의 요약", "정리하고 코드도 고쳐 줘"), true);
});
