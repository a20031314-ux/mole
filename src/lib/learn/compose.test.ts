import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRatio, compose, levelFor, splitCount, PRESETS, type ComposeInput, type PoolProblem } from "./compose.ts";

const pool: PoolProblem[] = [];
for (const concept of ["eq", "slope", "yint", "line2"]) for (let i = 0; i < 12; i++) pool.push({ id: `${concept}${i}`, concept, level: ((i % 3) + 1) as 1 | 2 | 3 });

const base = (over: Partial<ComposeInput> = {}): ComposeInput => ({
  count: 10,
  ratio: PRESETS.fill,
  mastery: { eq: 88, slope: 38, yint: 81, line2: 50 },
  lastSeen: { eq: 1_000, yint: 9_000_000 },
  now: ["line2"],
  pool,
  recent: new Set(),
  seed: 7,
  at: 10 * 86_400_000,
  ...over,
});

test("몫 나누기: 최대 잔여법, 비중 0은 0", () => {
  assert.deepEqual(splitCount(10, { a: 50, b: 20, c: 20, d: 10 }), { a: 5, b: 2, c: 2, d: 1 });
  assert.deepEqual(splitCount(7, { a: 1, b: 1, c: 0 }), { a: 4, b: 3, c: 0 });
  assert.deepEqual(splitCount(5, { a: 0 }), { a: 0 });
});

test("난이도: 숙달도로", () => {
  assert.equal(levelFor(30), 1);
  assert.equal(levelFor(60), 2);
  assert.equal(levelFor(90), 3);
  assert.equal(levelFor(undefined), 2);
});

test("보충형 10문항: 취약 5·복습 2·진도 2·도전 1, 겹치지 않음, 같은 시드면 같은 시험지", () => {
  const r = compose(base());
  assert.equal(r.items.length, 10);
  assert.equal(r.short, 0);
  const count = (k: string) => r.items.filter((i) => i.kind === k).length;
  assert.deepEqual([count("weak"), count("review"), count("now"), count("chal")], [5, 2, 2, 1]);
  assert.equal(new Set(r.items.map((i) => i.problem)).size, 10);
  // 취약은 70 미만 개념(진도 개념도 70 미만이면 포함)에서, 가장 부족한 기울기가 제일 많다.
  const weak = r.items.filter((i) => i.kind === "weak");
  assert.ok(weak.every((i) => ["slope", "line2"].includes(i.concept)));
  assert.ok(weak.filter((i) => i.concept === "slope").length >= 3);
  // 기울기(38)는 기본 난이도부터.
  assert.ok(weak.filter((i) => i.concept === "slope").every((i) => i.level === 1));
  // 복습은 오래 안 본 eq부터.
  assert.equal(r.items.find((i) => i.kind === "review")?.concept, "eq");
  // 도전은 가장 강한 개념(eq 88)의 심화.
  const chal = r.items.find((i) => i.kind === "chal")!;
  assert.equal(chal.concept, "eq");
  assert.equal(chal.level, 3);
  assert.deepEqual(compose(base()).items, r.items);
  assert.notDeepEqual(compose(base({ seed: 8 })).items, r.items);
});

test("최근에 푼 문제는 되도록 빼고, 모자라면 다른 몫으로 넘긴다", () => {
  const recent = new Set(pool.filter((p) => p.concept === "slope" && p.level === 1).map((p) => p.id));
  const r = compose(base({ recent }));
  assert.ok(r.items.filter((i) => i.concept === "slope").every((i) => !recent.has(i.problem)));
  // 진도 개념이 없으면 그 몫은 다른 몫으로.
  const none = compose(base({ now: [] }));
  assert.equal(none.items.length, 10);
  assert.equal(none.items.filter((i) => i.kind === "now").length, 0);
});

test("기록이 없는 학생: 진도·남은 문제로 채운다", () => {
  const r = compose(base({ mastery: {}, lastSeen: {} }));
  assert.equal(r.items.length, 10);
  assert.ok(r.items.some((i) => i.concept === "line2"));
});

test("문제가 모자라면 short", () => {
  const r = compose(base({ pool: pool.slice(0, 3), count: 8 }));
  assert.equal(r.items.length, 3);
  assert.equal(r.short, 5);
});

test("비율 정리", () => {
  assert.deepEqual(cleanRatio({ weak: 150, review: -3, now: "40", chal: 0 }), { weak: 100, review: 0, now: 40, chal: 0 });
  assert.deepEqual(cleanRatio({}), PRESETS.fill);
});

test("도전: 강한 개념에 심화가 없으면 다음 강한 개념의 심화부터", () => {
  const onlyEasy = pool.filter((p) => !(p.concept === "eq" && p.level === 3));
  const r = compose(base({ pool: onlyEasy }));
  const chal = r.items.find((i) => i.kind === "chal")!;
  assert.equal(chal.level, 3);
  assert.equal(chal.concept, "yint");
  assert.match(chal.reason, /심화/);
});
