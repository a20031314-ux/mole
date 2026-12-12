import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "./kv.ts";
import { VAULT_DENY } from "../keys.ts";

/**
 * 키 금고 — 키 시트(/ops)에서 넣은 키를 저장소에 암호화해 두고, 서버가 환경 변수처럼 읽게 한다.
 *
 * - 저장: `keys:v1:vault` 한 줄(가게와 상관없는 전체 값). 값은 KEYS_SECRET으로 AES-256-GCM 암호화.
 * - 적용: applyVault()가 금고 값을 process.env에 얹는다(30초마다 다시 읽음). 진짜 환경 변수가 있으면 그것이 이긴다.
 *   그래서 키를 읽는 코드는 그대로 process.env를 읽으면 된다. 라우트를 감싸는 withTenant·withVault가 부른다.
 * - 값은 이 파일 밖으로 돌려주지 않는다(상태만: 어디서 왔나·확인 결과).
 * - NEXT_PUBLIC_(빌드 때 박힘)과 VAULT_DENY(저장소 접속·열쇠)는 넣지도 얹지도 않는다.
 */

const VAULT_KEY = "keys:v1:vault";
const REFRESH_MS = 30_000;

export type KeyCheckResult = { ok: boolean; at: number; error?: string };
type Entry = { sealed: string; at: number; check?: KeyCheckResult };
type Vault = Record<string, Entry>;

export type KeySource = "env" | "vault" | "missing";
export type KeyState = { source: KeySource; savedAt?: number; check?: KeyCheckResult };

/** 금고에 둘 수 있는 이름인가(키 명세의 storeIn과 별개로 코어가 지키는 선). */
export function vaultAllows(name: string): boolean {
  return /^[A-Z][A-Z0-9_]{2,63}$/.test(name) && !name.startsWith("NEXT_PUBLIC_") && !VAULT_DENY.includes(name);
}

function cipherKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.KEYS_SECRET?.trim() ?? "";
  return raw.length >= 32 ? createHash("sha256").update(raw).digest() : null;
}

export function vaultReady(env: Record<string, string | undefined> = process.env): boolean {
  return cipherKey(env) !== null;
}

function seal(value: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

function open(sealed: string, key: Buffer): string | null {
  const parts = sealed.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[3], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

async function readVault(): Promise<Vault> {
  return (await kvGetJson<Vault>(VAULT_KEY)) ?? {};
}

/* ── process.env에 얹기 ───────────────────────────── */

/** 이 인스턴스에서 금고가 넣은 이름(진짜 환경 변수와 구별). */
const fromVault = new Set<string>();
let loadedAt = 0;
let loading: Promise<void> | null = null;

async function load(env: Record<string, string | undefined>) {
  const key = cipherKey(env);
  const vault = key ? await readVault() : {};
  const seen = new Set<string>();
  for (const [name, entry] of Object.entries(vault)) {
    if (!key || !entry.sealed || !vaultAllows(name)) continue;
    if (env[name]?.trim() && !fromVault.has(name)) continue; // 진짜 환경 변수가 이긴다
    const value = open(entry.sealed, key);
    if (value === null) continue;
    env[name] = value;
    fromVault.add(name);
    seen.add(name);
  }
  // 금고에서 지운 키는 내린다.
  for (const name of [...fromVault]) {
    if (!seen.has(name)) {
      delete env[name];
      fromVault.delete(name);
    }
  }
  loadedAt = Date.now();
}

/** 금고 값을 process.env에 얹는다. 30초 안에 다시 부르면 아무것도 안 한다(force면 바로). */
export async function applyVault(options: { force?: boolean; env?: Record<string, string | undefined> } = {}): Promise<void> {
  const env = options.env ?? process.env;
  if (!options.force && Date.now() - loadedAt < REFRESH_MS) return;
  if (!loading) {
    loading = load(env)
      .catch((error) => console.warn("[keyVault] 금고를 못 읽음", error))
      .finally(() => {
        loading = null;
      });
  }
  await loading;
}

/* ── 키 시트가 쓰는 것 ───────────────────────────── */

/** 이 키가 지금 어디서 오나(값은 안 돌려줌). */
export async function keyStates(names: readonly string[], env: Record<string, string | undefined> = process.env): Promise<Record<string, KeyState>> {
  const vault = await readVault();
  const out: Record<string, KeyState> = {};
  for (const name of names) {
    const entry = vault[name];
    const realEnv = Boolean(env[name]?.trim()) && !fromVault.has(name);
    if (realEnv) out[name] = { source: "env", check: entry?.check };
    else if (entry?.sealed && vaultReady(env)) out[name] = { source: "vault", savedAt: entry.at, check: entry.check };
    else out[name] = { source: "missing" };
  }
  return out;
}

export type VaultSave = { ok: true } | { ok: false; error: "KEYS_SECRET_MISSING" | "NOT_ALLOWED" | "EMPTY" };

/** 금고에 넣기. check는 넣기 전에 해 본 확인 결과(있으면 같이 남김). 넣은 뒤 이 인스턴스에 바로 얹는다. */
export async function saveVaultKey(name: string, value: string, check?: KeyCheckResult, env: Record<string, string | undefined> = process.env, now = Date.now()): Promise<VaultSave> {
  if (!vaultAllows(name)) return { ok: false, error: "NOT_ALLOWED" };
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 4000) return { ok: false, error: "EMPTY" };
  const key = cipherKey(env);
  if (!key) return { ok: false, error: "KEYS_SECRET_MISSING" };
  const vault = await readVault();
  vault[name] = { sealed: seal(trimmed, key), at: now, ...(check ? { check } : {}) };
  await kvSetJson(VAULT_KEY, vault);
  await applyVault({ force: true, env });
  return { ok: true };
}

/** 확인 결과만 고쳐 적기(값은 그대로). 금고에 없는 키(환경 변수로 넣은 키)도 결과는 남긴다. */
export async function noteKeyCheck(name: string, check: KeyCheckResult): Promise<void> {
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(name)) return;
  const vault = await readVault();
  const entry = vault[name];
  if (entry) vault[name] = { ...entry, check };
  else vault[name] = { sealed: "", at: 0, check };
  await kvSetJson(VAULT_KEY, vault);
}

export async function removeVaultKey(name: string, env: Record<string, string | undefined> = process.env): Promise<void> {
  const vault = await readVault();
  if (!(name in vault)) return;
  delete vault[name];
  await kvSetJson(VAULT_KEY, vault);
  await applyVault({ force: true, env });
}

/**
 * 금고 밖에서 쓰는 봉인 — 같은 열쇠(KEYS_SECRET)로 값 하나를 암호화해 다른 저장 키에 둘 때(프로젝트 방 키 패널의 연결 토큰 등).
 * 열쇠가 없으면 null(받지 않는다).
 */
export function sealValue(value: string, env: Record<string, string | undefined> = process.env): string | null {
  const key = cipherKey(env);
  return key ? seal(value, key) : null;
}

export function openValue(sealed: string, env: Record<string, string | undefined> = process.env): string | null {
  const key = cipherKey(env);
  return key ? open(sealed, key) : null;
}

/** 테스트용: 이 인스턴스의 얹은 기록을 비운다. */
export function resetVaultCacheForTest() {
  fromVault.clear();
  loadedAt = 0;
}
