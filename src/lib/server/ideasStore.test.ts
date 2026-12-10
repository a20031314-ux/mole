import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import {
  addComment,
  createCard,
  createPost,
  joinCardSeat,
  listPosts,
  pickCallTargets,
  readLookImage,
  setCardLook,
  readPost,
  reportPost,
  saveSkill,
  setBlock,
} from "./ideasStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 9, 3);

test("사람 찾기 글: 태그 맞는 사람에게만, 첫 응답 시간, 가능해요는 한 번", async () => {
  await runWithTenant("ideas-a", async () => {
    await saveSkill("mech", { tags: ["기계설계"], open: true }, NOW);
    await saveSkill("video", { tags: ["영상편집"] }, NOW);
    await saveSkill("quiet", { tags: ["기계설계"], notify: false }, NOW);
    await saveSkill("blocker", { tags: ["기계설계"] }, NOW);
    await setBlock("blocker", "me", true);

    const made = await createPost("me", { kind: "call", text: "구동부 설계 가능한 분?", tags: "#기계설계" }, NOW);
    assert.ok(made.ok);
    if (!made.ok) return;
    assert.deepEqual(await pickCallTargets(made.value, NOW), ["mech"]);
    assert.equal((await readPost(made.value.id))?.notified, 1);

    const answered = await addComment(made.value.id, "mech", { text: "동아리에서 해봤어요", can: true }, NOW + 5 * 60_000);
    assert.ok(answered.ok && answered.value.firstAnswer);
    assert.equal((await readPost(made.value.id))?.firstAnswerMs, 5 * 60_000);
    assert.deepEqual(await addComment(made.value.id, "mech", { text: "또", can: true }, NOW), { ok: false, error: "ALREADY_ANSWERED" });
    assert.deepEqual(await addComment(made.value.id, "me", { text: "나", can: true }, NOW), { ok: false, error: "OWN_POST" });
  });
});

test("하루 글 5개, 신고 3번이면 목록에서 빠짐, 차단한 사람 글 안 보임", async () => {
  await runWithTenant("ideas-b", async () => {
    for (let i = 0; i < 5; i++) assert.ok((await createPost("a", { kind: "idea", text: `글 ${i}` }, NOW + i)).ok);
    assert.deepEqual(await createPost("a", { kind: "idea", text: "6" }, NOW + 9), { ok: false, error: "TOO_MANY_POSTS" });

    const target = (await listPosts())[0];
    for (const who of ["x", "y", "z"]) await reportPost(target.id, who);
    assert.equal((await listPosts()).length, 4);
    assert.equal((await listPosts({ withHidden: true })).length, 5);
    assert.equal((await listPosts({ blocked: ["a"] })).length, 0);
  });
});

test("카드: 글에서 시작하면 글에 남고, 자리가 다 차면 started, 모집 중 카드는 3개까지", async () => {
  await runWithTenant("ideas-c", async () => {
    const made = await createPost("me", { kind: "idea", text: "PPT 대체 디자인 툴" }, NOW);
    assert.ok(made.ok);
    if (!made.ok) return;
    const card = await createCard("me", { postId: made.value.id, title: "PPT 대체 툴", roles: [{ name: "기획", need: 1 }, { name: "개발", need: 1 }] }, NOW);
    assert.ok(card.ok);
    if (!card.ok) return;
    assert.deepEqual((await readPost(made.value.id))?.cards, [card.value.id]);
    const joined = await joinCardSeat(card.value.id, card.value.roles[1].id, "dev", NOW);
    assert.ok(joined.ok && joined.value.started && joined.value.card.status === "started");

    for (let i = 0; i < 3; i++) assert.ok((await createCard("busy", { title: `카드 ${i}`, roles: [{ name: "개발", need: 2 }] }, NOW)).ok);
    assert.deepEqual(await createCard("busy", { title: "넷째", roles: [{ name: "개발", need: 2 }] }, NOW), { ok: false, error: "TOO_MANY_CARDS" });
  });
});

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("카드 모양: 새 그림은 새 버전, 옛 그림은 지움, 그림 없이 고치면 그대로", async () => {
  await runWithTenant("ideas-look", async () => {
    const made = await createCard("me", { title: "커뮤니티 앱", roles: [{ name: "개발", need: 2 }] }, NOW);
    assert.ok(made.ok);
    const id = made.value.id;
    assert.deepEqual(await setCardLook(id, { kind: "sticker" }), { ok: false, error: "BAD_LOOK" });
    assert.deepEqual(await setCardLook(id, { kind: "icon", image: "data:text/html;base64,PGgxPg==" }), { ok: false, error: "BAD_IMAGE" });

    const first = await setCardLook(id, { kind: "icon", line: "  학과 공지·시간표를   한 앱에서 ", category: "app", image: PNG });
    assert.ok(first.ok);
    const v1 = first.value.look!.image;
    assert.match(v1, /^[0-9a-f]{12}$/);
    assert.equal(first.value.look!.line, "학과 공지·시간표를 한 앱에서");
    assert.equal(await readLookImage(id, v1), PNG);

    const same = await setCardLook(id, { kind: "image", line: "바꿈", category: "nope" });
    assert.ok(same.ok);
    assert.equal(same.value.look!.image, v1, "그림 없이 고치면 그대로");
    assert.equal(same.value.look!.category, "etc", "모르는 분류는 기타");

    const second = await setCardLook(id, { kind: "card", image: PNG, category: "event" });
    assert.ok(second.ok);
    assert.notEqual(second.value.look!.image, v1);
    assert.equal(await readLookImage(id, v1), null, "옛 그림은 지움");

    const cleared = await setCardLook(id, { kind: "icon", image: "" });
    assert.ok(cleared.ok);
    assert.equal(cleared.value.look!.image, "");
    assert.equal(await readLookImage(id, "../../x"), null);
  });
});

test("답글: 원댓글 밑으로 한 단계, 답글에 단 답글도 같은 원댓글 밑, 답글은 가능해요가 못 됨", async () => {
  await runWithTenant("reply-a", async () => {
    const post = await createPost("a", { kind: "call", text: "회로 봐 주실 분", tags: ["회로"] });
    assert.ok(post.ok);
    const c1 = await addComment(post.value.id, "b", { text: "제가요", can: true });
    assert.ok(c1.ok);
    const r1 = await addComment(post.value.id, "a", { text: "감사해요", can: false, replyTo: c1.value.comment.id });
    assert.ok(r1.ok);
    assert.equal(r1.value.parent?.id, c1.value.comment.id);
    const r2 = await addComment(post.value.id, "b", { text: "언제 볼까요", can: false, replyTo: r1.value.comment.id });
    assert.ok(r2.ok);
    assert.equal(r2.value.comment.replyTo, c1.value.comment.id, "답글의 답글도 원댓글 밑");
    assert.deepEqual(await addComment(post.value.id, "c", { text: "저도", can: true, replyTo: c1.value.comment.id }), { ok: false, error: "NOT_CALL" });
    assert.deepEqual(await addComment(post.value.id, "c", { text: "x", can: false, replyTo: "nope" }), { ok: false, error: "NOT_FOUND" });
  });
});
