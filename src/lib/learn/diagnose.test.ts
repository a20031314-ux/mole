import { test } from "node:test";
import assert from "node:assert/strict";
import { attemptValue, classReport, cleanSession, masteryOf, sessionsOf, studentReport, type Attempt } from "./diagnose.ts";

const at = (concept: string, correct: boolean, session: string, t: number, hint = 0): Attempt => ({ problem: `${concept}${t}`, concept, correct, hint, ms: 0, session, at: t });

test("숙달도: 최근일수록 무겁고, 힌트를 볼수록 덜 오른다", () => {
  assert.equal(masteryOf([]), null);
  assert.equal(masteryOf([{ correct: true, hint: 0 }]), 100);
  assert.equal(masteryOf([{ correct: false, hint: 0 }]), 0);
  // 틀렸다가 맞히면 50보다 높다(최근이 무거움).
  const up = masteryOf([
    { correct: false, hint: 0 },
    { correct: true, hint: 0 },
  ])!;
  assert.ok(up > 50);
  assert.ok(attemptValue({ correct: true, hint: 2 }) < attemptValue({ correct: true, hint: 0 }));
  assert.equal(attemptValue({ correct: true, hint: 5 }), 0.3);
  assert.equal(attemptValue({ correct: false, hint: 0 }), 0);
});

test("회차 순서는 첫 풀이 시각", () => {
  assert.deepEqual(sessionsOf([at("a", true, "2회", 20), at("a", true, "1회", 10), at("a", true, "2회", 5)]), ["2회", "1회"]);
});

test("학생 리포트: 회차별 칸·추이·약점·문장", () => {
  const concepts = [
    { id: "s", name: "기울기", unit: "2단원" },
    { id: "y", name: "y절편", unit: "2단원" },
    { id: "n", name: "안 배움", unit: "3단원" },
  ];
  const attempts = [at("s", false, "1회", 1), at("s", false, "1회", 2), at("y", true, "1회", 3), at("s", true, "2회", 10), at("s", false, "2회", 11), at("y", true, "2회", 12)];
  const r = studentReport("김민준", concepts, attempts, { s: 70, y: 80 });
  assert.deepEqual(r.sessions, ["1회", "2회"]);
  assert.equal(r.grid.s[0], 0);
  assert.equal(r.grid.y[0], 100);
  assert.deepEqual(r.grid.n, [null, null]);
  assert.equal(r.weak.length, 1);
  assert.equal(r.weak[0].concept, "s");
  assert.equal(r.weak[0].classAvg, 70);
  assert.equal(r.attempts, 6);
  assert.equal(r.correctRate, 50);
  assert.match(r.sentence, /^김민준 학생은 2단원 '기울기' 숙달도가 \d+으로 반 평균\(70\)보다 \d+점 낮아요/);
  assert.match(r.sentence, /올랐어요/);
});

test("학생 리포트: 기록이 없으면 그렇게 말한다", () => {
  const r = studentReport("이서연", [], [], {});
  assert.equal(r.sentence, "이서연 학생은 아직 푼 기록이 없어요.");
  assert.equal(r.correctRate, null);
});

test("반 리포트: 개념 평균은 푼 학생만", () => {
  const r = classReport([
    { student: "a", attempts: [at("s", true, "1", 1)] },
    { student: "b", attempts: [at("s", false, "1", 1), at("y", true, "1", 2)] },
    { student: "c", attempts: [] },
  ]);
  assert.deepEqual(r.avg, { s: 50, y: 100 });
  assert.equal(r.rows[2].attempts, 0);
});

test("회차 이름: 비면 한국 날짜", () => {
  assert.equal(cleanSession("  11/15 단원평가 "), "11/15 단원평가");
  assert.equal(cleanSession("", Date.UTC(2026, 10, 14, 16, 0)), "11/15");
});

test("학생 요약: 평균·가장 낮은 개념·마지막 회차·변화", async () => {
  const { summarize } = await import("./diagnose.ts");
  assert.deepEqual(summarize([]), { avg: null, weakest: null, lastSession: null, delta: null, attempts: 0 });
  const s = summarize([at("a", false, "1회", 1), at("b", true, "1회", 2), at("a", true, "2회", 3)]);
  assert.equal(s.lastSession, "2회");
  assert.equal(s.weakest?.concept, "a");
  assert.equal(s.attempts, 3);
  assert.ok((s.delta ?? 0) > 0);
});
