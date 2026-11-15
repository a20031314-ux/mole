import { test } from "node:test";
import assert from "node:assert/strict";
import { afterAnswer, canHint, cleanReveal, DEFAULT_REVEAL, EMPTY_ITEM, hintValue, maskParts, sheetProgress } from "./solve.ts";

test("공개 설정 정리: 모르는 값은 기본값", () => {
  assert.deepEqual(cleanReveal(null), DEFAULT_REVEAL);
  assert.deepEqual(cleanReveal({ hints: "teacher", steps: "off", mask: false, tries: 1 }), { hints: "teacher", steps: "off", mask: false, tries: 1 });
  assert.deepEqual(cleanReveal({ hints: "x", tries: 5 }), DEFAULT_REVEAL);
});

test("힌트 열기 조건: 바로 / 한 번 틀린 뒤 / 강사 허용", () => {
  const now = { ...DEFAULT_REVEAL, hints: "now" as const };
  assert.equal(canHint(now, EMPTY_ITEM, 3, false), true);
  assert.equal(canHint(now, { ...EMPTY_ITEM, hints: 3 }, 3, false), false);
  assert.equal(canHint(now, { ...EMPTY_ITEM, done: true }, 3, false), false);
  const tried = { ...DEFAULT_REVEAL, hints: "tried" as const };
  assert.equal(canHint(tried, EMPTY_ITEM, 3, false), false);
  assert.equal(canHint(tried, { ...EMPTY_ITEM, tries: 1 }, 3, false), true);
  const teacher = { ...DEFAULT_REVEAL, hints: "teacher" as const };
  assert.equal(canHint(teacher, EMPTY_ITEM, 3, false), false);
  assert.equal(canHint(teacher, EMPTY_ITEM, 3, true), true);
});

test("답 내기: 맞히거나 기회를 다 쓰면 끝, 기록 값은 힌트 + 다시 푼 것", () => {
  const rule = { ...DEFAULT_REVEAL, tries: 2 as const };
  const first = afterAnswer(rule, { ...EMPTY_ITEM, hints: 1 }, "3", false);
  assert.equal(first.done, false);
  const second = afterAnswer(rule, first, "4", true);
  assert.equal(second.done, true);
  assert.equal(second.correct, true);
  assert.deepEqual(second.given, ["3", "4"]);
  assert.equal(hintValue(second), 2);
  assert.equal(hintValue(afterAnswer(rule, EMPTY_ITEM, "4", true)), 0);
  const wrong = afterAnswer(rule, first, "5", false);
  assert.equal(wrong.done, true);
  assert.equal(wrong.correct, false);
  assert.equal(afterAnswer({ ...rule, tries: 1 }, EMPTY_ITEM, "1", false).done, true);
});

test("숫자 가리기: 숫자 덩어리만 나눈다", () => {
  assert.deepEqual(maskParts("2x + 3 = 7.5, 기울기 -2/3"), [
    { text: "2", num: true },
    { text: "x + ", num: false },
    { text: "3", num: true },
    { text: " = ", num: false },
    { text: "7.5", num: true },
    { text: ", 기울기 ", num: false },
    { text: "-2/3", num: true },
  ]);
  assert.deepEqual(maskParts("숫자 없음"), [{ text: "숫자 없음", num: false }]);
  assert.deepEqual(maskParts("8-3"), [
    { text: "8", num: true },
    { text: "-", num: false },
    { text: "3", num: true },
  ]);
});

test("시험지 진행 요약", () => {
  const states = { a: { ...EMPTY_ITEM, done: true, correct: true }, b: { ...EMPTY_ITEM, done: true }, c: { ...EMPTY_ITEM, tries: 1 } };
  assert.deepEqual(sheetProgress(["a", "b", "c", "d"], states), { done: 2, correct: 1, total: 4 });
});
