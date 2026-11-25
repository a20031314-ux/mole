import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SYSTEM_ENV, VAULT_DENY } from "@community/core/keys.ts";
import { MODULES } from "../modules.ts";
import { ALL_KEYS, keysFor } from "./registry.ts";
import { renderEnvExample, renderKeysDoc } from "./render.ts";
import { envReads } from "./scan.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const reads = envReads(ROOT);
const declared = new Set(ALL_KEYS.map((key) => key.name));

test("코드가 읽는 환경 변수는 모두 키 명세에 있다", () => {
  const missing = [...reads].filter(([name]) => !declared.has(name) && !SYSTEM_ENV.includes(name)).map(([name, files]) => `${name} (${files.join(", ")})`);
  assert.deepEqual(missing, [], "packages/core/src/keys.ts(코어) 또는 src/lib/keys/appKeys.ts(앱)에 줄을 더하고 npm run keys");
});

test("명세에 있는 키는 코드가 실제로 읽는다(안 쓰는 키가 남지 않게)", () => {
  const unused = ALL_KEYS.filter((key) => !reads.has(key.name)).map((key) => key.name);
  assert.deepEqual(unused, [], "코드에서 지운 키는 명세에서도 지운다");
});

test("키 이름은 한 번씩만", () => {
  const seen = new Set<string>();
  const twice = ALL_KEYS.filter((key) => (seen.has(key.name) ? true : (seen.add(key.name), false))).map((key) => key.name);
  assert.deepEqual(twice, []);
});

test("NEXT_PUBLIC_으로 시작하는 키는 비밀이 아니다(앱 번들에 그대로 실림)", () => {
  const leaked = ALL_KEYS.filter((key) => key.name.startsWith("NEXT_PUBLIC_") && (key.kind === "secret" || key.kind === "generated")).map((key) => key.name);
  assert.deepEqual(leaked, []);
});

test("키 시트(금고)에 두는 키는 서버만 읽는 키다 — NEXT_PUBLIC_·저장소 접속·열쇠는 안 됨", () => {
  const wrong = ALL_KEYS.filter((key) => key.storeIn === "vault" && (key.name.startsWith("NEXT_PUBLIC_") || VAULT_DENY.includes(key.name))).map((key) => key.name);
  assert.deepEqual(wrong, []);
});

test("모듈이 가리키는 키는 명세에 있다", () => {
  const unknown = MODULES.flatMap((mod) => (mod.keys ?? []).filter((name) => !declared.has(name)).map((name) => `${mod.id}: ${name}`));
  assert.deepEqual(unknown, []);
});

test("명세의 형식 검사(pattern)는 정규식으로 읽힌다", () => {
  for (const key of ALL_KEYS) if (key.pattern) assert.doesNotThrow(() => new RegExp(key.pattern!), key.name);
});

test("대신 쓰는 이름(alt)은 명세에 있다", () => {
  const broken = ALL_KEYS.filter((key) => key.alt && !declared.has(key.alt)).map((key) => `${key.name} → ${key.alt}`);
  assert.deepEqual(broken, []);
});

test("자동 생성 키는 만드는 법(길이 또는 명령)이 있다", () => {
  const unclear = ALL_KEYS.filter((key) => key.kind === "generated" && !key.generateBytes && !key.generateWith).map((key) => key.name);
  assert.deepEqual(unclear, []);
});

test("모듈 조합에 따라 키 시트 목록이 달라진다", () => {
  const none = keysFor({}, MODULES).map((key) => key.name);
  const withPay = keysFor({ pay: true }, MODULES).map((key) => key.name);
  assert.ok(none.includes("KV_REST_API_URL"), "기본 키는 늘 나온다");
  assert.ok(!none.includes("PAY_KEYS_SECRET"), "회원 결제를 안 켜면 결제 키는 안 나온다");
  assert.ok(withPay.includes("PAY_KEYS_SECRET"));
  assert.ok(!withPay.includes("ANTHROPIC_API_KEY"), "학습을 안 켜면 학습 AI 키는 안 나온다");
});

test(".env.example과 docs/KEYS.md가 명세와 같다", () => {
  assert.equal(readFileSync(`${ROOT}.env.example`, "utf8"), renderEnvExample(ALL_KEYS, MODULES), "npm run keys로 다시 만든다");
  assert.equal(readFileSync(`${ROOT}docs/KEYS.md`, "utf8"), renderKeysDoc(ALL_KEYS, MODULES), "npm run keys로 다시 만든다");
});
