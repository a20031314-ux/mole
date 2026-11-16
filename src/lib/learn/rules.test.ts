import { test } from "node:test";
import assert from "node:assert/strict";
import { checkProblem, importTemplate, isCode, makeCode, parseLevel, parseRoster, parseTable, planImport, sameAnswer, type Unit } from "./rules.ts";

test("표 읽기: 엑셀 붙여넣기(탭)와 CSV(따옴표 안 쉼표·줄바꿈·\"\")", () => {
  assert.deepEqual(parseTable("단원\t개념\n1단원\t기울기\n"), [
    ["단원", "개념"],
    ["1단원", "기울기"],
  ]);
  assert.deepEqual(parseTable('a,b\n"x, y","줄\n바꿈"\n"따옴표 ""안"""\n'), [["a", "b"], ["x, y", "줄\n바꿈"], ['따옴표 "안"']]);
  assert.deepEqual(parseTable("﻿a,b\r\n\r\n1,2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("난이도·답 비교", () => {
  assert.equal(parseLevel(""), 2);
  assert.equal(parseLevel("심화"), 3);
  assert.equal(parseLevel("하"), 1);
  assert.equal(parseLevel("아주 어려움"), null);
  assert.ok(sameAnswer(" −3 ", "-3"));
  assert.ok(sameAnswer("2.0", "2"));
  assert.ok(sameAnswer("Is", "is"));
  assert.ok(!sameAnswer("3", "-3"));
});

test("문제 검사: 정답 필수, 객관식이면 정답이 보기에", () => {
  assert.deepEqual(checkProblem({ text: "1+1?", answer: "" }), { ok: false, error: "NO_ANSWER" });
  assert.deepEqual(checkProblem({ text: "1+1?", answer: "2", choices: ["1", "3"] }), { ok: false, error: "ANSWER_NOT_IN_CHOICES" });
  assert.deepEqual(checkProblem({ text: "1+1?", answer: "2", choices: ["2"] }), { ok: false, error: "ONE_CHOICE" });
  const ok = checkProblem({ text: "1+1?", answer: "2", choices: ["1", "2", "2", ""], hints: ["더해요", "", "x"], level: "3" });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.deepEqual(ok.problem.choices, ["1", "2"]);
    assert.deepEqual(ok.problem.hints, ["더해요", "x"]);
    assert.equal(ok.problem.level, 3);
  }
});

test("가져오기 계획: 머리줄 이름으로 칸 찾기, 새 단원·개념, 줄 번호 붙은 오류", () => {
  const units: Unit[] = [{ id: "u1", name: "1단원 일차방정식", concepts: [{ id: "c1", name: "방정식 풀이" }] }];
  const text = [
    "정답\t문제\t단원\t개념\t보기\t해설",
    "3\t2x+1=7, x=?\t1단원 일차방정식\t방정식 풀이\t\t2x = 6 | x = 3",
    "2\t기울기?\t2단원 일차함수\t기울기\t1|2|3\t",
    "\t답 없음\t2단원 일차함수\t기울기\t\t",
    "5\t보기에 없음\t2단원 일차함수\t y절편 \t1|2\t",
  ].join("\n");
  const plan = planImport(text, units);
  assert.equal(plan.rows.length, 2);
  assert.deepEqual(plan.rows[0].problem.steps, ["2x = 6", "x = 3"]);
  assert.deepEqual(plan.rows[1].problem.choices, ["1", "2", "3"]);
  assert.deepEqual(plan.newUnits, ["2단원 일차함수"]);
  assert.deepEqual(plan.newConcepts, ["2단원 일차함수 > 기울기"]);
  assert.deepEqual(plan.errors, [
    { line: 4, error: "NO_ANSWER" },
    { line: 5, error: "ANSWER_NOT_IN_CHOICES" },
  ]);
});

test("가져오기 계획: 꼭 있어야 할 칸이 없으면 머리줄 오류", () => {
  const plan = planImport("문제,정답\n1+1,2", []);
  assert.equal(plan.rows.length, 0);
  assert.deepEqual(
    plan.errors.map((e) => e.error),
    ["NO_COLUMN:unit", "NO_COLUMN:concept"],
  );
});

test("양식 파일은 그대로 가져와진다", () => {
  const plan = planImport(importTemplate(), []);
  assert.equal(plan.errors.length, 0);
  assert.equal(plan.rows.length, 1);
  assert.equal(plan.rows[0].problem.hints.length, 3);
  assert.equal(plan.rows[0].problem.steps.length, 3);
});

test("입장 코드·명단", () => {
  const code = makeCode((n) => new Uint8Array(n).map((_, i) => i * 37));
  assert.ok(isCode(code));
  assert.ok(!isCode("ABC0O1"));
  assert.deepEqual(parseRoster("이름,반\n학생1, 중2-A\n학생2\n\n"), [
    { name: "학생1", className: "중2-A" },
    { name: "학생2", className: "" },
  ]);
});

test("그래프 칸: 가져오기에서 읽고, 못 읽는 줄은 BAD_GRAPH", () => {
  const ok = planImport("단원,개념,문제,정답,그래프\n2단원,꼭짓점,꼭짓점의 y좌표는?,-3,\"곡선 y = x² - 4x + 1\n점 P(2, -3)\"", []);
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.rows[0].problem.graph, "곡선 y = x² - 4x + 1\n점 P(2, -3)");
  const bad = planImport("단원,개념,문제,정답,그래프\n2단원,꼭짓점,꼭짓점의 y좌표는?,-3,예쁘게 그려줘", []);
  assert.deepEqual(bad.errors, [{ line: 2, error: "BAD_GRAPH" }]);
  assert.equal(checkProblem({ text: "q", answer: "1" }).ok, true);
});

test("식 답은 같은 함수면 정답(그래프로 그려 낸 답)", () => {
  assert.equal(sameAnswer("y = x² - 2x - 3", "y = (x - 1)² - 4"), true);
  assert.equal(sameAnswer("y=x^2-2x-3", "y = x² - 2x - 3"), true);
  assert.equal(sameAnswer("y = x² - 2x", "y = (x - 1)² - 4"), false);
});
