import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { clubMembers, clubPending, clubRole, decideJoin, forgetClub, joinClub, leaveClub, readNotices, readPosts, removePost, writePost } from "./clubStore.ts";
import { TEMPLATES, findTemplate } from "../templates.ts";
import { cleanPostText } from "../club/rules.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const OWNER = "lb_" + "1".repeat(24);
const A = "lb_" + "2".repeat(24);
const B = "lb_" + "3".repeat(24);
const inClub = <T,>(fn: () => Promise<T>) => runWithTenant("club-a", fn);

test("승인제: 신청 → 수락하면 회원, 거절하면 없음. 관리자는 늘 회원", async () => {
  await inClub(async () => {
    assert.equal(await clubRole(OWNER, [OWNER]), "owner");
    assert.equal(await joinClub(A, "approval"), "pending");
    assert.equal(await joinClub(B, "approval"), "pending");
    assert.equal(await clubRole(A, [OWNER]), "pending");
    assert.equal((await clubPending()).length, 2);
    assert.ok(await decideJoin(A, true));
    assert.ok(await decideJoin(B, false));
    assert.equal(await clubRole(A, [OWNER]), "member");
    assert.equal(await clubRole(B, [OWNER]), "none");
    assert.equal(await decideJoin(B, true), false);
  });
  // 다른 가게에는 회원이 없다.
  assert.equal(await runWithTenant("club-b", () => clubRole(A, [])), "none");
});

test("바로 가입·탈퇴", async () => {
  await runWithTenant("club-open", async () => {
    assert.equal(await joinClub(A, "open"), "member");
    assert.equal((await clubMembers()).length, 1);
    await leaveClub(A);
    assert.equal(await clubRole(A, []), "none");
  });
});

test("글·공지: 쓰고 읽고, 쓴 사람이나 관리자만 지움", async () => {
  await inClub(async () => {
    const notice = await writePost({ author: OWNER, text: "토요일 7시 정기 모임", notice: true }, 1000);
    const post = await writePost({ author: A, text: "처음 왔어요", notice: false }, 2000);
    assert.deepEqual((await readNotices()).map((p) => p.id), [notice.id]);
    assert.deepEqual((await readPosts()).map((p) => p.id), [post.id]);
    assert.equal(await removePost(post.id, B, false), false);
    assert.equal(await removePost(post.id, OWNER, true), true);
    assert.equal((await readPosts()).length, 0);
    await writePost({ author: A, text: "다시 왔어요", notice: false }, 3000);
    await forgetClub(A);
    assert.equal((await readPosts()).length, 0);
    assert.equal(await clubRole(A, [OWNER]), "none");
    assert.equal((await readNotices()).length, 1);
  });
});

test("템플릿: 동호회 계열은 club·meet 켜고 데이팅 끔", () => {
  for (const id of ["club", "running", "study"]) {
    const template = findTemplate(id)!;
    assert.equal(template.modules.club, true);
    assert.equal(template.modules.dating, false);
  }
  assert.equal(findTemplate("nope"), null);
  assert.equal(new Set(TEMPLATES.map((t) => t.id)).size, TEMPLATES.length);
});

test("글 정리: 줄바꿈 살리고 빈 줄은 하나까지", () => {
  assert.equal(cleanPostText("  첫 줄 \r\n둘째 줄\n\n\n\n셋째\u0007 줄  "), "첫 줄\n둘째 줄\n\n셋째 줄");
  assert.equal(cleanPostText(3), "");
});
