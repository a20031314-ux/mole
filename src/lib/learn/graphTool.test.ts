import { test } from "node:test";
import assert from "node:assert/strict";
import { features, gridStep, lineThrough, pan, rangeOf, show, showPoint, snap, viewOf, zoom } from "./graphTool.ts";

test("수 보이기: 정수·분수·소수", () => {
  assert.equal(show(3), "3");
  assert.equal(show(-2), "-2");
  assert.equal(show(0.5), "1/2");
  assert.equal(show(-4 / 3), "-4/3");
  assert.equal(show(Math.SQRT2), "1.41");
  assert.equal(showPoint([2, -3]), "(2, -3)");
});

test("두 점 잇기: 기울기와 식", () => {
  const a = lineThrough([1, 3], [3, 7]);
  assert.ok(a && a.kind === "slope");
  assert.equal(a.slope, "2");
  assert.equal(a.equation, "y = 2x + 1");
  assert.equal(a.fn(5), 11);
  assert.equal(lineThrough([0, 1], [3, -2])!.equation, "y = -x + 1");
  assert.equal(lineThrough([0, 0], [2, 1])!.equation, "y = 1/2x");
  assert.equal(lineThrough([0, 2], [4, 2])!.equation, "y = 2");
  assert.equal(lineThrough([0, -1], [1, -3])!.equation, "y = -2x - 1");
  const v = lineThrough([2, 1], [2, 5]);
  assert.ok(v && v.kind === "vertical" && v.equation === "x = 2" && v.slope === "없음");
  assert.equal(lineThrough([1, 1], [1, 1]), null);
});

test("확대·이동: 누른 곳이 제자리, 한도 안", () => {
  const v = viewOf([-5, 5], [-5, 5]);
  assert.deepEqual(v, { cx: 0, cy: 0, span: 10 });
  const z = zoom(v, 0.5, [4, 0]);
  assert.equal(z.span, 5);
  assert.equal(z.cx, 2); // 4 + (0 - 4) × 0.5
  assert.equal(zoom(v, 0.0001).span, 0.5);
  assert.equal(zoom(v, 1000).span, 200);
  assert.deepEqual(rangeOf(pan(v, 1, -2)), { x: [-4, 6], y: [-7, 3] });
});

test("격자: 화면 폭에 맞춘 칸과 반 칸 맞춤", () => {
  assert.equal(gridStep(10), 1);
  assert.equal(gridStep(25), 2);
  assert.equal(gridStep(60), 5);
  assert.equal(gridStep(3), 0.2);
  assert.equal(snap(1.26, 1), 1.5);
  assert.equal(snap(-0.2, 1), 0);
});

test("찾기: 이차함수와 직선의 교점·꼭짓점·x절편", () => {
  const f = (x: number) => x * x - 4 * x + 1;
  const g = (x: number) => -x + 1;
  const found = features([f, g], [-1, 5]);
  const of = (kind: string) => found.filter((p) => p.kind === kind).map((p) => p.at);
  assert.deepEqual(of("꼭짓점"), [[2, -3]]);
  assert.deepEqual(
    of("교점").map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]),
    [
      [0, 1],
      [3, -2],
    ],
  );
  assert.ok(of("x절편").some(([x]) => Math.abs(x - 1) < 1e-6)); // g의 x절편
  assert.equal(of("x절편").length, 3); // f 둘(2 ± √3) + g 하나
});
