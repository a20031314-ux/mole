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

// ── 손그림 맞추기 ──
import { fitSketch, polyText, sameFunction } from "./graphTool.ts";
import { parseExpr } from "./graph.ts";

/** 손 떨림 흉내: 정해진 곡선 위 점에 작은 흔들림. */
function wobble(f: (t: number) => [number, number], n = 40, amp = 0.08, seed = 1): [number, number][] {
  let s = seed;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280 - 0.5) * 2 * amp;
  return Array.from({ length: n }, (_, i) => {
    const [x, y] = f(i / (n - 1));
    return [x + rnd(), y + rnd()];
  });
}

test("손그림 → 포물선(꼭짓점·계수를 보기 좋은 수로)", () => {
  const fit = fitSketch(wobble((t) => { const x = -1.5 + 5 * t; return [x, x * x - 2 * x - 3]; }), 1);
  assert.equal(fit?.kind, "parabola");
  assert.equal(fit!.equation, "y = x² - 2x - 3");
  assert.deepEqual(fit!.kind === "parabola" && fit!.vertex, [1, -4]);
  const down = fitSketch(wobble((t) => { const x = -2 + 4 * t; return [x, -0.5 * x * x + 2]; }, 40, 0.06, 7), 1);
  assert.equal(down?.equation, "y = -1/2x² + 2");
});

test("손그림 → 직선·세로선·원·점", () => {
  assert.equal(fitSketch(wobble((t) => { const x = -3 + 6 * t; return [x, 2 * x - 1]; }), 1)?.equation, "y = 2x - 1");
  assert.equal(fitSketch(wobble((t) => [-4 + 8 * t, 1.5]), 1)?.equation, "y = 3/2");
  assert.equal(fitSketch(wobble((t) => [2, -3 + 6 * t]), 1)?.equation, "x = 2");
  const circle = fitSketch(wobble((t) => [1 + 2 * Math.cos(t * 2 * Math.PI), 2 * Math.sin(t * 2 * Math.PI)], 50), 1);
  assert.equal(circle?.equation, "(x - 1)² + y² = 4");
  assert.deepEqual(fitSketch([[1.1, 2.05], [1.12, 2.0], [1.08, 2.02]], 1), { kind: "point", at: [1, 2], equation: "(1, 2)" });
});

test("식 글·같은 함수 비교(답 채점)", () => {
  assert.equal(polyText(1, -2, -3), "y = x² - 2x - 3");
  assert.equal(polyText(0, 1, 0), "y = x");
  assert.equal(polyText(-1, 0, 0), "y = -x²");
  const parse = (s: string) => parseExpr(s);
  assert.equal(sameFunction("y = x² - 2x - 3", "y=(x-3)(x+1)", parse), true);
  assert.equal(sameFunction("y = x² - 2x - 3", "y = x² - 2x + 3", parse), false);
  assert.equal(sameFunction("y = x²", "아무거나", parse), null);
});
