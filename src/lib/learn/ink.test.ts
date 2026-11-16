import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInk, eraseAt, inkText, INK_LIMITS, parseInk, thin } from "./ink.ts";

test("필기 글: 형식이 맞는 획만, 너무 크면 거절", () => {
  const raw = JSON.stringify([{ t: 0, p: [10, 10, 20, 20] }, { t: 9, p: [1, 1] }, { t: 1, p: [5, 1001] }, { t: 2, p: [1, 2, 3] }, { t: 2, p: [0, 0, 1000, 1000], x: 1 }]);
  assert.deepEqual(parseInk(raw), [{ t: 0, p: [10, 10, 20, 20] }, { t: 2, p: [0, 0, 1000, 1000] }]);
  assert.equal(cleanInk(raw), '[{"t":0,"p":[10,10,20,20]},{"t":2,"p":[0,0,1000,1000]}]');
  assert.equal(cleanInk(""), "");
  assert.equal(cleanInk(undefined), "");
  assert.equal(cleanInk("[]"), "");
  assert.equal(cleanInk("x".repeat(INK_LIMITS.chars + 1)), null);
  assert.equal(cleanInk(3), null);
  assert.deepEqual(parseInk("깨진 글"), []);
  assert.equal(inkText([]), "");
});

test("획 줄이기·지우개", () => {
  assert.deepEqual(thin([0, 0, 1, 1, 2, 2, 10, 10, 11, 11]), [0, 0, 10, 10, 11, 11]);
  const strokes = [{ t: 0 as const, p: [100, 100, 200, 200] }, { t: 1 as const, p: [500, 500, 600, 600] }];
  assert.deepEqual(eraseAt(strokes, 105, 102), [strokes[1]]);
  assert.deepEqual(eraseAt(strokes, 900, 900), strokes);
});
