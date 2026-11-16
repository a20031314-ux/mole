import { test } from "node:test";
import assert from "node:assert/strict";
import { guessIndustry, industryOf, INDUSTRIES, orderBy } from "./industry.ts";
import { TEMPLATES } from "./templates.ts";

test("템플릿마다 업종이 있다(템플릿 id = 업종 id)", () => {
  for (const template of TEMPLATES) assert.ok(template.id in INDUSTRIES, template.id);
});

test("예전 가게는 켜진 모듈로 업종을 짐작", () => {
  assert.equal(guessIndustry({ club: true, learn: true }), "academy");
  assert.equal(guessIndustry({ club: true, record: true, comp: true }), "sports");
  assert.equal(guessIndustry({ club: true, book: true }), "gym");
  assert.equal(guessIndustry({ club: true, meet: true }), "club");
  assert.equal(guessIndustry({ meet: true, dating: true }), "dating");
  assert.equal(industryOf("sports", { club: true }).id, "sports", "저장된 업종이 먼저");
  assert.equal(industryOf("없는업종", { book: true }).id, "gym");
});

test("탭 순서: 표에 있는 것 먼저, 나머지는 원래 순서", () => {
  assert.deepEqual(
    orderBy(["club", "book", "meet", "me"], (x) => x, ["book", "club", "me"]),
    ["book", "club", "me", "meet"],
  );
  assert.equal(INDUSTRIES.academy.board, false);
  assert.equal(INDUSTRIES.academy.words.members, "학생·학부모");
});
