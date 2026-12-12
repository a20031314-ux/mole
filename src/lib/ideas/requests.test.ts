import { test } from "node:test";
import assert from "node:assert/strict";
import { briefText, cleanRequestText, groupPrompt, mergeRequests, parseGroups, rankRequests, refContext, requestScore, type RoomRequest } from "./requests.ts";
import type { StructureFeatureView, StructureScreenView } from "./room.ts";

const NOW = Date.UTC(2026, 11, 11, 3);
const DAY = 86_400_000;

const req = (id: string, over: Partial<RoomRequest> = {}): RoomRequest => ({
  id,
  author: `a-${id}`,
  text: `요청 ${id}`,
  kind: "change",
  at: NOW,
  likes: [],
  parent: null,
  pinned: false,
  status: "open",
  taker: null,
  taskId: null,
  ...over,
});

test("요청 글: 앞뒤 공백 빼고, 비면 EMPTY_TEXT", () => {
  assert.deepEqual(cleanRequestText("  글쓰기 칸을 위로 "), { ok: true, value: "글쓰기 칸을 위로" });
  assert.deepEqual(cleanRequestText("   "), { ok: false, error: "EMPTY_TEXT" });
});

test("점수: 써 본 사람 공감은 2, 묶인 의견은 1 + 그 공감, 30일이면 반", () => {
  const tried = new Set(["t1"]);
  const top = req("a", { likes: ["x", "t1"] });
  const child = req("b", { parent: "a", likes: ["y"] });
  assert.equal(requestScore(top, [child], tried, NOW), 2 + 1 + 1 + 1);
  assert.equal(requestScore({ ...top, at: NOW - 30 * DAY }, [], tried, NOW), 1.5);
});

test("순서: 열린 것 먼저 — 고정 → 오류 → 점수, 끝난 것은 뒤", () => {
  const list = [
    req("many", { likes: ["1", "2", "3"] }),
    req("bug", { kind: "bug" }),
    req("pin", { pinned: true }),
    req("done", { status: "done", likes: ["1", "2", "3", "4"] }),
    req("child", { parent: "many" }),
    req("orphan", { parent: "gone" }),
  ];
  const ranked = rankRequests(list, new Set(), NOW);
  assert.deepEqual(
    ranked.map((r) => r.request.id),
    ["pin", "bug", "many", "orphan", "done"],
  );
  const many = ranked.find((r) => r.request.id === "many")!;
  assert.deepEqual(
    many.children.map((c) => c.id),
    ["child"],
  );
  assert.equal(many.people, 5, "남긴 사람 2 + 공감 3");
});

test("묶기: 대표 밑으로만, 대표를 묶으면 그 밑 의견도 같이, into '' = 풀기", () => {
  const list = [req("a"), req("b"), req("c", { parent: "b" })];
  const merged = mergeRequests(list, "b", "a");
  assert.ok(merged.ok);
  assert.deepEqual(
    merged.value.map((r) => r.parent),
    [null, "a", "a"],
  );
  assert.deepEqual(mergeRequests(merged.value, "a", "b"), { ok: false, error: "BAD_MERGE" }, "묶인 요청 밑으로는 안 됨");
  assert.deepEqual(mergeRequests(list, "a", "a"), { ok: false, error: "BAD_MERGE" });
  const freed = mergeRequests(merged.value, "c", "");
  assert.ok(freed.ok);
  assert.equal(freed.value[2].parent, null);
});

test("AI 묶음 답: 번호를 id로, 한 요청은 한 묶음에만, 틀린 번호는 버림", () => {
  const open = [req("a"), req("b"), req("c"), req("d")];
  assert.deepEqual(parseGroups('{"groups":[{"into":0,"ids":[1,1,0,7]},{"into":1,"ids":[2]},{"into":2,"ids":[3]}]}', open), [
    { into: "a", ids: ["b"] },
    { into: "c", ids: ["d"] },
  ]);
  assert.deepEqual(parseGroups("없음", open), []);
  assert.match(groupPrompt("mole", open), /\[3\] 요청 d/);
});

const features = [
  {
    id: "ideas",
    label: "아이디어",
    summary: "",
    description: "",
    tabs: [],
    actions: [{ id: "ideas.post", name: "post", label: "글쓰기", args: "", result: "", note: "", admin: false }],
    links: [],
    files: [{ kind: "api", path: "src/app/api/ideas/route.ts" }],
  },
] as StructureFeatureView[];
const screens = [
  { id: "ideas", label: "아이디어", feature: "ideas", image: "", parts: [{ id: "ideas.compose", label: "글쓰기", path: "src/components/Ideas.tsx", actions: ["ideas.post"] }] },
] as StructureScreenView[];

test("대상 → 볼 파일·동작", () => {
  assert.deepEqual(refContext({ kind: "action", id: "ideas.post", label: "글쓰기" }, { features, screens }), {
    files: ["src/app/api/ideas/route.ts", "src/components/Ideas.tsx"],
    actions: ["ideas.post"],
  });
  assert.deepEqual(refContext({ kind: "screen", id: "ideas", label: "아이디어" }, { features, screens }), { files: ["src/components/Ideas.tsx"], actions: ["ideas.post"] });
  assert.deepEqual(refContext(undefined, { features, screens }), { files: [], actions: [] });
});

test("작업 요청서: 요청·근거·같은 의견·볼 곳·브랜치, 이름 없이", () => {
  const ranked = rankRequests(
    [req("a1b2c3d4", { ref: { kind: "action", id: "ideas.post", label: "글쓰기" }, likes: ["t"] }), req("e5", { parent: "a1b2c3d4", text: "위로 올려 주세요" })],
    new Set(["t"]),
    NOW,
  )[0];
  const text = briefText({ project: "mole", repo: "gachi/mole", branch: "t/abcdef-x", ranked, context: refContext(ranked.request.ref, { features, screens }) });
  assert.match(text, /# 작업 요청 · mole/);
  assert.match(text, /요청 번호: a1b2c3/);
  assert.match(text, /브랜치: t\/abcdef-x/);
  assert.match(text, /공감·같은 의견을 낸 사람 3명, 그중 데모를 써 본 사람 1명/);
  assert.match(text, /- 위로 올려 주세요/);
  assert.match(text, /- src\/components\/Ideas.tsx/);
  assert.doesNotMatch(text, /a-a1b2c3d4/, "남긴 사람 계정은 넣지 않음");
});
