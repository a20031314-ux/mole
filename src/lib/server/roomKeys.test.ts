import { test } from "node:test";
import assert from "node:assert/strict";
import sodium from "libsodium-wrappers";
import { kvGetJson } from "@community/core/server/kv.ts";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { cleanEntries, connectGithub, connectVercel, keysView, saveKeys, scanKeys, sealForGithub } from "./roomKeys.ts";
import { readRoom, setRepo } from "./roomStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.GITHUB_TOKEN;

const NOW = Date.UTC(2026, 11, 12, 3);
const ENV = { KEYS_SECRET: "k".repeat(40) };
const VTOKEN = "vercel_token_abcdefghijklmnop1234";
const GTOKEN = "github_pat_abcdefghijklmnopqrstuvwxyz1234";

type Call = { method: string; url: string; body: unknown; auth: string };

/** 가짜 GitHub·Vercel. routes: "METHOD host/path" 앞부분 → 답(함수면 요청을 받아 답). */
function fake(routes: Record<string, unknown | ((call: Call) => unknown)>): { fetcher: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const call: Call = { method: init?.method ?? "GET", url: url.host + url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : null, auth: headers.authorization ?? "" };
    calls.push(call);
    const key = `${call.method} ${url.host}${url.pathname}`;
    const hit = Object.entries(routes).find(([k]) => key === k);
    if (!hit) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
    const body = typeof hit[1] === "function" ? (hit[1] as (c: Call) => unknown)(call) : hit[1];
    if (body instanceof Response) return body;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { fetcher, calls };
}

const GH = "api.github.com/repos/team/app";
const RAW = "raw.githubusercontent.com/team/app/abc123";

test("저장소를 훑어 키 자리 찾기 — 같은 커밋이면 다시 안 읽고, 새 커밋은 바뀐 파일만", async () => {
  await runWithTenant("keys-a", async () => {
    await setRepo("c1", "team/app");
    const routes: Record<string, unknown> = {
      [`GET ${GH}`]: { default_branch: "main" },
      [`GET ${GH}/commits/main`]: { sha: "abc123" },
      [`GET ${GH}/git/trees/abc123`]: {
        tree: [
          { path: "src/pay.ts", type: "blob", size: 100, sha: "s1" },
          { path: ".env.example", type: "blob", size: 50, sha: "s2" },
          { path: ".env", type: "blob", size: 50, sha: "s3" },
          { path: "README.md", type: "blob", size: 50, sha: "s4" },
        ],
      },
      [`GET ${RAW}/src/pay.ts`]: "const k = process.env.PORTONE_API_SECRET;",
      [`GET ${RAW}/.env.example`]: "PORTONE_API_SECRET=\nNEXTAUTH_SECRET=\n",
    };
    const first = fake(routes);
    const state = await scanKeys("c1", { fetcher: first.fetcher, now: NOW, env: ENV });
    assert.equal(state.error, "");
    assert.equal(state.files, 2);
    assert.deepEqual([...new Set(state.hits.map((h) => h.name))].sort(), ["NEXTAUTH_SECRET", "PORTONE_API_SECRET"]);
    // 실제 값이 든 .env는 읽지 않음
    assert.ok(!first.calls.some((c) => c.url.endsWith("/.env")));

    const again = fake(routes);
    await scanKeys("c1", { fetcher: again.fetcher, now: NOW + 1000, env: ENV });
    assert.ok(!again.calls.some((c) => c.url.startsWith("raw.githubusercontent.com")), "같은 커밋이면 파일을 다시 읽지 않음");

    const next = fake({
      ...routes,
      [`GET ${GH}/commits/main`]: { sha: "def456" },
      [`GET ${GH}/git/trees/def456`]: { tree: [{ path: "src/pay.ts", type: "blob", size: 100, sha: "s1" }, { path: "src/ai.ts", type: "blob", size: 100, sha: "s5" }] },
      [`GET raw.githubusercontent.com/team/app/def456/src/ai.ts`]: "process.env.ANTHROPIC_API_KEY",
    });
    const moved = await scanKeys("c1", { fetcher: next.fetcher, now: NOW + 2000, env: ENV });
    assert.deepEqual(next.calls.filter((c) => c.url.startsWith("raw.")).map((c) => c.url), ["raw.githubusercontent.com/team/app/def456/src/ai.ts"]);
    assert.deepEqual([...new Set(moved.hits.map((h) => h.name))].sort(), ["ANTHROPIC_API_KEY", "PORTONE_API_SECRET"]);
  });
});

test("Vercel 연결: KEYS_SECRET이 없으면 거절, 이 저장소에 연결된 프로젝트를 찾아 토큰은 봉인해 둠", async () => {
  await runWithTenant("keys-b", async () => {
    await setRepo("c2", "team/app");
    const v = fake({
      "GET api.vercel.com/v2/user": { user: { id: "u1" } },
      "GET api.vercel.com/v2/teams": { teams: [{ id: "team_1" }] },
      "GET api.vercel.com/v10/projects": (c: Call) => (c.url.includes("teamId=team_1") ? { projects: [{ id: "prj_1", name: "app", link: { type: "github", org: "team", repo: "app" } }] } : { projects: [] }),
    });
    assert.deepEqual(await connectVercel("c2", "me", { token: VTOKEN }, { fetcher: v.fetcher, now: NOW, env: {} }), { ok: false, error: "VAULT_NOT_READY" });
    assert.deepEqual(await connectVercel("c2", "me", { token: VTOKEN }, { fetcher: v.fetcher, now: NOW, env: ENV }), { ok: true });
    const stored = JSON.stringify(await kvGetJson("ideas:v1:envconn:c2"));
    assert.ok(!stored.includes(VTOKEN), "토큰 원문은 저장하지 않음");
    assert.match(stored, /prj_1/);
    const room = await readRoom("c2");
    assert.match(room.timeline.at(-1)?.text ?? "", /Vercel app 연결/);

    // 다른 저장소에 연결된 프로젝트를 이름으로 적으면 거절
    const other = fake({
      "GET api.vercel.com/v2/user": { user: { id: "u1" } },
      "GET api.vercel.com/v9/projects/other": { id: "prj_2", name: "other", link: { type: "github", org: "x", repo: "y" } },
    });
    assert.deepEqual(await connectVercel("c2", "me", { token: VTOKEN, project: "other" }, { fetcher: other.fetcher, now: NOW, env: ENV }), { ok: false, error: "PROJECT_OTHER_REPO" });
  });
});

test("값 넣기: Vercel은 있으면 고치고 없으면 만들고, GitHub는 봉인해 PUT, 다시 배포 — 값은 저장 안 함", async () => {
  await runWithTenant("keys-c", async () => {
    await setRepo("c3", "team/app");
    await sodium.ready;
    const pair = sodium.crypto_box_keypair();
    const publicKey = sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL);
    const routes = {
      "GET api.vercel.com/v2/user": { user: { id: "u1" } },
      "GET api.vercel.com/v9/projects/app": { id: "prj_1", name: "app", link: { type: "github", org: "team", repo: "app" } },
      "GET api.vercel.com/v9/projects/prj_1": { id: "prj_1", name: "app", env: [{ id: "env_1", key: "PORTONE_API_SECRET", target: ["production"] }] },
      "PATCH api.vercel.com/v9/projects/prj_1/env/env_1": { ok: true },
      "POST api.vercel.com/v10/projects/prj_1/env": { created: {}, failed: [] },
      "GET api.vercel.com/v6/deployments": { deployments: [{ uid: "dpl_1" }] },
      "POST api.vercel.com/v13/deployments": { id: "dpl_2", url: "app-xyz.vercel.app" },
      [`GET ${GH}/actions/secrets/public-key`]: { key: publicKey, key_id: "kid1" },
      [`PUT ${GH}/actions/secrets/ANTHROPIC_API_KEY`]: "",
      [`GET ${GH}/actions/secrets`]: { secrets: [{ name: "ANTHROPIC_API_KEY" }] },
    };
    const f = fake(routes);
    assert.deepEqual(await connectVercel("c3", "me", { token: VTOKEN, project: "app" }, { fetcher: f.fetcher, now: NOW, env: ENV }), { ok: true });
    assert.deepEqual(await connectGithub("c3", "me", { token: GTOKEN }, { fetcher: f.fetcher, now: NOW, env: ENV }), { ok: true });

    const entries = cleanEntries([
      { name: "PORTONE_API_SECRET", value: "secret-1", vercel: true, github: false },
      { name: "NEXTAUTH_SECRET", value: "secret-2", vercel: true, github: false },
      { name: "ANTHROPIC_API_KEY", value: "sk-ant-api03-xyz", vercel: false, github: true },
    ]);
    assert.ok(entries.ok);
    const saved = await saveKeys("c3", "me", entries.value, true, { fetcher: f.fetcher, now: NOW, env: ENV });
    assert.ok(saved.ok);
    assert.deepEqual(saved.value.results.map((r) => [r.name, r.vercel, r.github]), [
      ["PORTONE_API_SECRET", "ok", "skip"],
      ["NEXTAUTH_SECRET", "ok", "skip"],
      ["ANTHROPIC_API_KEY", "skip", "ok"],
    ]);
    assert.deepEqual(saved.value.redeploy, { ok: true, url: "https://app-xyz.vercel.app", error: "" });

    const patch = f.calls.find((c) => c.method === "PATCH");
    assert.deepEqual(patch?.body, { value: "secret-1", type: "encrypted" });
    assert.equal(patch?.auth, `Bearer ${VTOKEN}`);
    const post = f.calls.find((c) => c.method === "POST" && c.url.includes("/env"));
    assert.deepEqual((post?.body as { key: string; type: string }).key, "NEXTAUTH_SECRET");
    assert.equal((post?.body as { type: string }).type, "encrypted");
    const put = f.calls.find((c) => c.method === "PUT");
    const sealed = put?.body as { encrypted_value: string; key_id: string };
    assert.equal(sealed.key_id, "kid1");
    const opened = sodium.crypto_box_seal_open(sodium.from_base64(sealed.encrypted_value, sodium.base64_variants.ORIGINAL), pair.publicKey, pair.privateKey);
    assert.equal(sodium.to_string(opened), "sk-ant-api03-xyz");
    const redeploy = f.calls.find((c) => c.method === "POST" && c.url.includes("/v13/deployments"));
    assert.deepEqual(redeploy?.body, { name: "app", deploymentId: "dpl_1", target: "production" });

    // 값은 어디에도 남지 않음 — 타임라인엔 수만
    const room = await readRoom("c3");
    assert.match(room.timeline.at(-1)?.text ?? "", /키 · 3개 넣음\(Vercel·GitHub\) · 다시 배포/);
    for (const key of ["ideas:v1:envconn:c3", "ideas:v1:envscan:c3"]) {
      const text = JSON.stringify(await kvGetJson(key));
      assert.ok(!text.includes("secret-1") && !text.includes("sk-ant-api03-xyz"));
    }

    // 들어 있나: Vercel 이름·GitHub secrets 이름
    const view = await keysView("c3", { fetcher: f.fetcher, now: NOW, env: ENV, scan: false });
    assert.equal(view.vercel.connected, true);
    assert.equal(view.vercel.tail, "••••1234");
    assert.equal(view.github.via, "room");
  });
});

test("저장소가 바뀌면 옛 연결은 쓰지 않음(다른 프로젝트에 넣지 않게)", async () => {
  await runWithTenant("keys-d", async () => {
    await setRepo("c4", "team/app");
    const f = fake({
      "GET api.vercel.com/v2/user": { user: { id: "u1" } },
      "GET api.vercel.com/v9/projects/app": { id: "prj_1", name: "app", link: { type: "github", org: "team", repo: "app" } },
    });
    await connectVercel("c4", "me", { token: VTOKEN, project: "app" }, { fetcher: f.fetcher, now: NOW, env: ENV });
    await setRepo("c4", "team/other");
    const saved = await saveKeys("c4", "me", [{ name: "A_KEY", value: "x", vercel: true, github: false }], false, { fetcher: f.fetcher, now: NOW, env: ENV });
    assert.deepEqual(saved, { ok: false, error: "VERCEL_NOT_CONNECTED" });
  });
});

test("GitHub 봉인은 공개 키로만 열림", async () => {
  await sodium.ready;
  const pair = sodium.crypto_box_keypair();
  const sealed = await sealForGithub("v", sodium.to_base64(pair.publicKey, sodium.base64_variants.ORIGINAL));
  assert.equal(sodium.to_string(sodium.crypto_box_seal_open(sodium.from_base64(sealed, sodium.base64_variants.ORIGINAL), pair.publicKey, pair.privateKey)), "v");
});
