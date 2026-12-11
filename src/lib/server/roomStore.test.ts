import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { branchFor, commandIssue, taskForIssueBody } from "../ideas/room.ts";
import { addCommand, addDecision, addTask, addThreadItem, applyGithubEvent, listThread, githubSignatureOk, readRoom, setGithubLogin, setRepo, toggleWaitlist, updateTask } from "./roomStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 9, 3);

test("웹훅 서명: 비밀 값으로 만든 sha256만 통과", () => {
  const body = '{"a":1}';
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(githubSignatureOk("s3cret", body, sig), true);
  assert.equal(githubSignatureOk("other", body, sig), false);
  assert.equal(githubSignatureOk("s3cret", body, null), false);
});

test("할 일 끝냄·결정은 타임라인에, PR 합쳐지면 할 일 끝냄 + 기여, 미리보기 주소", async () => {
  await runWithTenant("room-a", async () => {
    const card = "card1";
    const added = await addTask(card, { title: "시간표 공유", area: "", assignee: "dev" }, NOW);
    assert.ok(added.ok);
    const task = (await readRoom(card)).tasks[0];
    await updateTask(card, task.id, { status: "done" }, "dev", NOW);
    await updateTask(card, task.id, { status: "done" }, "dev", NOW);
    await addDecision(card, "lead", "로그인은 학교 이메일만", NOW);
    let room = await readRoom(card);
    assert.deepEqual(room.timeline.map((e) => e.kind), ["task", "decision"], "끝냄은 한 번만");

    // PR: 다른 저장소는 무시, 방 저장소의 t/<id6> 브랜치면 할 일에 붙음
    const other = await addTask(card, { title: "Board", area: "", assignee: "" }, NOW);
    assert.ok(other.ok);
    const board = (await readRoom(card)).tasks[1];
    await setRepo(card, "gachi/app");
    await setGithubLogin(card, "dev", "Dev-GH");
    const pr = (action: string, merged = false) => ({
      action,
      repository: { full_name: "gachi/app" },
      pull_request: { number: 7, title: "게시판", html_url: "https://github.com/gachi/app/pull/7", merged, user: { login: "dev-gh" }, head: { ref: branchFor(board) } },
    });
    assert.deepEqual(await applyGithubEvent(card, "pull_request", { ...pr("opened"), repository: { full_name: "x/y" } }, NOW), { applied: false });
    await applyGithubEvent(card, "pull_request", pr("opened"), NOW);
    room = await readRoom(card);
    assert.equal(room.tasks[1].status, "doing");
    assert.equal(room.tasks[1].assignee, "dev", "GitHub 아이디로 담당을 채움");

    await applyGithubEvent(card, "deployment_status", { repository: { full_name: "gachi/app" }, deployment_status: { state: "success", environment_url: "https://app-pr7.vercel.app" }, deployment: { ref: branchFor(board) } }, NOW);
    assert.equal((await readRoom(card)).tasks[1].pr?.preview, "https://app-pr7.vercel.app");

    await applyGithubEvent(card, "pull_request", pr("closed", true), NOW);
    await applyGithubEvent(card, "pull_request", pr("closed", true), NOW);
    room = await readRoom(card);
    assert.equal(room.tasks[1].status, "done");
    assert.equal(room.timeline.filter((e) => e.kind === "merge" && e.account === "dev").length, 1, "합쳐짐은 한 번만");
  });
});

test("써보고 싶어요 대기 명단은 넣고 빼기", async () => {
  await runWithTenant("room-b", async () => {
    await toggleWaitlist("c", "u");
    assert.deepEqual((await readRoom("c")).waitlist, ["u"]);
    await toggleWaitlist("c", "u");
    assert.deepEqual((await readRoom("c")).waitlist, []);
  });
});

test("구조도: 주소 저장 → 가져와 거른 뒤 저장, 블록 맡기·놓기", async () => {
  const { setStructureUrl, refreshStructure, readStructure, setOwner } = await import("./roomStore.ts");
  await runWithTenant("room-c", async () => {
    assert.deepEqual(await refreshStructure("c", "https://x", NOW), { ok: false, error: "NO_STRUCTURE" });
    await setStructureUrl("c", "self");
    let asked = "";
    const fake = (async (url: string) => {
      asked = url;
      return new Response(
        JSON.stringify({
          version: 1,
          features: [{ id: "ideas", label: "아이디어", actions: [{ id: "ideas.post", name: "post" }] }],
          screens: [{ id: "ideas", label: "아이디어", feature: "ideas", image: "structure/screens/ideas.png", parts: [{ id: "ideas.ideas", label: "아이디어", path: "src/components/Ideas.tsx", actions: ["ideas.post"] }] }],
        }),
      );
    }) as unknown as typeof fetch;
    const got = await refreshStructure("c", "https://app.example", NOW, fake);
    assert.ok(got.ok);
    assert.equal(asked, "https://app.example/structure.json");
    assert.equal((await readStructure("c"))?.features[0].id, "ideas");
    assert.deepEqual((await readStructure("c"))?.screens[0].parts[0].actions, ["ideas.post"]);
    const broken = (async () => new Response("not json")) as unknown as typeof fetch;
    assert.deepEqual(await refreshStructure("c", "https://app.example", NOW, broken), { ok: false, error: "STRUCTURE_FETCH" });
    await setOwner("c", "ideas.post", "me");
    assert.equal((await readRoom("c")).owners["ideas.post"], "me");
    await setOwner("c", "ideas.post", null);
    assert.deepEqual((await readRoom("c")).owners, {});
  });
});

test("데모 주소·대화에 붙인 구조도 대상", async () => {
  const { setDemoUrl, addMessage, listMessages } = await import("./roomStore.ts");
  await runWithTenant("room-d", async () => {
    assert.deepEqual(await setDemoUrl("d", "http://x.example"), { ok: false, error: "BAD_URL" });
    await setDemoUrl("d", "self");
    assert.equal((await readRoom("d")).demoUrl, "self");
    await addMessage("d", "me", "버튼 줄이자", NOW, { kind: "screen", id: "screen.club", label: "홈" });
    await addMessage("d", "me", "그냥 말", NOW, { kind: "nope", id: "x", label: "y" });
    const [withRef, plain] = await listMessages("d");
    assert.deepEqual(withRef.ref, { kind: "screen", id: "screen.club", label: "홈" });
    assert.equal(plain.ref, undefined, "모양이 틀린 대상은 버리고 말만");
  });
});

test("시작 단계 자동 확인: 웹훅 ping → 저장소 연결, 운영 배포 → 빈 데모 주소 채움, 저장소 바꾸면 다시", async () => {
  await runWithTenant("room-setup", async () => {
    const card = "card-setup";
    await setRepo(card, "gachi/app");
    assert.equal((await readRoom(card)).setup.hookAt, 0);
    // 다른 저장소의 ping은 무시
    await applyGithubEvent(card, "ping", { repository: { full_name: "other/app" } }, NOW);
    assert.equal((await readRoom(card)).setup.hookAt, 0);
    await applyGithubEvent(card, "ping", { repository: { full_name: "gachi/app" } }, NOW);
    assert.equal((await readRoom(card)).setup.hookAt, NOW);

    // 미리보기 배포는 데모 주소가 되지 않음, 운영 배포는 됨
    await applyGithubEvent(card, "deployment_status", { repository: { full_name: "gachi/app" }, deployment_status: { state: "success", environment_url: "https://app-git-x.vercel.app" }, deployment: { ref: "t/abc", environment: "Preview" } }, NOW);
    assert.equal((await readRoom(card)).demoUrl, "");
    await applyGithubEvent(card, "deployment_status", { repository: { full_name: "gachi/app" }, deployment_status: { state: "success", environment_url: "https://app.vercel.app" }, deployment: { ref: "main", environment: "Production" } }, NOW);
    assert.equal((await readRoom(card)).demoUrl, "https://app.vercel.app/");
    // 이미 있으면 덮지 않음
    await applyGithubEvent(card, "deployment_status", { repository: { full_name: "gachi/app" }, deployment_status: { state: "success", environment_url: "https://new.vercel.app" }, deployment: { ref: "main", environment: "Production" } }, NOW);
    assert.equal((await readRoom(card)).demoUrl, "https://app.vercel.app/");

    await setRepo(card, "gachi/app2");
    assert.equal((await readRoom(card)).setup.hookAt, 0);
  });
});

test("명령 스레드: @claude 명령 → 이슈 본문 표시로 이어짐 → 에이전트 댓글(고치면 같은 줄) → PR(claude/issue-N) · 미리보기 · 합쳐짐", async () => {
  await runWithTenant("room-cmd", async () => {
    const card = "card-cmd";
    const repo = { full_name: "gachi/app" };
    await setRepo(card, "gachi/app");
    const made = await addCommand(card, "lead", { text: "점심 피크 10분 전 알림 추가", from: "점심 피크 알림", agent: true }, NOW);
    assert.ok(made.ok);
    const task = made.value;
    assert.equal(task.agent, true);
    assert.equal(task.assignee, null, "@claude 명령은 사람 담당 없이");
    assert.equal(task.title, "점심 피크 10분 전 알림 추가");
    const issue = commandIssue({ project: "학식", task, text: "점심 피크 10분 전 알림 추가" });
    assert.ok(issue.body.startsWith("@claude 점심 피크 10분 전 알림 추가"));
    assert.ok(issue.body.includes("> 점심 피크 알림"));
    assert.equal(taskForIssueBody([task], issue.body)?.id, task.id);

    // 멤버가 GitHub에서 이슈를 올림 → 이어지고 진행 중
    await applyGithubEvent(card, "issues", { action: "opened", repository: repo, issue: { number: 12, html_url: "https://github.com/gachi/app/issues/12", body: issue.body, state: "open" } }, NOW);
    let room = await readRoom(card);
    assert.deepEqual(room.tasks[0].issue, { number: 12, url: "https://github.com/gachi/app/issues/12", state: "open" });
    assert.equal(room.tasks[0].status, "doing");

    // 에이전트 진행 댓글 → 고쳐지면 같은 줄
    const c = (action: string, body: string, login = "claude[bot]") => ({ action, repository: repo, issue: { number: 12 }, comment: { id: 900, body, html_url: "https://x/c/900", user: { login } } });
    await applyGithubEvent(card, "issue_comment", c("created", "- [ ] 코드 읽기"), NOW);
    await applyGithubEvent(card, "issue_comment", c("edited", "- [x] 코드 읽기\n- [x] 알림 추가"), NOW + 1);
    // 방에서 보낸 추가 명령을 사람이 GitHub에 붙인 댓글은 겹치지 않게
    await addThreadItem(card, task.id, { kind: "say", author: "lead", login: "", text: "문구는 짧게", at: NOW + 2, toAgent: true });
    await applyGithubEvent(card, "issue_comment", { action: "created", repository: repo, issue: { number: 12 }, comment: { id: 901, body: "@claude 문구는 짧게", user: { login: "lead-gh" } } }, NOW + 3);
    // 다른 이슈 댓글은 무시
    assert.equal((await applyGithubEvent(card, "issue_comment", { action: "created", repository: repo, issue: { number: 99 }, comment: { id: 1, body: "x", user: { login: "a" } } }, NOW)).applied, false);

    // Claude Code Action 브랜치 claude/issue-12-… 의 PR → 이 명령에
    await applyGithubEvent(card, "pull_request", { action: "opened", repository: repo, pull_request: { number: 13, title: "알림 추가", html_url: "https://github.com/gachi/app/pull/13", user: { login: "claude[bot]" }, head: { ref: "claude/issue-12-20261211-0310" } } }, NOW + 4);
    await applyGithubEvent(card, "deployment_status", { repository: repo, deployment_status: { state: "success", environment_url: "https://app-git-c.vercel.app" }, deployment: { ref: "claude/issue-12-20261211-0310", environment: "Preview" } }, NOW + 5);
    await applyGithubEvent(card, "pull_request", { action: "closed", repository: repo, pull_request: { number: 13, title: "알림 추가", html_url: "https://github.com/gachi/app/pull/13", merged: true, user: { login: "claude[bot]" }, head: { ref: "claude/issue-12-20261211-0310" } } }, NOW + 6);
    room = await readRoom(card);
    assert.equal(room.tasks[0].pr?.number, 13);
    assert.equal(room.tasks[0].pr?.preview, "https://app-git-c.vercel.app");
    assert.equal(room.tasks[0].status, "done");

    const items = await listThread(card, task.id);
    assert.deepEqual(
      items.map((i) => `${i.kind}:${i.text.split("\n")[0]}`),
      ["say:점심 피크 10분 전 알림 추가", "event:이슈 #12 열림", "agent:- [x] 코드 읽기", "say:문구는 짧게", "event:PR #13 열림 · 알림 추가", "event:미리보기 준비됨", "event:PR #13 합쳐짐"],
    );
  });
});
