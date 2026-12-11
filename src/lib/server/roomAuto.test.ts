import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { runAutoSetup, runAutoSync } from "./roomAuto.ts";
import { readRoom, readStructure, setDemoUrl, setRepo } from "./roomStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.GITHUB_TOKEN;

const NOW = Date.UTC(2026, 11, 11, 3);

/** 가짜 GitHub: 경로 → 답(문자열이면 원문, 객체면 JSON, 없으면 404). */
function fakeGithub(routes: Record<string, unknown>): { fetcher: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    // 토큰이 없으면 파일은 raw.githubusercontent.com/<저장소>/<ref>/<경로> — contents API 모양으로 바꿔 찾음
    const raw = url.hostname === "raw.githubusercontent.com" ? url.pathname.match(/^\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/) : null;
    const key = raw ? `/repos/${raw[1]}/contents/${raw[3]}?ref=${raw[2]}` : url.pathname + url.search;
    calls.push(key);
    const hit = Object.entries(routes).find(([path]) => key === path || key.startsWith(`${path}?`));
    if (!hit) return new Response("not found", { status: 404 });
    const body = hit[1];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

const STRUCT = { features: [{ id: "chat", label: "대화" }], screens: [{ id: "home", label: "홈", feature: "chat", open: "?tab=home", parts: [] }] };

test("저장소 자동 준비: 홈페이지 → 데모, 저장소의 structure.json → 구조도", async () => {
  await runWithTenant("auto-a", async () => {
    const card = "c1";
    await setRepo(card, "team/app");
    const { fetcher } = fakeGithub({
      "/repos/team/app": { default_branch: "main", homepage: "languagebank.net" },
      "/repos/team/app/contents/public/structure.json": JSON.stringify(STRUCT),
    });
    const auto = await runAutoSetup(card, { fetcher, now: NOW, ask: async () => ({ ok: false, error: "AI_FAILED" }) });
    assert.equal(auto.state, "done");
    assert.equal(auto.source, "file");
    assert.equal(auto.demo, "homepage");
    const room = await readRoom(card);
    assert.equal(room.demoUrl, "https://languagebank.net/");
    assert.equal(room.structureUrl, "auto");
    assert.equal(room.setup.repoOkAt, NOW);
    const cached = await readStructure(card);
    assert.equal(cached?.features[0].id, "chat");
    assert.equal(cached?.screens[0].open, "?tab=home");
  });
});

test("structure.json이 없으면 AI가 코드로, 데모는 Production 배포 주소, 있는 데모는 그대로", async () => {
  await runWithTenant("auto-b", async () => {
    const card = "c2";
    await setRepo(card, "team/app");
    const { fetcher } = fakeGithub({
      "/repos/team/app": { default_branch: "main", homepage: "" },
      "/repos/team/app/deployments": [{ id: 7, environment: "Production", created_at: "2026-12-10" }],
      "/repos/team/app/deployments/7/statuses": [{ state: "success", environment_url: "https://app.vercel.app" }],
      "/repos/team/app/git/trees/main": { tree: [{ path: "README.md", type: "blob" }, { path: "src/app/page.tsx", type: "blob" }] },
      "/repos/team/app/contents/README.md": "# 앱",
      "/repos/team/app/contents/src/app/page.tsx": "export default function Page() {}",
    });
    let prompt = "";
    const auto = await runAutoSetup(card, { fetcher, now: NOW, useCode: false, ask: async (p) => ((prompt = p), { ok: true, text: "```json\n" + JSON.stringify(STRUCT) + "\n```" }) });
    assert.equal(auto.state, "done");
    assert.equal(auto.source, "ai");
    assert.equal(auto.demo, "deploy");
    assert.ok(prompt.includes("=== src/app/page.tsx ==="));
    assert.ok(prompt.includes("https://app.vercel.app/"));
    assert.equal((await readRoom(card)).demoUrl, "https://app.vercel.app/");

    // 이미 데모가 있으면 덮지 않음, rebuild면 구조도만 다시
    await setDemoUrl(card, "https://mine.example.com");
    await runAutoSetup(card, { fetcher, now: NOW + 1, rebuild: true, useCode: false, ask: async () => ({ ok: true, text: JSON.stringify(STRUCT) }) });
    assert.equal((await readRoom(card)).demoUrl, "https://mine.example.com/");
  });
});

test("못 읽는 저장소·AI 한도", async () => {
  await runWithTenant("auto-c", async () => {
    await setRepo("c3", "team/secret");
    const { fetcher } = fakeGithub({});
    const auto = await runAutoSetup("c3", { fetcher, now: NOW });
    assert.equal(auto.state, "failed");
    assert.equal(auto.error, "REPO_NO_ACCESS");
    assert.equal((await readRoom("c3")).setup.repoOkAt, 0);

    await setRepo("c4", "team/app");
    const gh = fakeGithub({
      "/repos/team/app": { default_branch: "main" },
      "/repos/team/app/git/trees/main": { tree: [{ path: "src/app/page.tsx", type: "blob" }] },
      "/repos/team/app/contents/src/app/page.tsx": "x",
    });
    const fail = async () => ({ ok: false as const, error: "AI_FAILED" });
    for (let i = 0; i < 3; i++) assert.equal((await runAutoSetup("c4", { fetcher: gh.fetcher, now: NOW + i * 10 * 60_000, useCode: false, ask: fail })).error, "AI_FAILED");
    assert.equal((await runAutoSetup("c4", { fetcher: gh.fetcher, now: NOW + 40 * 60_000, useCode: false, ask: fail })).error, "AI_LIMIT");
  });
});

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

test("push 뒤 구조도: structure.json이 바뀌면 그 파일로, 차이는 타임라인에", async () => {
  await runWithTenant("sync-a", async () => {
    const card = "s1";
    await setRepo(card, "team/app");
    const v2 = { ...STRUCT, screens: [...STRUCT.screens, { id: "quiz", label: "퀴즈", feature: "chat", open: "?tab=quiz", parts: [] }] };
    const { fetcher } = fakeGithub({
      "/repos/team/app": { default_branch: "main", homepage: "" },
      "/repos/team/app/commits/main": { sha: A },
      [`/repos/team/app/contents/public/structure.json?ref=${A}`]: JSON.stringify(STRUCT),
      [`/repos/team/app/compare/${A}...${B}`]: { files: [{ filename: "src/Quiz.tsx", status: "added" }, { filename: "public/structure.json", status: "modified" }] },
      [`/repos/team/app/contents/public/structure.json?ref=${B}`]: JSON.stringify(v2),
    });
    const auto = await runAutoSetup(card, { fetcher, now: NOW });
    assert.equal(auto.sha, A);
    const out = await runAutoSync(card, { fetcher, now: NOW + 1000, head: B });
    assert.deepEqual(out, { note: "화면 +1", error: "" });
    const room = await readRoom(card);
    assert.equal(room.setup.auto.sha, B);
    assert.equal(room.setup.auto.syncNote, "화면 +1");
    assert.equal(room.timeline.at(-1)?.text, "구조도 · 화면 +1");
    assert.deepEqual((await readStructure(card))?.screens.map((s) => s.id), ["home", "quiz"]);
    // 같은 커밋이면 아무것도 안 함
    assert.deepEqual(await runAutoSync(card, { fetcher, now: NOW + 2000, head: B }), { note: "", error: "" });
  });
});

test("push 뒤 AI 구조도: 바뀐 코드 파일만 읽혀 바뀐 부분만 덮어씀, 상관없는 파일이면 AI 안 부름", async () => {
  await runWithTenant("sync-b", async () => {
    const card = "s2";
    await setRepo(card, "team/app");
    const { fetcher } = fakeGithub({
      "/repos/team/app": { default_branch: "main", homepage: "" },
      "/repos/team/app/commits/main": { sha: A },
      [`/repos/team/app/git/trees/${A}`]: { tree: [{ path: "src/app/page.tsx", type: "blob" }] },
      "/repos/team/app/contents/src/app/page.tsx": "export default function Page() {}",
      [`/repos/team/app/compare/${A}...${B}`]: { files: [{ filename: "src/Quiz.tsx", status: "added" }, { filename: "src/Old.tsx", status: "removed" }, { filename: "README.png", status: "added" }] },
      [`/repos/team/app/compare/${B}...${C}`]: { files: [{ filename: "styles.css", status: "modified" }] },
    });
    await runAutoSetup(card, { fetcher, now: NOW, useCode: false, ask: async () => ({ ok: true, text: JSON.stringify(STRUCT) }) });
    let prompt = "";
    const patch = { features: [], screens: [{ id: "quiz", label: "퀴즈", feature: "chat", open: "?tab=quiz", parts: [] }], removeFeatures: [], removeScreens: [] };
    const out = await runAutoSync(card, { fetcher, now: NOW + 1000, head: B, ask: async (p) => ((prompt = p), { ok: true, text: JSON.stringify(patch) }) });
    assert.equal(out.note, "화면 +1");
    assert.ok(prompt.includes("src/Old.tsx"));
    assert.ok(!prompt.includes("README.png"));
    assert.deepEqual((await readStructure(card))?.screens.map((s) => s.id), ["home", "quiz"]);

    let called = false;
    const none = await runAutoSync(card, { fetcher, now: NOW + 2000, head: C, ask: async () => ((called = true), { ok: true, text: "{}" }) });
    assert.deepEqual(none, { note: "", error: "" });
    assert.equal(called, false);
    assert.equal((await readRoom(card)).setup.auto.sha, C);
  });
});

test("push 뒤: 비교 못 하면(강제 push) 커밋만 옮기고 알림, 커밋을 모르던 방은 지금 커밋부터", async () => {
  await runWithTenant("sync-c", async () => {
    const card = "s3";
    await setRepo(card, "team/app");
    const { fetcher } = fakeGithub({
      "/repos/team/app": { default_branch: "main", homepage: "" },
      "/repos/team/app/contents/public/structure.json": JSON.stringify(STRUCT),
      "/repos/team/app/commits/main": { sha: B },
    });
    // commits 경로가 늦게 생긴 것처럼: 처음에는 sha 없이 끝난 방
    const gh0 = fakeGithub({ "/repos/team/app": { default_branch: "main" }, "/repos/team/app/contents/public/structure.json": JSON.stringify(STRUCT) });
    assert.equal((await runAutoSetup(card, { fetcher: gh0.fetcher, now: NOW })).sha, "");
    await runAutoSync(card, { fetcher, now: NOW + 1000 });
    assert.equal((await readRoom(card)).setup.auto.sha, B);
    const lost = await runAutoSync(card, { fetcher, now: NOW + 2000, head: C });
    assert.equal(lost.error, "SYNC_BASE_LOST");
    assert.equal((await readRoom(card)).setup.auto.sha, C);
  });
});

test("structure.json이 없으면 코드 구조에서(AI 없이), push 뒤에는 바뀐 파일만 다시 읽어 같은 파서로", async () => {
  await runWithTenant("code-a", async () => {
    const card = "k1";
    await setRepo(card, "team/web");
    const home = `import { Chat } from "@/components/Chat";\nimport { Shop } from "@/components/Shop";\nexport default function Home() {\n  const tab = new URLSearchParams(location.search).get("tab");\n  const items = [{ id: "chat", label: "대화" }, { id: "shop", label: "가게" }];\n  return <main>{tab === "chat" ? <Chat /> : null}{tab === "shop" && <Shop />}</main>;\n}`;
    const tree = (extra: { path: string; sha: string }[] = []) => ({
      tree: [
        { path: "package.json", type: "blob", sha: "p1" },
        { path: "src/app/page.tsx", type: "blob", sha: "h1" },
        { path: "src/components/Chat.tsx", type: "blob", sha: "c1" },
        { path: "src/components/Shop.tsx", type: "blob", sha: "s1" },
        { path: "src/app/api/chat/route.ts", type: "blob", sha: "r1" },
        { path: "src/app/api/shop/order/route.ts", type: "blob", sha: "o1" },
        ...extra.map((e) => ({ ...e, type: "blob" })),
      ],
    });
    const files = {
      "/repos/team/web/contents/package.json": `{"dependencies":{"next":"16"}}`,
      "/repos/team/web/contents/src/app/page.tsx": home,
      "/repos/team/web/contents/src/components/Chat.tsx": `export function Chat() { fetch("/api/chat"); return <div/>; }`,
      "/repos/team/web/contents/src/components/Shop.tsx": `export function Shop() { fetch("/api/shop/order", { method: "POST" }); return <div/>; }`,
      "/repos/team/web/contents/src/app/api/chat/route.ts": `/** 대화 */\nexport async function POST() {}`,
      "/repos/team/web/contents/src/app/api/shop/order/route.ts": `/** 주문 */\nexport async function POST() {}`,
      "/repos/team/web/contents/src/app/settings/page.tsx": `export default function S() { return <h1>설정</h1>; }`,
    };
    const gh = fakeGithub({
      "/repos/team/web": { default_branch: "main", homepage: "" },
      "/repos/team/web/commits/main": { sha: A },
      [`/repos/team/web/git/trees/${A}`]: tree(),
      [`/repos/team/web/git/trees/${B}`]: tree([{ path: "src/app/settings/page.tsx", sha: "g1" }]),
      [`/repos/team/web/compare/${A}...${B}`]: { files: [{ filename: "src/app/settings/page.tsx", status: "added" }] },
      ...files,
    });
    const auto = await runAutoSetup(card, { fetcher: gh.fetcher, now: NOW, ask: async () => assert.fail("AI를 부르면 안 됨") });
    assert.equal(auto.source, "code");
    const first = await readStructure(card);
    assert.deepEqual(first?.screens.map((s) => [s.id, s.label, s.open, s.feature]), [
      ["chat", "대화", "?tab=chat", "chat"],
      ["shop", "가게", "?tab=shop", "shop"],
    ]);
    assert.deepEqual(first?.features.find((f) => f.id === "shop")?.actions.map((a) => [a.id, a.label, a.name]), [["shop.order", "주문", "POST"]]);

    const before = gh.calls.length;
    const out = await runAutoSync(card, { fetcher: gh.fetcher, now: NOW + 1000, head: B, ask: async () => assert.fail("AI를 부르면 안 됨") });
    assert.equal(out.note, "화면 +1"); // API 없는 화면이라 기능은 그대로
    const reads = gh.calls.slice(before).filter((c) => c.includes("/contents/") && !c.includes("package.json"));
    assert.deepEqual(reads, [`/repos/team/web/contents/src/app/settings/page.tsx?ref=${B}`]);
    assert.ok((await readStructure(card))?.screens.some((s) => s.id === "settings" && s.label === "설정" && s.open === "/settings"));
  });
});

test("저장소 진단: 자동 준비 때 함께, 새 커밋이면 다시", async () => {
  const { runDiagnose } = await import("./roomAuto.ts");
  await runWithTenant("auto-diag", async () => {
    const card = "d1";
    await setRepo(card, "team/idea");
    const docsOnly = fakeGithub({
      "/repos/team/idea": { default_branch: "main", homepage: "" },
      "/repos/team/idea/commits/main": { sha: "a".repeat(40) },
      [`/repos/team/idea/git/trees/${"a".repeat(40)}`]: { tree: [{ path: "README.md", type: "blob" }, { path: "docs/plan.md", type: "blob" }] },
    });
    await runAutoSetup(card, { fetcher: docsOnly.fetcher, now: NOW, ask: async () => ({ ok: false, error: "AI_FAILED" }) });
    const first = (await readRoom(card)).setup.launch;
    assert.equal(first?.stage, "idea");
    assert.equal(first?.sha, "a".repeat(40));

    const withApp = fakeGithub({
      "/repos/team/idea": { default_branch: "main" },
      "/repos/team/idea/commits/main": { sha: "b".repeat(40) },
      [`/repos/team/idea/git/trees/${"b".repeat(40)}`]: { tree: ["package.json", "capacitor.config.ts", "src/app/page.tsx", "src/a.ts", "src/b.ts"].map((path) => ({ path, type: "blob" })) },
      [`/repos/team/idea/contents/package.json?ref=${"b".repeat(40)}`]: JSON.stringify({ dependencies: { next: "16", "@capacitor/core": "7" } }),
      [`/repos/team/idea/contents/capacitor.config.ts?ref=${"b".repeat(40)}`]: "appId: 'com.team.idea'",
    });
    const next = await runDiagnose(card, { fetcher: withApp.fetcher, now: NOW + 1 });
    assert.equal(next?.stage, "app");
    assert.equal(next?.appId, "com.team.idea");
    assert.deepEqual(next?.stack, ["Next.js", "Capacitor"]);
    assert.equal((await readRoom(card)).setup.launch?.stage, "app");
  });
});
