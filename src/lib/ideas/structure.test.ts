import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStructure, localImports, parseActions, parseClient, parseModules, parseRenders, parseTabs, partLabel, isOverlay } from "../../../scripts/structure.ts";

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

test("화면: 탭 → 컴포넌트 → 가져오는 화면 파일, 메서드 → action", () => {
  assert.deepEqual(parseRenders(`{tab === "club" && <Club a={1} />}\n{tab === "me" && profile && <MyPage />}`), { club: "Club", me: "MyPage" });
  assert.deepEqual(localImports(`import { A, type B } from "./ideas/Room";\nimport { Button } from "./ui";\nimport { x } from "@/lib/x";`, "src/components/Ideas.tsx"), [
    { names: ["A", "B"], path: "src/components/ideas/Room.tsx" },
  ]);
  const api = parseClient(
    `const call = <T,>(action: string) => postAction<T>("/api/ideas", { action });\nexport const ideasApi = {\n  post: (x: string) => call<{ a: 1 }>("post", { x }),\n};\nexport const clubApi = {\n  home: () => postAction<H>("/api/club", { action: "home" }),\n  decide: (action: "approve" | "kick", t: string) => postAction<{ ok: true }>("/api/club", { action, t }),\n};`,
    "ideas",
  );
  assert.deepEqual(api, { "ideasApi.post": ["ideas.post"], "clubApi.home": ["club.home"], "clubApi.decide": ["club.approve", "club.kick"] });
  assert.equal(partLabel(`"use client";\n/**\n * 프로젝트 방(카드 멤버): 대화\n */`, "Room"), "프로젝트 방");
  assert.equal(partLabel(`/** 동호회 홈 탭: 가입 */`, "Club"), "동호회 홈");
  assert.equal(partLabel(`/**\n * 사용자 화면 = 멤버가 아닌 사람이 보는 곳\n */`, "PublicProject"), "사용자 화면");
  assert.equal(isOverlay(`<div className="fixed inset-0 z-40 flex">`), true);
  assert.equal(isOverlay("<div className={`fixed inset-y-0 right-0 ${a}`}>"), true);
  assert.equal(isOverlay(`<div className="fixed bottom-0 inset-x-0">`), false);
});

test("지금 엔진 코드에서 화면 구조가 나온다(아이디어 탭 안에 프로젝트 방)", () => {
  const ideas = buildStructure().screens.find((s) => s.id === "ideas");
  assert.ok(ideas);
  assert.equal(ideas.feature, "ideas");
  assert.equal(ideas.open, "?tab=ideas");
  assert.ok(ideas.parts.some((p) => p.label === "프로젝트 방" && p.actions.includes("ideas.room.say")));
  assert.ok(ideas.parts[0].actions.includes("ideas.card.start"));
  // 트리: 맨 위는 탭 화면 하나, 방은 그 밑 하위 화면, 회의는 방 밑
  const byId = new Map(ideas.parts.map((p) => [p.id, p]));
  assert.equal(ideas.parts.filter((p) => p.parent === null).length, 1);
  assert.equal(byId.get("ideas.room")?.parent, "ideas.ideas");
  assert.equal(byId.get("ideas.room")?.kind, "screen");
  assert.equal(byId.get("ideas.meeting")?.parent, "ideas.room");
  for (const p of ideas.parts) if (p.parent) assert.ok(ideas.parts.findIndex((q) => q.id === p.parent) < ideas.parts.indexOf(p), "부모가 앞에");
});
