import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStructure, parseActions, parseModules, parseTabs } from "../../../scripts/structure.ts";

test("모듈 목록·탭·동작 줄을 읽는다", () => {
  const mods = parseModules(`export const MODULES = [\n  {\n    id: "a",\n    label: "가",\n    summary: "요약",\n    requires: ["pay"],\n  },\n];`);
  assert.deepEqual(mods, [{ id: "a", label: "가", summary: "요약", requires: ["pay"] }]);
  assert.deepEqual(parseTabs(`  { id: "x", label: "엑스", icon: () => <I />, feature: "a" },\n  { id: "me", label: "내 정보", icon: () => <P /> },`), [
    { id: "x", label: "엑스", feature: "a" },
    { id: "me", label: "내 정보", feature: null },
  ]);
  const actions = parseActions(`/**\n * 설명\n *   home                → { a }   첫 화면\n *   join / leave        → { role }\n * 가게 관리자: \n *   hide { id }\n */`, "m");
  assert.deepEqual(actions.map((a) => [a.id, a.admin]), [["m.home", false], ["m.join", false], ["m.leave", false], ["m.hide", true]]);
});

test("지금 엔진 코드에서 아이디어 모듈 구조가 나온다", () => {
  const ideas = buildStructure().features.find((f) => f.id === "ideas");
  assert.ok(ideas);
  assert.ok(ideas.actions.some((a) => a.name === "card.start"));
  assert.ok(ideas.links.some((l) => l.to === "notify"));
  assert.ok(ideas.files.some((f) => f.path === "src/components/Ideas.tsx"));
  assert.deepEqual(ideas.tabs, [{ id: "ideas", label: "아이디어" }]);
});
