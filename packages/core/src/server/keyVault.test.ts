import { test } from "node:test";
import assert from "node:assert/strict";
import { kvGetJson } from "./kv.ts";
import { applyVault, keyStates, openValue, removeVaultKey, resetVaultCacheForTest, saveVaultKey, sealValue, vaultAllows, vaultReady } from "./keyVault.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const SECRET = "x".repeat(40);
const envWith = (extra: Record<string, string> = {}): Record<string, string | undefined> => ({ KEYS_SECRET: SECRET, ...extra });

test("금고에 못 넣는 이름: NEXT_PUBLIC_·저장소 접속·열쇠", () => {
  assert.equal(vaultAllows("RESEND_API_KEY"), true);
  assert.equal(vaultAllows("NEXT_PUBLIC_PORTONE_STORE_ID"), false);
  assert.equal(vaultAllows("KV_REST_API_TOKEN"), false);
  assert.equal(vaultAllows("KEYS_SECRET"), false);
  assert.equal(vaultAllows("OPS_KEY"), false);
  assert.equal(vaultAllows("lower_case"), false);
});

test("KEYS_SECRET이 없으면 넣지 않는다", async () => {
  resetVaultCacheForTest();
  assert.equal(vaultReady({}), false);
  assert.deepEqual(await saveVaultKey("VAULT_TEST_A", "v", undefined, {}), { ok: false, error: "KEYS_SECRET_MISSING" });
});

test("넣으면 암호화해 두고 process.env처럼 얹힌다 — 상태에는 값이 없다", async () => {
  resetVaultCacheForTest();
  const env = envWith();
  assert.deepEqual(await saveVaultKey("VAULT_TEST_B", "re_secret_value_123", { ok: true, at: 1 }, env), { ok: true });
  assert.equal(env.VAULT_TEST_B, "re_secret_value_123");

  const raw = JSON.stringify(await kvGetJson("keys:v1:vault"));
  assert.ok(!raw.includes("re_secret_value_123"), "저장소에는 암호문만");

  const states = await keyStates(["VAULT_TEST_B", "VAULT_TEST_NONE"], env);
  assert.equal(states.VAULT_TEST_B.source, "vault");
  assert.deepEqual(states.VAULT_TEST_B.check, { ok: true, at: 1 });
  assert.equal(states.VAULT_TEST_NONE.source, "missing");
  assert.ok(!JSON.stringify(states).includes("re_secret_value_123"), "상태에 값이 실리지 않음");
});

test("진짜 환경 변수가 있으면 금고 값이 덮지 않는다", async () => {
  resetVaultCacheForTest();
  const env = envWith({ VAULT_TEST_C: "from-env" });
  await saveVaultKey("VAULT_TEST_C", "from-vault", undefined, env);
  assert.equal(env.VAULT_TEST_C, "from-env");
  assert.equal((await keyStates(["VAULT_TEST_C"], env)).VAULT_TEST_C.source, "env");
});

test("지우면 얹었던 값도 내린다", async () => {
  resetVaultCacheForTest();
  const env = envWith();
  await saveVaultKey("VAULT_TEST_D", "temp", undefined, env);
  assert.equal(env.VAULT_TEST_D, "temp");
  await removeVaultKey("VAULT_TEST_D", env);
  assert.equal(env.VAULT_TEST_D, undefined);
  assert.equal((await keyStates(["VAULT_TEST_D"], env)).VAULT_TEST_D.source, "missing");
});

test("다른 인스턴스(새로 뜬 서버)도 applyVault로 같은 값을 읽는다", async () => {
  resetVaultCacheForTest();
  await saveVaultKey("VAULT_TEST_E", "shared", undefined, envWith());
  resetVaultCacheForTest(); // 새 인스턴스처럼
  const fresh = envWith();
  await applyVault({ force: true, env: fresh });
  assert.equal(fresh.VAULT_TEST_E, "shared");
});

test("열쇠가 다르면 열지 못한다(값이 얹히지 않음)", async () => {
  resetVaultCacheForTest();
  await saveVaultKey("VAULT_TEST_F", "locked", undefined, envWith());
  resetVaultCacheForTest();
  const other = { KEYS_SECRET: "y".repeat(40) } as Record<string, string | undefined>;
  await applyVault({ force: true, env: other });
  assert.equal(other.VAULT_TEST_F, undefined);
});

test("sealValue·openValue: 같은 열쇠로만 풀리고, 열쇠가 없으면 받지 않음", () => {
  const env = { KEYS_SECRET: "s".repeat(40) };
  const sealed = sealValue("token-123", env);
  assert.ok(sealed && !sealed.includes("token-123"));
  assert.equal(openValue(sealed!, env), "token-123");
  assert.equal(openValue(sealed!, { KEYS_SECRET: "t".repeat(40) }), null);
  assert.equal(sealValue("x", {}), null);
});
