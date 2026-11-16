import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answerKeyPrompt,
  clearItem,
  cleanProgress,
  emptyProgress,
  groupLabels,
  itemLabel,
  itemsOf,
  markItem,
  missedOf,
  parseAnswerLines,
  parseAnswerReply,
  parseAnswers,
  parseParts,
  placeAnswers,
  reasonCounts,
  setNote,
  reviewOf,
  startRound,
  summaryOf,
  targetsOf,
  toggleStar,
  type Book,
  type Progress,
} from "./book.ts";

const book: Book = {
  id: "b1",
  title: "쎈 수학(상)",
  classIds: [],
  parts: [
    { id: "p1", name: "이차방정식", from: 1, to: 4, concept: "" },
    { id: "p2", name: "이차함수", from: 5, to: 7, concept: "" },
  ],
  answers: { "p1:1": "③", "p1:2": "-2" },
  at: 0,
};

test("묶음 글 읽기", () => {
  const { parts, errors } = parseParts("이차방정식 1~48\n1단원, 1-24번\n\n이름만\n거꾸로 9~3");
  assert.deepEqual(parts, [
    { name: "이차방정식", from: 1, to: 48 },
    { name: "1단원", from: 1, to: 24 },
  ]);
  assert.deepEqual(errors, [4, 5]);
});

test("정답표 글 읽기: 한 줄에 하나, 한 줄에 여럿", () => {
  assert.deepEqual(parseAnswers("1 ③\n2 -2\n3) x = 1"), { 1: "③", 2: "-2", 3: "x = 1" });
  assert.deepEqual(parseAnswers("1) ③ 2) ④ 3) 12"), { 1: "③", 2: "④", 3: "12" });
});

test("1회독 전부 → 채점 → 다시 볼 → 2회독은 틀린 것과 ★만", () => {
  assert.equal(itemsOf(book).length, 7);
  let p = emptyProgress();
  assert.equal(targetsOf(book, p).length, 7);
  // 정답표 있는 번호: 답으로(보기 번호 ③ = 3)
  let r = markItem(book, p, "p1:1", { given: "3" }, 1);
  assert.ok(r.ok);
  p = r.progress;
  assert.equal(r.cell.r, "o");
  r = markItem(book, p, "p1:2", { given: "2" }, 2);
  assert.ok(r.ok && r.cell.r === "x");
  p = r.progress;
  // 정답표 없는 번호: 맞음·틀림
  assert.deepEqual(markItem(book, p, "p1:3", {}, 3), { ok: false, error: "BAD_RESULT" });
  assert.deepEqual(markItem(book, p, "p1:1", {}, 3), { ok: false, error: "NO_ANSWER" });
  assert.deepEqual(markItem(book, p, "p9:1", { result: "o" }, 3), { ok: false, error: "NOT_FOUND" });
  r = markItem(book, p, "p1:3", { result: "o" }, 3);
  assert.ok(r.ok);
  p = toggleStar(r.progress, "p2:6", true);
  assert.deepEqual(reviewOf(book, p), ["p1:2", "p2:6"]);
  assert.deepEqual(summaryOf(book, p), { round: 1, done: 3, total: 7, right: 2, review: 2 });

  p = startRound(book, p)!;
  assert.deepEqual(targetsOf(book, p), ["p1:2", "p2:6"]);
  r = markItem(book, p, "p1:2", { given: "-2" }, 4);
  assert.ok(r.ok);
  p = r.progress;
  // 2회독에 맞힌 것은 다시 볼에서 빠지고, ★는 학생이 끌 때까지 남는다
  assert.deepEqual(reviewOf(book, p), ["p2:6"]);
  assert.deepEqual(summaryOf(book, p), { round: 2, done: 1, total: 2, right: 1, review: 1 });
  p = clearItem(p, "p1:2");
  assert.equal(summaryOf(book, p).done, 0);
});

test("다시 볼 것이 없으면 다음 회독은 전부", () => {
  const p = startRound(book, emptyProgress())!;
  assert.equal(targetsOf(book, p).length, 7);
});

test("저장된 기록 다듬기", () => {
  assert.deepEqual(cleanProgress(null), emptyProgress());
  assert.deepEqual(cleanProgress({ rounds: [{}, {}], targets: [[]], star: ["p1:1", 3] }), { rounds: [{}, {}], targets: [[], []], star: ["p1:1"] });
});

test("정답 사진 응답 → 묶음에 넣기(이름 → 범위 → 새 묶음)", () => {
  assert.match(answerKeyPrompt(book.parts), /이차방정식 \(1~4번\)/);
  assert.equal(parseAnswerReply("음"), null);
  const sections = parseAnswerReply(
    'x {"sections":[{"name":"이차 방정식","answers":[{"n":1,"a":"③"},{"n":4,"a":"5"},{"n":9,"a":"1"}]},{"name":"","answers":[{"n":5,"a":"-1"},{"n":"6","a":"2"}]},{"name":"부록","answers":[{"n":20,"a":"①"},{"n":22,"a":" "}]}]}',
  )!;
  assert.equal(sections.length, 3);
  const placed = placeAnswers(book.parts, sections);
  assert.deepEqual(placed.answers, { "p1:1": "③", "p1:4": "5", "p2:5": "-1" });
  assert.deepEqual(placed.newParts, [{ name: "부록", from: 20, to: 20, answers: { 20: "①" } }]);
  assert.equal(placed.count, 4);
});

test("많이 틀린 번호·이름표", () => {
  const a = toggleStar(emptyProgress(), "p2:5", true);
  const b = toggleStar(emptyProgress(), "p2:5", true);
  const c = toggleStar(emptyProgress(), "p1:2", true);
  assert.deepEqual(missedOf(book, [a, b, c]), [
    { key: "p2:5", count: 2 },
    { key: "p1:2", count: 1 },
  ]);
  assert.equal(itemLabel(book, "p2:5"), "이차함수 5번");
});

test("번호 묶어 이름표", () => {
  assert.deepEqual(groupLabels(book, ["p2:6", "p1:1", "p1:3", "p9:1"]), ["이차방정식 1, 3번", "이차함수 6번"]);
});

test("PDF 글자 줄 → 정답(AI 없이)", () => {
  const lines = [
    "빠른 정답",
    "이차부등식",
    "01 ③ 02 ⑤ 03 ② 04 8 05 ①",
    "06 x = 1 07 -2",
    "p. 182",
    "연립이차부등식",
    "25 ① 26 ④",
    "1) 3 2) 5",
    "이 문제는 12번과 같은 방법으로 풀어요",
  ];
  assert.deepEqual(parseAnswerLines(lines), [
    { name: "이차부등식", answers: [{ n: 1, a: "③" }, { n: 2, a: "⑤" }, { n: 3, a: "②" }, { n: 4, a: "8" }, { n: 5, a: "①" }, { n: 6, a: "x = 1" }, { n: 7, a: "-2" }] },
    { name: "연립이차부등식", answers: [{ n: 25, a: "①" }, { n: 26, a: "④" }, { n: 1, a: "3" }, { n: 2, a: "5" }] },
  ]);
  // 거꾸로 가는 번호 줄은 버림
  assert.deepEqual(parseAnswerLines(["5 ① 3 ②"]), []);
  // 문제 본문 줄은 정답이 아님
  assert.deepEqual(parseAnswerLines(["1. 이차부등식", "01 다음 부등식을 푸시오. x² - 5x + 6 < 0"]), []);
});

test("번호 메모(오답노트): 메모·틀린 이유·필기, 다 비우면 지움, 이유별 수", () => {
  let p = emptyProgress();
  let r = setNote(book, p, "p1:2", { text: "부호 실수", reason: "calc", ink: "" }, 5);
  assert.ok(r.ok);
  p = r.progress;
  assert.deepEqual(p.notes, { "p1:2": { text: "부호 실수", reason: "calc", ink: "", at: 5 } });
  // 일부만 고치면 나머지는 그대로
  r = setNote(book, p, "p1:2", { ink: '[{"t":0,"p":[1,1,2,2]}]' }, 6);
  assert.ok(r.ok && r.progress.notes!["p1:2"].reason === "calc" && r.progress.notes!["p1:2"].text === "부호 실수");
  p = r.progress;
  r = setNote(book, p, "p2:6", { reason: "이상한값", text: "그래프" }, 7);
  assert.ok(r.ok && r.progress.notes!["p2:6"].reason === "");
  p = r.progress;
  assert.deepEqual(setNote(book, p, "p9:1", { text: "x" }, 8), { ok: false, error: "NOT_FOUND" });
  const q = toggleStar(setNote(book, emptyProgress(), "p1:1", { reason: "calc" }, 9).ok ? (setNote(book, emptyProgress(), "p1:1", { reason: "calc" }, 9) as { progress: Progress }).progress : emptyProgress(), "p1:1", true);
  assert.deepEqual(reasonCounts([p, q]), [{ reason: "calc", count: 2 }]);
  r = setNote(book, p, "p1:2", { text: "", reason: "", ink: "" }, 10);
  assert.ok(r.ok && !("p1:2" in r.progress.notes!));
  assert.deepEqual(cleanProgress({ rounds: [{}], notes: { "p1:1": { text: "a", reason: "", ink: "", at: 1 } } }).notes, { "p1:1": { text: "a", reason: "", ink: "", at: 1 } });
});
