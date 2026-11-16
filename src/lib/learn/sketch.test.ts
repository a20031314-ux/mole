import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSketchReply, sketchPrompt } from "./sketch.ts";

test("손그림 응답 다듬기: 쓸 수 있는 줄만, 코드 블록 표시 빼기", () => {
  assert.match(sketchPrompt(), /곡선 y = x² - 4x \+ 1/);
  const r = cleanSketchReply("```\n범위 x -2~5, y -5~5\n곡선 y = x² - 2x - 3\n점 A(-1, 0) B(3, 0) C(0, -3)\n다각형 A B C\n이건 설명입니다\n색칠 다각형 A B C\n```");
  assert.equal(r.graph, "범위 x -2~5, y -5~5\n곡선 y = x² - 2x - 3\n점 A(-1, 0) B(3, 0) C(0, -3)\n다각형 A B C\n색칠 다각형 A B C");
  assert.equal(r.dropped, 1);
  assert.deepEqual(cleanSketchReply("그래프가 아니에요"), { graph: "", dropped: 1 });
  assert.deepEqual(cleanSketchReply(""), { graph: "", dropped: 0 });
});
