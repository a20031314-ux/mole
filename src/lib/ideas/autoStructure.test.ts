import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyStructurePatch,
  bundleFiles,
  changedPaths,
  diffSummary,
  entryFiles,
  extractJson,
  homepageDemo,
  importedPaths,
  patchPrompt,
  pickFiles,
  productionDeployments,
  readablePath,
  structureDiff,
  structurePrompt,
} from "./autoStructure.ts";
import { cleanScreens, cleanStructure } from "./room.ts";

test("홈페이지 → 데모 주소: https만, 주소만 적혀 있어도, GitHub 주소는 아님", () => {
  assert.equal(homepageDemo("https://languagebank.net"), "https://languagebank.net/");
  assert.equal(homepageDemo("languagebank.net"), "https://languagebank.net/");
  assert.equal(homepageDemo("http://app.example.com/x"), "https://app.example.com/x");
  assert.equal(homepageDemo("https://github.com/a/b"), "");
  assert.equal(homepageDemo(""), "");
  assert.equal(homepageDemo(null), "");
  assert.equal(homepageDemo("localhost"), "");
});

test("Production 배포만 최근 것부터", () => {
  const rows = productionDeployments([
    { id: 1, environment: "Preview", created_at: "2026-12-03" },
    { id: 2, environment: "Production", created_at: "2026-12-01" },
    { id: 3, environment: "web", production_environment: true, created_at: "2026-12-02" },
  ]);
  assert.deepEqual(
    rows.map((r) => r.id),
    [3, 2],
  );
});

test("읽을 파일: 설명·화면·API 먼저, 시험·빌드·네이티브·그림 빼고", () => {
  const picked = pickFiles(
    [
      "README.md",
      "package.json",
      "src/app/page.tsx",
      "src/app/api/chat/route.ts",
      "src/components/Home.tsx",
      "src/lib/util.ts",
      "src/lib/util.test.ts",
      "node_modules/x/index.js",
      "android/app/src/Main.java",
      "public/logo.png",
      ".next/server/app.js",
      "src/types.d.ts",
    ].map((path) => ({ path })),
  );
  assert.deepEqual(picked.slice(0, 3), ["README.md", "package.json", "src/app/page.tsx"]);
  assert.ok(picked.includes("src/app/api/chat/route.ts"));
  for (const bad of ["src/lib/util.test.ts", "node_modules/x/index.js", "android/app/src/Main.java", "public/logo.png", ".next/server/app.js", "src/types.d.ts"]) assert.ok(!picked.includes(bad), bad);
  assert.equal(pickFiles([{ path: "a.ts", size: 500_000 }]).length, 0);
});

test("파일 묶기: 파일마다·전체 길이 제한", () => {
  const text = bundleFiles(
    [
      { path: "a.ts", text: "x".repeat(100) },
      { path: "b.ts", text: "y".repeat(100) },
    ],
    50,
    120,
  );
  assert.ok(text.includes("=== a.ts ==="));
  assert.ok(text.includes("(이하 생략)"));
  assert.ok(!text.includes("=== b.ts ==="));
});

test("AI 답에서 JSON 꺼내기", () => {
  assert.deepEqual(extractJson('여기요\n```json\n{"features":[]}\n```'), { features: [] });
  assert.deepEqual(extractJson('앞말 {"a":{"b":1}} 뒷말'), { a: { b: 1 } });
  assert.equal(extractJson("JSON 없음"), null);
  assert.equal(extractJson("{깨짐"), null);
});

test("지시에 저장소·배포 주소·파일이 들어감", () => {
  const prompt = structurePrompt({ repo: "a/b", demoUrl: "https://x.app/", tree: ["src/app/page.tsx"], files: "=== src/app/page.tsx ===" });
  assert.ok(prompt.includes("a/b"));
  assert.ok(prompt.includes("https://x.app/"));
  assert.ok(prompt.includes('"open"'));
  assert.ok(prompt.includes("=== src/app/page.tsx ==="));
});

test("입구 화면과 그 파일이 가져오는 화면(@/ · 상대 경로, 확장자·index 채움)", () => {
  const all = new Set(["src/app/page.tsx", "src/components/AppHome.tsx", "src/components/tabs/index.tsx", "src/lib/util.ts", "README.md"]);
  assert.deepEqual(entryFiles([...all]), ["src/app/page.tsx"]);
  const text = 'import { AppHome } from "@/components/AppHome";\nimport x from "react";\nexport { T } from "../components/tabs";\nconst u = import("../lib/util");';
  assert.deepEqual(importedPaths("src/app/page.tsx", text, all), ["src/components/AppHome.tsx", "src/components/tabs/index.tsx", "src/lib/util.ts"]);
  // 먼저 읽힐 파일은 설명 다음, 다른 화면보다 앞
  const picked = pickFiles(
    [...all].map((path) => ({ path })),
    10,
    ["src/app/page.tsx", "src/components/AppHome.tsx"],
  );
  assert.deepEqual(picked.slice(0, 3), ["README.md", "src/app/page.tsx", "src/components/AppHome.tsx"]);
});

const base = () => {
  const json = {
    features: [
      { id: "chat", label: "대화", actions: [{ id: "chat.send", name: "send", label: "보내기" }] },
      { id: "shop", label: "가게" },
    ],
    screens: [
      { id: "home", label: "홈", feature: "chat", image: "structure/screens/home.png", open: "?tab=home", parts: [] },
      { id: "shop", label: "가게", feature: "shop", open: "", parts: [] },
    ],
  };
  return { features: cleanStructure(json)!, screens: cleanScreens(json) };
};

test("바뀐 부분만 덮어쓰기: 같은 id는 그 자리, 새 것은 뒤, 지울 것은 뺌, 캡처는 둠", () => {
  const current = base();
  const next = applyStructurePatch(current, {
    features: [
      {
        id: "chat",
        label: "대화",
        actions: [
          { id: "chat.send", name: "send", label: "보내기" },
          { id: "chat.photo", name: "photo", label: "사진" },
        ],
      },
      { id: "quiz", label: "퀴즈" },
    ],
    screens: [
      { id: "home", label: "홈", feature: "chat", image: "", open: "?tab=home", parts: [] },
      { id: "quiz", label: "퀴즈", feature: "quiz", open: "?tab=quiz", parts: [] },
    ],
    removeFeatures: ["shop"],
    removeScreens: ["shop"],
  })!;
  assert.deepEqual(
    next.features.map((f) => f.id),
    ["chat", "quiz"],
  );
  assert.equal(next.features[0].actions.length, 2);
  assert.deepEqual(
    next.screens.map((s) => s.id),
    ["home", "quiz"],
  );
  assert.equal(next.screens[0].image, "structure/screens/home.png");
  const diff = structureDiff(current, next);
  assert.deepEqual(diff.features, { added: ["퀴즈"], changed: ["대화"], removed: ["가게"] });
  assert.deepEqual(diff.screens, { added: ["퀴즈"], changed: [], removed: ["가게"] });
  assert.equal(diffSummary(diff), "화면 +1 · 화면 −1 · 기능 +1 · 기능 바뀜 1 · 기능 −1");
  // 빈 답 = 그대로, 차이 없음
  const same = applyStructurePatch(current, { features: [], screens: [], removeFeatures: [], removeScreens: [] })!;
  assert.equal(diffSummary(structureDiff(current, same)), "");
  assert.equal(applyStructurePatch(current, null), null);
});

test("비교 파일 → 바뀐·지운 경로, 읽을 만한 파일만, 패치 글에 지금 구조도와 바뀐 파일", () => {
  const { changed, removed } = changedPaths([
    { filename: "src/a.tsx", status: "modified" },
    { filename: "src/b.tsx", status: "removed" },
    { filename: "src/c.tsx", status: "renamed", previous_filename: "src/old.tsx" },
  ]);
  assert.deepEqual(changed, ["src/a.tsx", "src/c.tsx"]);
  assert.deepEqual(removed, ["src/b.tsx", "src/old.tsx"]);
  assert.equal(readablePath("src/app/page.tsx"), true);
  assert.equal(readablePath("src/a.test.ts"), false);
  assert.equal(readablePath("public/logo.png"), false);
  const prompt = patchPrompt({ repo: "a/b", current: base(), files: "=== src/a.tsx ===\nx", removed: ["src/b.tsx"] });
  assert.ok(prompt.includes('"id":"chat"'));
  assert.ok(prompt.includes("src/b.tsx"));
  assert.ok(prompt.includes("removeScreens"));
  assert.ok(!prompt.includes("structure/screens/home.png"));
});
