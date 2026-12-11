import { test } from "node:test";
import assert from "node:assert/strict";
import { applyIntroEdit, cleanIntroEdit, emptyIntro, imageType, introSource, introView, overviewOf, shotFromDataUrl, shotPlan, shotsWorkflow, type IntroStored } from "./intro.ts";
import type { StructureFeatureView, StructureScreenView } from "./room.ts";

const feature = (id: string, label: string, summary = ""): StructureFeatureView => ({ id, label, summary, description: "", tabs: [], actions: [], links: [], files: [] });
const screen = (id: string, label: string, open: string, feat: string | null, parts: string[] = []): StructureScreenView => ({
  id,
  label,
  feature: feat,
  image: "",
  open,
  parts: parts.map((p) => ({ id: p, label: p.toUpperCase(), path: "", actions: [], parent: null, kind: "part" as const })),
});
const url = (s: string, k: string, v: string) => `/shot/${s}/${k}/${v}`;

test("개요: 만든 도구 안내 글은 건너뛰고 소개 절을 고른다", () => {
  const boiler = "This is a [Next.js](https://nextjs.org) project bootstrapped with `create-next-app`.\n\n## Getting Started\n\nFirst, run the development server:\n";
  assert.equal(overviewOf(boiler), "");
  const product = "# languagebank — 제품 정리\n\n> 앱이 무엇인지 적는다.\n\n## 한 줄 소개\n\n배우는 언어로 **직접 말하고 써 보게** 하고, 기록에서 모르는 것을 다시 내 주는 어학 앱.\n\n## 핵심 가치\n\n모든 기능은 이 원칙을 지킨다.";
  assert.equal(overviewOf(product), "배우는 언어로 직접 말하고 써 보게 하고, 기록에서 모르는 것을 다시 내 주는 어학 앱.");
  const src = introSource({ docs: { "README.md": boiler, "PRODUCT.md": product } });
  assert.equal(src.from, "PRODUCT.md");
});

test("개요: 문서가 없으면 package.json 설명, 저장소 이름뿐인 설명은 버림", () => {
  assert.deepEqual(introSource({ docs: {}, pkg: JSON.stringify({ description: "동네 모임을 여는 앱" }) }), { overview: "동네 모임을 여는 앱", from: "package.json" });
  assert.deepEqual(introSource({ docs: {}, repoDescription: "english-chat-mvp-android" }), { overview: "", from: "" });
  assert.equal(introSource({ docs: {}, repoDescription: "A tiny app for study groups" }).from, "github");
});

test("자동 소개: 화면마다 기능 한 장(기능 요약 → 없으면 구역 이름), 사용샷은 직접 → 자동 → 저장소", () => {
  const structure = {
    features: [feature("chat", "채팅", "튜터와 글로 대화"), feature("account", "계정")],
    screens: [screen("home", "홈", "", null, ["피드", "인기 글", "HomeList"]), screen("chat", "채팅", "?tab=chat", "chat"), screen("me", "내 정보", "?tab=me", "account")],
  };
  const stored: IntroStored = { ...emptyIntro(), shots: { chat: { auto: { v: "a1", at: 5 }, user: { v: "u1", at: 6 } }, me: { auto: { v: "a2", at: 9 } } } };
  const view = introView({ title: "앱", problem: "문제", demoUrl: "https://demo.app", structure, repoImages: { home: "https://raw/x.png" } }, stored, url);
  assert.deepEqual(
    view.features.map((f) => [f.id, f.text, f.image, f.from]),
    [
      ["home", "피드 · 인기 글", "https://raw/x.png", "repo"],
      ["chat", "튜터와 글로 대화", "/shot/chat/user/u1", "user"],
      ["me", "", "/shot/me/auto/a2", "auto"],
    ],
  );
  assert.equal(view.overview.text, "문제");
  assert.equal(view.structure.note, "화면 3 · 기능 2");
  assert.deepEqual(view.demo.screens.map((s) => s.id), ["chat", "me"]);
  assert.deepEqual(view.shots, { at: 9, auto: 2, user: 1, total: 3 });
});

test("고친 칸은 자동이 바뀌어도 그대로, 자동으로 되돌리면 다시 자동", () => {
  let stored = { ...emptyIntro(), src: { overview: "옛 개요", from: "README.md", at: 1, sha: "" } };
  const edit = (input: Record<string, unknown>) => {
    const cleaned = cleanIntroEdit(input);
    assert.ok(cleaned.ok);
    stored = applyIntroEdit(stored, cleaned.value, 10);
  };
  edit({ section: "overview", value: "직접 쓴 개요" });
  edit({ section: "feature", item: "chat", title: "AI 채팅", hidden: true });
  // 저장소가 바뀌어 자동 재료가 새로 들어옴
  stored = { ...stored, src: { ...stored.src, overview: "새 개요" } };
  const structure = { features: [], screens: [screen("chat", "채팅", "?tab=chat", null), screen("new", "새 화면", "?tab=new", null)] };
  const input = { title: "앱", problem: "", demoUrl: "", structure };
  let view = introView(input, stored, url, true);
  assert.equal(view.overview.text, "직접 쓴 개요");
  assert.equal(view.overview.auto, "새 개요");
  assert.deepEqual(view.features.map((f) => [f.title, f.hidden, f.edited]), [["AI 채팅", true, true], ["새 화면", false, false]]);
  assert.deepEqual(introView(input, stored, url).features.map((f) => f.id), ["new"]); // 사용자 화면은 숨긴 장 빼고
  edit({ section: "overview", value: null });
  edit({ section: "feature", item: "chat", reset: true });
  view = introView(input, stored, url, true);
  assert.equal(view.overview.text, "새 개요");
  assert.equal(view.overview.edited, false);
  assert.equal(view.features[0].title, "채팅");
  assert.equal(stored.edits.features, undefined);
});

test("고치기 요청 거르기: 데모는 https만, 모르는 칸은 거절", () => {
  assert.deepEqual(cleanIntroEdit({ section: "demo", value: "http://x.app" }), { ok: false, error: "BAD_URL" });
  assert.ok(cleanIntroEdit({ section: "demo", value: "https://x.app" }).ok);
  assert.deepEqual(cleanIntroEdit({ section: "nope" }), { ok: false, error: "BAD_SECTION" });
  assert.deepEqual(cleanIntroEdit({ section: "feature", item: "../x" }), { ok: false, error: "NOT_FOUND" });
});

test("사용샷: 그림 종류는 앞 바이트로, data URL 종류와 내용이 달라야 하면 거절", () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  assert.equal(imageType(jpeg), "image/jpeg");
  assert.equal(imageType(Uint8Array.from([1, 2, 3, 4, 5])), null);
  assert.ok(shotFromDataUrl(`data:image/jpeg;base64,${Buffer.from(jpeg).toString("base64")}`));
  assert.equal(shotFromDataUrl(`data:image/png;base64,${Buffer.from(jpeg).toString("base64")}`), null);
});

test("캡처 계획: 첫 화면 + 여는 주소가 있는 화면, 워크플로에 주소와 스크립트가 들어감", () => {
  assert.deepEqual(
    shotPlan([
      { id: "a", label: "A", open: "" },
      { id: "b", label: "B", open: "" },
      { id: "c", label: "C", open: "/c" },
    ]).map((s) => s.id),
    ["a", "c"],
  );
  const yml = shotsWorkflow("https://mole.app/api/ideas/shot?t=main&card=abc");
  assert.match(yml, /deployment_status:/);
  assert.match(yml, /MOLE_URL: "https:\/\/mole\.app\/api\/ideas\/shot\?t=main&card=abc"/);
  assert.match(yml, /secrets\.MOLE_SECRET/);
  assert.match(yml, /\n          EOF\n/);
});
