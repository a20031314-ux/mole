import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { createHostedRepo, hostingReady, isHosted } from "./githubApp.ts";

test("mole이 맡는 저장소: 세 값이 다 있어야 켜지고, 조직 이름으로 알아봄", () => {
  const env = { GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY: "k", GITHUB_APP_ORG: "mole-hq" };
  assert.equal(hostingReady(env), true);
  assert.equal(hostingReady({ ...env, GITHUB_APP_ORG: "" }), false);
  assert.equal(isHosted("Mole-HQ/app-1", env), true);
  assert.equal(isHosted("someone/app", env), false);
  assert.equal(isHosted("mole-hq/app", {}), false);
});

test("저장소 만들기: 앱 JWT(RS256) → 설치 토큰 → 조직에 비공개 저장소, 이미 있으면 그것", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.GITHUB_APP_ID = "42";
  process.env.GITHUB_APP_PRIVATE_KEY = privateKey.export({ type: "pkcs1", format: "pem" }).toString().replace(/\n/g, "\\n");
  process.env.GITHUB_APP_ORG = "mole-hq";
  const seen: { url: string; auth: string; body?: string }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    seen.push({ url, auth, body: init?.body ? String(init.body) : undefined });
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status });
    if (url.endsWith("/orgs/mole-hq/installation")) return json(200, { id: 7 });
    if (url.endsWith("/app/installations/7/access_tokens")) return json(201, { token: "ghs_inst", expires_at: new Date(Date.now() + 3600_000).toISOString() });
    if (url.endsWith("/orgs/mole-hq/repos")) return json(422, { message: "name already exists" });
    if (url.endsWith("/repos/mole-hq/study-abc")) return json(200, { full_name: "mole-hq/study-abc" });
    return json(404, {});
  }) as typeof fetch;
  try {
    const made = await createHostedRepo("study-abc", "스터디");
    assert.deepEqual(made, { ok: true, value: "mole-hq/study-abc" });
    const jwt = seen[0].auth.replace("Bearer ", "").split(".");
    assert.equal(JSON.parse(Buffer.from(jwt[1], "base64url").toString()).iss, "42");
    assert.ok(createVerify("RSA-SHA256").update(`${jwt[0]}.${jwt[1]}`).verify(publicKey, Buffer.from(jwt[2], "base64url")));
    const create = seen.find((s) => s.url.endsWith("/orgs/mole-hq/repos"))!;
    assert.equal(create.auth, "token ghs_inst");
    assert.deepEqual(JSON.parse(create.body!), { name: "study-abc", description: "스터디", private: true, auto_init: true });
  } finally {
    globalThis.fetch = original;
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_ORG;
  }
});
