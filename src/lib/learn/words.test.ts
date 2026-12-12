import { test } from "node:test";
import assert from "node:assert/strict";
import {
  blankOut,
  fillWord,
  lookupWord,
  makeDict,
  parseWordLine,
  parseWordList,
  pickTest,
  typesFor,
  unitHeading,
  wordProblem,
  wrongWords,
} from "./words.ts";
import { EN_FORMS, EN_WORDS } from "./data/enWords.ts";

test("단원 제목 줄", () => {
  assert.equal(unitHeading("# Day 1"), "Day 1");
  assert.equal(unitHeading("[Unit 3]"), "Unit 3");
  assert.equal(unitHeading("Day 12"), "Day 12");
  assert.equal(unitHeading("Unit 3 Food"), "Unit 3 Food");
  assert.equal(unitHeading("1일차"), "1일차");
  assert.equal(unitHeading("제3강"), "제3강");
  assert.equal(unitHeading("2과 Family"), "2과 Family");
  assert.equal(unitHeading("abandon 포기하다"), null);
  assert.equal(unitHeading("1. abandon 포기하다"), null);
  assert.equal(unitHeading("1 과일"), null);
  assert.equal(unitHeading("unit 단위"), null);
});

test("단어 줄", () => {
  assert.deepEqual(parseWordLine("abandon 포기하다"), { w: "abandon", m: "포기하다" });
  assert.deepEqual(parseWordLine("abandon\t포기하다\t버리다"), { w: "abandon", m: "포기하다, 버리다" });
  assert.deepEqual(parseWordLine("3\tabandon\t포기하다"), { w: "abandon", m: "포기하다" });
  assert.deepEqual(parseWordLine("1. abandon - 포기하다, 버리다"), { w: "abandon", m: "포기하다, 버리다" });
  assert.deepEqual(parseWordLine("12 give up 포기하다"), { w: "give up", m: "포기하다" });
  assert.deepEqual(parseWordLine("abandon (v) 포기하다"), { w: "abandon", m: "포기하다" });
  assert.deepEqual(parseWordLine("a lot of"), { w: "a lot of", m: "" });
  assert.deepEqual(parseWordLine("don’t 하지 마라"), { w: "don't", m: "하지 마라" });
  assert.deepEqual(parseWordLine("abandon = to give up"), { w: "abandon", m: "to give up" });
  assert.equal(parseWordLine("포기하다"), null);
  assert.equal(parseWordLine("123"), null);
});

test("단어장 붙여넣기: 단원 나누기·같은 단어 하나만·못 읽은 줄", () => {
  const parsed = parseWordList("apple 사과\n# Day 1\nabandon 포기하다\nAbandon\n???\nability 능력\n\nDay 2\nable\n# Day 1\nabsent 결석한");
  assert.deepEqual(
    parsed.units.map((u) => [u.name, u.words.map((w) => w.w)]),
    [
      ["1", ["apple"]],
      ["Day 1", ["abandon", "ability", "absent"]],
      ["Day 2", ["able"]],
    ],
  );
  assert.deepEqual(parsed.errors, [{ line: 5, text: "???" }]);
});

test("단어 데이터: 뜻·예문·기본형 찾기", () => {
  const dict = makeDict(EN_WORDS, EN_FORMS);
  assert.ok(dict.rows.size > 6000);
  assert.equal(lookupWord(dict, "abandon")?.m, "포기하다");
  assert.equal(lookupWord(dict, "Abandoned")?.w, "abandon");
  assert.equal(lookupWord(dict, "went")?.w, "go");
  assert.equal(lookupWord(dict, "abilities")?.w, "ability");
  assert.equal(lookupWord(dict, "zzzqx"), null);
  const filled = fillWord(dict, { w: "abandon", m: "" });
  assert.equal(filled.m, "포기하다");
  assert.ok(filled.ex && filled.ex.text.includes(filled.ex.blank));
  assert.deepEqual(typesFor(filled), ["ek", "ke", "fill"]);
  assert.equal(fillWord(dict, { w: "abandon", m: "버리다" }).m, "버리다");
  // 활용형은 기본형 뜻·예문을 붙이지 않음(강사가 뜻을 적으면 영↔한만)
  assert.deepEqual(fillWord(dict, { w: "went", m: "" }), { w: "went", m: "" });
  assert.deepEqual(fillWord(dict, { w: "went", m: "갔다" }), { w: "went", m: "갔다" });
  // 구(여러 낱말)는 찾지 않음, 뜻이 없으면 영↔한 문제 없음
  assert.deepEqual(fillWord(dict, { w: "give up", m: "" }), { w: "give up", m: "" });
  assert.deepEqual(typesFor({ w: "give up", m: "" }), []);
});

test("문제 만들기: 영→한 보기·한→영 힌트·예문 빈칸", () => {
  const entry = { w: "abandon", m: "포기하다", ex: { text: "Never abandon your dreams.", ko: "꿈을 포기하지 마.", blank: "abandon" } };
  const ek = wordProblem("ek", entry, ["능력", "포기하다", "결석한", "할 수 있는", "능력"], "워드마스터", 7)!;
  assert.equal(ek.answer, "포기하다");
  assert.equal(ek.choices.length, 4);
  assert.ok(ek.choices.includes("포기하다"));
  assert.equal(new Set(ek.choices).size, 4);
  assert.equal(ek.ref, "en:w:abandon");
  assert.deepEqual(wordProblem("ek", entry, ["능력", "포기하다", "결석한", "할 수 있는", "능력"], "", 7)!.choices, ek.choices, "같은 시드면 같은 보기");
  assert.equal(wordProblem("ek", entry, ["포기하다"], "", 1), null, "보기로 쓸 다른 뜻이 없으면 못 만듦");

  const ke = wordProblem("ke", entry, [], "", 1)!;
  assert.equal(ke.answer, "abandon");
  assert.deepEqual(ke.hints, ["첫 글자: a", "글자 수: 7"]);
  assert.ok(ke.text.includes("포기하다"));

  const fill = wordProblem("fill", { ...entry, ex: { text: "He abandoned the plan.", ko: "", blank: "abandoned" } }, [], "", 1)!;
  assert.equal(fill.answer, "abandoned");
  assert.ok(fill.text.includes("He ___"));
  assert.ok(!fill.text.includes("abandoned"));
  assert.deepEqual(fill.steps, ["He abandoned the plan.", "기본형: abandon"]);
  assert.equal(wordProblem("fill", { w: "x", m: "엑스" }, [], "", 1), null);
  assert.equal(blankOut({ text: "I can do it.", ko: "", blank: "I" }), "_____ can do it.");
});

test("출제 고르기: 한 단어 한 문제·유형 돌리기·개수 제한", () => {
  const words = [
    { key: "a", unit: "u", types: ["ek", "ke", "fill"] as const },
    { key: "b", unit: "u", types: ["ek", "ke"] as const },
    { key: "c", unit: "u", types: ["ek", "ke", "fill"] as const },
    { key: "d", unit: "u", types: [] as const },
  ].map((w) => ({ ...w, types: [...w.types] }));
  const all = pickTest(words, ["ek", "ke"], 40, 3);
  assert.deepEqual(all.map((p) => p.key).sort(), ["a", "b", "c"]);
  assert.equal(new Set(all.map((p) => p.type)).size, 2, "유형을 돌아가며");
  assert.equal(pickTest(words, ["ek", "ke"], 2, 3).length, 2);
  assert.deepEqual(pickTest(words, ["ek", "ke"], 2, 3), pickTest(words, ["ek", "ke"], 2, 3));
  const onlyFill = pickTest(words, ["fill"], 40, 1);
  assert.deepEqual(onlyFill.map((p) => p.key).sort(), ["a", "c"]);
  assert.deepEqual(pickTest(words, [], 40, 1), []);
});

test("틀린 단어: 가장 최근 풀이가 틀림", () => {
  const map = new Map([
    ["p1", "abandon"],
    ["p2", "abandon"],
    ["p3", "ability"],
    ["p4", "able"],
  ]);
  const wrong = wrongWords(
    [
      { problem: "p1", correct: false, at: 1 },
      { problem: "p2", correct: true, at: 2 },
      { problem: "p3", correct: true, at: 1 },
      { problem: "p3", correct: false, at: 3 },
      { problem: "p4", correct: false, at: 4 },
      { problem: "other", correct: false, at: 5 },
    ],
    map,
  );
  assert.deepEqual([...wrong].sort(), ["ability", "able"]);
});
