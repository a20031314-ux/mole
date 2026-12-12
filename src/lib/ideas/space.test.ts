import { test } from "node:test";
import assert from "node:assert/strict";
import { SPACE_LIMITS, VOICE, cleanSignal, cleanSpace, defaultSpace, findBlock, offerer, pageFromRecipe, parseGenerated, postSpaceChat, recipeFor, setKv, touchRoster } from "./space.ts";

let n = 0;
const rand = () => `r${(n++).toString(36)}`;

test("기본 템플릿은 그대로 다시 저장할 수 있다", () => {
  const space = defaultSpace();
  const cleaned = cleanSpace(space, 5, rand);
  assert.ok(cleaned.ok);
  assert.equal(cleaned.value.pages[0].blocks.length, space.pages[0].blocks.length);
  assert.equal(cleaned.value.at, 5);
  assert.equal(cleaned.value.custom, true);
});

test("보이스룸 회의실은 통화 + 공통 채팅 페이지", () => {
  const recipe = recipeFor("보이스룸 회의실 만들어줘");
  assert.ok(recipe);
  const page = pageFromRecipe(recipe, "보이스룸 회의실 만들어줘", rand);
  const kinds = page.blocks.map((b) => b.kind);
  assert.ok(kinds.includes("voice"));
  assert.ok(kinds.includes("chat"));
  assert.equal(new Set(page.blocks.map((b) => b.id)).size, page.blocks.length);
  assert.equal(recipeFor("make a voice call room")?.title, "보이스룸 회의실");
  assert.equal(recipeFor("주사위 굴리기"), null);
});

test("블록 모양이 틀리면 통째로 거절", () => {
  const bad = cleanSpace({ pages: [{ id: "a", title: "A", blocks: [{ kind: "shortcut", target: "nowhere" }] }] }, 1, rand);
  assert.equal(bad.ok, false);
  const empty = cleanSpace({ pages: [{ id: "a", title: "A", blocks: [{ kind: "custom", html: " " }] }] }, 1, rand);
  assert.deepEqual(empty, { ok: false, error: "EMPTY_CODE" });
  const long = cleanSpace({ pages: [{ id: "a", title: "A", blocks: [{ kind: "custom", html: "x".repeat(SPACE_LIMITS.html + 1) }] }] }, 1, rand);
  assert.deepEqual(long, { ok: false, error: "CODE_TOO_LONG" });
});

test("블록 id는 공간 전체에서 하나", () => {
  const cleaned = cleanSpace(
    {
      pages: [
        { id: "a", title: "A", blocks: [{ id: "x", kind: "chat", title: "채팅" }] },
        { id: "b", title: "B", blocks: [{ id: "x", kind: "notes", title: "메모" }] },
      ],
    },
    1,
    rand,
  );
  assert.ok(cleaned.ok);
  const ids = cleaned.value.pages.flatMap((p) => p.blocks.map((b) => b.id));
  assert.equal(new Set(ids).size, 2);
  assert.equal(findBlock(cleaned.value, "x")?.kind, "chat");
});

test("AI 답에서 JSON을 꺼내고, 남길 페이지 id는 그대로", () => {
  const answer = `좋아요.\n{"title":"투표","blocks":[{"kind":"custom","title":"투표","html":"<div id=v></div><script>mole.get('v')</script>"},{"kind":"chat","title":"채팅","size":"half"}]}`;
  const page = parseGenerated(answer, "투표 만들어줘", rand, "keep-me");
  assert.ok(page);
  assert.equal(page.id, "keep-me");
  assert.equal(page.from, "agent");
  assert.equal(page.blocks[1].size, "half");
  assert.equal(parseGenerated("못 해요", "x", rand), null);
  assert.equal(parseGenerated(`{"title":"빈","blocks":[]}`, "x", rand), null);
});

test("직접 코드 저장소는 크기를 넘지 않는다", () => {
  const a = setKv({}, "count", 3);
  assert.ok(a.ok);
  assert.deepEqual(a.value, { count: 3 });
  assert.deepEqual(setKv(a.value, "count", null), { ok: true, value: {} });
  assert.equal(setKv({}, "big", "x".repeat(SPACE_LIMITS.data)).ok, false);
  assert.equal(setKv({}, "", 1).ok, false);
});

test("블록 채팅: 빈 글·너무 빠른 글은 막고 최근 것만 남김", () => {
  assert.equal(postSpaceChat([], { id: "1", author: "a", text: "  ", now: 0 }).ok, false);
  const first = postSpaceChat([], { id: "1", author: "a", text: "こんにちは", now: 1000 });
  assert.ok(first.ok);
  assert.equal(postSpaceChat(first.value.list, { id: "2", author: "a", text: "hola", now: 1500 }).ok, false);
  const many = Array.from({ length: SPACE_LIMITS.chatKeep }, (_, i) => ({ id: String(i), author: "b", text: "สวัสดี", at: i }));
  const after = postSpaceChat(many, { id: "x", author: "a", text: "안녕", now: 99_999 });
  assert.ok(after.ok);
  assert.equal(after.value.list.length, SPACE_LIMITS.chatKeep);
  assert.equal(after.value.list.at(-1)?.text, "안녕");
});

test("통화: 소식 없는 사람은 빠지고, 꽉 차면 못 들어감", () => {
  let roster = {};
  for (let i = 0; i < VOICE.max; i++) {
    const r = touchRoster(roster, `u${i}`, { name: `n${i}`, muted: false, now: 1000 });
    assert.ok(r.ok);
    roster = r.value;
  }
  assert.deepEqual(touchRoster(roster, "late", { name: "x", muted: false, now: 1000 }), { ok: false, error: "VOICE_FULL" });
  const later = touchRoster(roster, "late", { name: "x", muted: true, now: 1000 + VOICE.aliveMs });
  assert.ok(later.ok);
  assert.deepEqual(Object.keys(later.value), ["late"]);
  assert.equal(offerer("b", "a"), "a");
  assert.equal(offerer("a", "b"), "a");
});

test("신호는 종류와 크기를 본다", () => {
  assert.ok(cleanSignal("a", { type: "offer", data: { sdp: "v=0" } }).ok);
  assert.equal(cleanSignal("a", { type: "hack", data: {} }).ok, false);
  assert.equal(cleanSignal("a", { type: "ice", data: "x".repeat(VOICE.signalMax + 10) }).ok, false);
});

test("공개 범위: 비공개 공간은 아무것도 안 보이고, 공개면 누구나 블록만", async () => {
  const { publicSpace, visitorMay } = await import("./space.ts");
  const made = cleanSpace(
    {
      visibility: "private",
      pages: [
        {
          id: "a",
          title: "회의실",
          blocks: [
            { id: "v", kind: "voice", title: "통화", share: "public" },
            { id: "n", kind: "notes", title: "메모", share: "public" },
            { id: "k", kind: "custom", title: "설정", html: "<p>x</p>" },
          ],
        },
        { id: "b", title: "작업실", blocks: [{ id: "s", kind: "shortcut", title: "할 일", target: "tasks", share: "public" }] },
      ],
    },
    1,
    rand,
  );
  assert.ok(made.ok);
  assert.equal(publicSpace(made.value), null);
  assert.equal(visitorMay(made.value, "v", "write"), false);
  const open = { ...made.value, visibility: "public" as const };
  const shown = publicSpace(open);
  assert.ok(shown);
  assert.deepEqual(
    shown.pages.map((p) => p.id),
    ["a"],
  );
  assert.deepEqual(
    shown.pages[0].blocks.map((b) => b.id),
    ["v", "n"],
  );
  assert.equal(visitorMay(open, "v", "write"), true);
  assert.equal(visitorMay(open, "n", "read"), true);
  assert.equal(visitorMay(open, "n", "write"), false);
  assert.equal(visitorMay(open, "k", "read"), false);
  assert.equal(visitorMay(open, "s", "read"), false);
});

test("팀 시간표 블록: 일정·시간표 요청이면 팀 일정 레시피, 공개로 적어도 멤버만", async () => {
  const { recipeFor, cleanBlock } = await import("./space.ts");
  assert.equal(recipeFor("팀 일정 잡는 페이지 만들어줘")?.blocks[0].kind, "team");
  assert.equal(recipeFor("보이스룸 회의실 만들어줘")?.blocks[0].kind, "voice");
  const team = cleanBlock({ kind: "team", share: "public" }, "b1");
  assert.ok(team.ok && team.value.share === "members" && team.value.title === "팀 시간표");
});

test("프로필 공간: 기본은 공개, 바로가기는 못 쓰고 참여 프로젝트는 프로필만", async () => {
  const { defaultProfileSpace, publicSpace, KINDS_FOR } = await import("./space.ts");
  const profile = defaultProfileSpace();
  assert.equal(profile.visibility, "public");
  assert.ok(publicSpace(profile));
  assert.ok(cleanSpace(profile, 1, rand, "profile").ok);
  assert.deepEqual(cleanSpace(profile, 1, rand, "card"), { ok: false, error: "BAD_BLOCK" });
  assert.deepEqual(cleanSpace(defaultSpace(), 1, rand, "profile"), { ok: false, error: "BAD_BLOCK" });
  assert.ok(!KINDS_FOR.card.includes("projects"));
  // 레시피도 그 공간에서 못 쓰는 블록은 뺀다.
  const recipe = recipeFor("포트폴리오 만들어줘", "card");
  assert.ok(recipe);
  assert.ok(pageFromRecipe(recipe, "x", rand, "card").blocks.every((b) => b.kind !== "projects"));
  assert.ok(pageFromRecipe(recipe, "x", rand, "profile").blocks.some((b) => b.kind === "projects"));
});
