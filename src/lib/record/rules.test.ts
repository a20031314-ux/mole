import { test } from "node:test";
import assert from "node:assert/strict";
import { checkEvent, josa, classAverages, formatValue, parseRows, parseValue, pointsFor, recordSentence, scoreCard, sessionsOf, summarizeEvents, topChange, type Mark, type RecordEvent, type Standard } from "./rules.ts";

const jump: RecordEvent = { id: "jump", name: "제자리멀리뛰기", unit: "cm", better: "up", digits: 0 };
const run: RecordEvent = { id: "run", name: "10m 왕복", unit: "초", better: "down", digits: 2 };
const mark = (event: string, session: string, value: number, at: number): Mark => ({ event, session, value, at });

test("값 읽기: 쉼표·공백 허용, 비면 null, 글자는 NaN", () => {
  assert.equal(parseValue("2,45 "), 245);
  assert.equal(parseValue("9.87"), 9.87);
  assert.equal(parseValue(""), null);
  assert.ok(Number.isNaN(parseValue("빠름")!));
  assert.equal(formatValue(9.8, run), "9.80초");
  assert.equal(formatValue(null, run), "-");
});

test("종목 검사: 이름 필수, 방향·소수 자리 기본값", () => {
  assert.deepEqual(checkEvent({ name: "" }), { ok: false, error: "NO_NAME" });
  const ok = checkEvent({ name: " 좌전굴 ", unit: "cm", better: "sideways", digits: 5 });
  assert.ok(ok.ok && ok.value.name === "좌전굴" && ok.value.better === "up" && ok.value.digits === 0);
});

test("기준표: 줄 읽기는 좋은 쪽부터, 점수는 닿은 줄 중 가장 높은 것", () => {
  const up = parseRows("250 10\n230 8\n 270 12\n잘못된 줄", jump);
  assert.deepEqual(up.map((r) => r.value), [270, 250, 230]);
  assert.equal(pointsFor(up, jump, 255), 10);
  assert.equal(pointsFor(up, jump, 200), 0);
  const down = parseRows("10.0 6\n9.0 10\n9.5 8", run);
  assert.deepEqual(down.map((r) => r.value), [9, 9.5, 10]);
  assert.equal(pointsFor(down, run, 9.4), 8);
  assert.equal(pointsFor(down, run, null), 0);
});

test("학생 요약: 회차 순서, 첫·최근·최고, 좋아진 만큼(작을수록 좋은 종목은 줄면 +)", () => {
  const marks = [mark("jump", "1차", 220, 1), mark("run", "1차", 10.2, 2), mark("jump", "2차", 235, 10), mark("run", "2차", 9.9, 11), mark("jump", "3차", 230, 20)];
  assert.deepEqual(sessionsOf(marks), ["1차", "2차", "3차"]);
  const [j, r] = summarizeEvents([jump, run], marks);
  assert.deepEqual(j.series, [220, 235, 230]);
  assert.equal(j.best, 235);
  assert.equal(j.latest, 230);
  assert.equal(j.change, 10);
  assert.deepEqual(r.series, [10.2, 9.9, null]);
  assert.equal(r.best, 9.9);
  assert.equal(r.change, 0.3);
  // 비율로 비교: 멀리뛰기 10/220 > 왕복 0.3/10.2
  assert.deepEqual(topChange([jump, run], [j, r]), { event: "jump", change: 10 });
});

test("목표 점수: 합계·만점, 다음 줄까지 남은 값, 집중 종목은 잃은 점수가 큰 것부터", () => {
  const standard: Standard = { id: "s", name: "가상 대학", rows: { jump: parseRows("270 10\n250 8\n230 6", jump), run: parseRows("9.0 10\n9.5 8\n10.0 6", run) } };
  const marks = [mark("jump", "1차", 252, 1), mark("run", "1차", 9.9, 2)];
  const card = scoreCard(standard, [jump, run], summarizeEvents([jump, run], marks));
  assert.equal(card.total, 14);
  assert.equal(card.max, 20);
  const runScore = card.events.find((e) => e.event === "run")!;
  assert.deepEqual(runScore.next, { value: 9.5, points: 8, gap: 0.4 });
  assert.deepEqual(card.focus, ["run", "jump"]);
  const sentence = recordSentence("민준", [jump, run], summarizeEvents([jump, run], marks), card, "가상 대학");
  assert.match(sentence, /가상 대학 기준 14\/20점/);
  assert.match(sentence, /10m 왕복·제자리멀리뛰기에 집중/);
});

test("반 평균: 종목별 최근 값", () => {
  const a = summarizeEvents([jump], [mark("jump", "1", 200, 1), mark("jump", "2", 210, 2)]);
  const b = summarizeEvents([jump], [mark("jump", "1", 230, 1)]);
  assert.deepEqual(classAverages([jump, run], [a, b]), { jump: 220, run: null });
  assert.equal(josa("좌전굴", "이", "가"), "좌전굴이");
  assert.equal(josa("배근력", "이", "가"), "배근력이");
  assert.equal(josa("10m 왕복달리기", "이", "가"), "10m 왕복달리기가");
  assert.equal(recordSentence("서연", [jump], summarizeEvents([jump], []), null), "서연 학생은 아직 기록이 없어요.");
});
