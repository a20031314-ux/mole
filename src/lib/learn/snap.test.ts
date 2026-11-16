import { test } from "node:test";
import assert from "node:assert/strict";
import { countByConcept, parseSnapReply, readImage, snapPrompt, snapView, type Snap } from "./snap.ts";

const CONCEPTS = ["판별식", "꼭짓점"];

test("응답 읽기: 앞뒤 글이 붙어도 JSON만, 개념은 목록에 있을 때만", () => {
  const raw = `알겠습니다.\n{"readable":true,"text":"x² + 4x + k = 0 이 중근을 가질 때 k는?","graph":"","concept":"판별식","level":2,"hints":["중근이면?","D = 0","16 - 4k = 0"],"steps":["D = 16 - 4k = 0","k = 4"],"answer":"4"}\n끝`;
  const read = parseSnapReply(raw, CONCEPTS)!;
  assert.equal(read.readable, true);
  assert.equal(read.concept, "판별식");
  assert.equal(read.hints.length, 3);
  assert.equal(read.answer, "4");
  assert.equal(parseSnapReply(raw.replace('"판별식"', '"근의 공식"'), CONCEPTS)!.concept, "");
});

test("응답 읽기: 못 읽는 그래프는 버리고, 읽은 그래프는 둔다", () => {
  const good = parseSnapReply(JSON.stringify({ text: "꼭짓점?", graph: "곡선 y = x² - 4x + 1\n점 P(2, -3)", hints: [] }), CONCEPTS)!;
  assert.equal(good.graph, "곡선 y = x² - 4x + 1\n점 P(2, -3)");
  const bad = parseSnapReply(JSON.stringify({ text: "꼭짓점?", graph: "포물선을 그린다" }), CONCEPTS)!;
  assert.equal(bad.graph, "");
});

test("응답 읽기: 문제가 아니면 readable false, JSON이 아니면 null", () => {
  assert.equal(parseSnapReply('{"readable":false}', CONCEPTS)!.readable, false);
  assert.equal(parseSnapReply("모르겠어요", CONCEPTS), null);
  assert.equal(parseSnapReply("{깨진", CONCEPTS), null);
});

test("사진: data URL 형식·크기만", () => {
  const data = "A".repeat(400);
  assert.equal(readImage(`data:image/jpeg;base64,${data}`)!.media, "image/jpeg");
  assert.equal(readImage(`data:image/gif;base64,${data}`), null);
  assert.equal(readImage("data:image/jpeg;base64,AAAA"), null);
  assert.equal(readImage(`data:image/jpeg;base64,${"A".repeat(1_500_000)}`), null);
  assert.equal(readImage(42), null);
});

test("학생에게는 연 힌트만, 정답·풀이는 없음", () => {
  const snap: Snap = {
    id: "a1b2c3d4e5f6", student: "s", at: 1, image: "data:", text: "q", graph: "", concept: "c", level: 2, readable: true,
    hints: ["h1", "h2", "h3"], steps: ["s1"], answer: "4", opened: 1, status: "new", question: "", reply: "", doneAt: null,
  };
  const view = snapView(snap) as Record<string, unknown>;
  assert.deepEqual(view.hints, ["h1"]);
  assert.equal(view.hintsTotal, 3);
  assert.equal("answer" in view, false);
  assert.equal("steps" in view, false);
  assert.equal(snapView(snap, false).image, "");
});

test("지시 글에 개념 목록, 개념별 수는 많은 순", () => {
  assert.ok(snapPrompt(CONCEPTS).includes("- 판별식"));
  assert.deepEqual(countByConcept([{ concept: "b" }, { concept: "a" }, { concept: "a" }]), [
    { concept: "a", count: 2 },
    { concept: "b", count: 1 },
  ]);
});
