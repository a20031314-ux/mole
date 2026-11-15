import { test } from "node:test";
import assert from "node:assert/strict";
import { drawGraph, parseExpr, parseGraph, parseNumber } from "./graph.ts";

test("식 읽기: 거듭제곱·곱셈 생략·괄호·음수", () => {
  const f = parseExpr("x² - 4x + 1")!;
  assert.equal(f(2), -3);
  assert.equal(f(-1), 6);
  assert.equal(parseExpr("-x^2 + 4x + 1")!(2), 5);
  assert.equal(parseExpr("2(x - 1)³")!(3), 16);
  assert.equal(parseExpr("−x ÷ 2 + 3")!(4), 1);
  assert.equal(parseExpr("√x")!(9), 3);
  assert.equal(parseExpr("x(x-1)")!(3), 6);
  assert.equal(parseNumber("1/2"), 0.5);
  assert.equal(parseNumber("-3"), -3);
});

test("식 읽기: 모르는 글자·짝 안 맞는 괄호는 거절(eval 없음)", () => {
  assert.equal(parseExpr("alert(1)"), null);
  assert.equal(parseExpr("(x+1"), null);
  assert.equal(parseExpr("x +"), null);
  assert.equal(parseExpr(""), null);
});

test("그래프 읽기: 범위·곡선·직선·점·점선·색칠", () => {
  const { spec, errors } = parseGraph(
    ["범위 x -1~5, y -4~4", "곡선 y = x² - 4x + 1", "직선 y = -x + 1 : ", "점 A(0, 1) B(3, -2)", "점 P(2, -3)", "점선 P → x축", "색칠 0~3"].join("\n"),
  );
  assert.deepEqual(errors, []);
  assert.ok(spec);
  assert.deepEqual(spec.x, [-1, 5]);
  assert.deepEqual(spec.y, [-4, 4]);
  const kinds = spec.items.map((i) => i.kind);
  assert.deepEqual(kinds, ["fn", "fn", "point", "point", "point", "segment", "shade"]);
  const line = spec.items[1];
  assert.ok(line.kind === "fn" && line.label === "");
  const curve = spec.items[0];
  assert.ok(curve.kind === "fn" && curve.label === "y = x² - 4x + 1");
  const dash = spec.items[5];
  assert.ok(dash.kind === "segment" && dash.dashed && dash.b[0] === 2 && dash.b[1] === 0);
});

test("그래프 읽기: 이름 바꾸기·구간·세로선·도형·글자", () => {
  const { spec, errors } = parseGraph(
    ["직선 y = 2x + 3 : y = 2x + k", "곡선 y = x² [0~3]", "직선 x = 2", "점 A(0,0) B(4,0) C(0,3)", "다각형 A B C", "색칠 다각형 A B C", "원 (0, 0) 2", "글자 (1, 1) S", "눈금 없음"].join("\n"),
  );
  assert.deepEqual(errors, []);
  const first = spec!.items[0];
  assert.ok(first.kind === "fn" && first.label === "y = 2x + k");
  const second = spec!.items[1];
  assert.ok(second.kind === "fn" && second.from === 0 && second.to === 3);
  assert.equal(spec!.items[2].kind, "vline");
  assert.equal(spec!.ticks, false);
});

test("그래프 읽기: 틀린 줄은 줄 번호와 함께", () => {
  const { errors } = parseGraph("곡선 y = x²\n그려줘 예쁘게\n점 A(1, )\n색칠 0~3");
  assert.deepEqual(
    errors.map((e) => e.line),
    [2, 3, 4],
  );
  assert.deepEqual(parseGraph("  \n "), { spec: null, errors: [] });
});

test("그리기: 같은 비율, 범위 밖은 끊고, 점 이름은 붙는다", () => {
  const { spec } = parseGraph("범위 x -1~5, y -4~4\n곡선 y = x² - 4x + 1\n점 P(2, -3)\n색칠 0~3 x축");
  const draw = drawGraph(spec!, 320);
  assert.equal(draw.width, 320);
  assert.equal(draw.height, Math.round(320 * 1.1)); // 세로가 길면 y만 줄임
  const round = drawGraph(parseGraph("범위 x -2~2, y -4~4\n원 (0, 0) 1").spec!, 320);
  assert.equal(round.height, Math.round(8 * ((320 - 44) / 4) + 44)); // 원이 있으면 같은 비율
  assert.equal(draw.lines.length, 1);
  assert.equal((draw.lines[0].d.match(/M/g) ?? []).length >= 1, true);
  assert.equal(draw.points.length, 1);
  assert.ok(draw.labels.some((l) => l.text === "P"));
  assert.equal(draw.shades.length, 1);
  assert.ok(draw.ticks.some((t) => t.text === "4"));
});
