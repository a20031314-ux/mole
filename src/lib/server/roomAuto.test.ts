import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { runAutoSetup } from "./roomAuto.ts";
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
    const key = url.pathname + url.search;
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
    const auto = await runAutoSetup(card, { fetcher, now: NOW, ask: async (p) => ((prompt = p), { ok: true, text: "```json\n" + JSON.stringify(STRUCT) + "\n```" }) });
    assert.equal(auto.state, "done");
    assert.equal(auto.source, "ai");
    assert.equal(auto.demo, "deploy");
    assert.ok(prompt.includes("=== src/app/page.tsx ==="));
    assert.ok(prompt.includes("https://app.vercel.app/"));
    assert.equal((await readRoom(card)).demoUrl, "https://app.vercel.app/");

    // 이미 데모가 있으면 덮지 않음, rebuild면 구조도만 다시
    await setDemoUrl(card, "https://mine.example.com");
    await runAutoSetup(card, { fetcher, now: NOW + 1, rebuild: true, ask: async () => ({ ok: true, text: JSON.stringify(STRUCT) }) });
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
    for (let i = 0; i < 3; i++) assert.equal((await runAutoSetup("c4", { fetcher: gh.fetcher, now: NOW + i * 10 * 60_000, ask: fail })).error, "AI_FAILED");
    assert.equal((await runAutoSetup("c4", { fetcher: gh.fetcher, now: NOW + 40 * 60_000, ask: fail })).error, "AI_LIMIT");
  });
});
