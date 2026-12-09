import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { branchFor } from "../ideas/room.ts";
import { addDecision, addTask, applyGithubEvent, githubSignatureOk, readRoom, setGithubLogin, setRepo, toggleWaitlist, updateTask } from "./roomStore.ts";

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
