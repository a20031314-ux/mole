import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { findSection, parseHelp, parseInline } from "./markdown.ts";

test("굵게: 짝이 맞을 때만", () => {
  assert.deepEqual(parseInline("가 **나** 다"), [
    { text: "가 ", bold: false },
    { text: "나", bold: true },
    { text: " 다", bold: false },
  ]);
  assert.deepEqual(parseInline("가 **나"), [{ text: "가 **나", bold: false }]);
});

test("제목 · 칸 제목 · 문단 · 목록 · 메모", () => {
  const blocks = parseHelp(["# 아이디어", "", "<!-- 메모 -->", "첫 줄", "이어서", "", "## 할 일", "- 하나", "  이어짐", "- 둘", "", "### 작은 제목"].join("\n"));
  assert.deepEqual(blocks, [
    { kind: "title", text: "아이디어" },
    { kind: "para", parts: [{ text: "첫 줄 이어서", bold: false }] },
    { kind: "heading", level: 2, text: "할 일", id: "할-일" },
    { kind: "list", items: [[{ text: "하나 이어짐", bold: false }], [{ text: "둘", bold: false }]] },
    { kind: "heading", level: 3, text: "작은 제목", id: "작은-제목" },
  ]);
});

test("지금 칸 찾기: 같은 이름 또는 · 로 나눈 이름 중 하나", () => {
  const blocks = parseHelp("## 할 일\n\n## 후보 · 업데이트");
  assert.equal(findSection(blocks, "할 일"), "할-일");
  assert.equal(findSection(blocks, "업데이트"), "후보-·-업데이트");
  assert.equal(findSection(blocks, "없는 칸"), null);
  assert.equal(findSection(blocks, null), null);
});

test("도움말 파일 이름은 구조도의 화면·구역 id — 구조도와 이어진다", () => {
  const dir = new URL("../../../public/help/", import.meta.url);
  const structure = JSON.parse(readFileSync(new URL("../../../public/structure.json", import.meta.url), "utf8")) as {
    screens: { id: string; parts: { id: string }[] }[];
  };
  const ids = new Set(structure.screens.flatMap((s) => [s.id, ...s.parts.map((p) => p.id)]));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const id = file.slice(0, -3);
    assert.ok(ids.has(id), `public/help/${file}: 구조도에 없는 id(${id}) — public/structure.json의 화면·구역 id로 이름을 짓는다`);
    const blocks = parseHelp(readFileSync(new URL(file, dir), "utf8"));
    assert.equal(blocks[0]?.kind, "title", `public/help/${file}: 첫 줄은 "# 제목"`);
  }
});
