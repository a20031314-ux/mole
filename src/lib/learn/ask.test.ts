import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAskText, groupAsks, openByConcept, type Ask } from "./ask.ts";

const ask = (id: string, problem: string, status: Ask["status"], at: number, concept = "c1"): Ask => ({ id, student: "s" + id, problem, concept, step: null, text: "왜?", status, reply: "", at, doneAt: null });

test("질문 글 정리: 제어 문자·빈 줄 줄이고 길이 자르기", () => {
  assert.equal(cleanAskText("  여기\u0007서\r\n\n\n\n왜요?  ", 300), "여기서\n\n왜요?");
  assert.equal(cleanAskText(3, 300), "");
  assert.equal(cleanAskText("가".repeat(10), 4), "가가가가");
});

test("문제별 묶음: 처리 안 한 질문이 많은 문제부터", () => {
  const groups = groupAsks([ask("1", "p1", "class", 1), ask("2", "p2", "open", 2), ask("3", "p2", "open", 3), ask("4", "p1", "open", 4)]);
  assert.deepEqual(groups.map((g) => [g.problem, g.open, g.asks.length]), [["p2", 2, 2], ["p1", 1, 2]]);
  assert.deepEqual(openByConcept([ask("1", "p1", "open", 1), ask("2", "p2", "open", 2, "c2"), ask("3", "p3", "answered", 3, "c2")]), { c1: 1, c2: 1 });
});
