import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvSetJson } from "./kv.ts";
import { DEFAULT_TENANT } from "./tenant.ts";

/**
 * 회원 결제(포트원 V2 일반 결제) — **가게(구매자) 명의 PG**로 회원이 가게에 돈을 낸다.
 * 사장님 월 요금(billing.ts, 운영자 PG `PORTONE_API_SECRET`)과 섞지 않는다.
 *
 * 가게마다 PG 키를 고르는 순서
 *  1. 운영자가 /ops에서 넣은 가게 키 `paykeys:v1:<가게>` — { storeId, channelKey, 비밀 키(암호화) }.
 *     비밀 키는 환경 변수 `PAY_KEYS_SECRET`(32자 이상)으로 AES-256-GCM 암호화해 둔다. 화면·응답에는 절대 안 나감.
 *  2. 없으면 환경 변수 `PAY_PORTONE_API_SECRET`·`NEXT_PUBLIC_PAY_PORTONE_STORE_ID`·`NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY`
 *     — 납품형(구매자 서버에 구매자 PG)용. **여러 가게가 같이 쓰는 서버(구독형)에서는 기본 가게(main)에만** 쓴다
 *     (`PAY_ENV_ALL_TENANTS=1`이면 모든 가게 — 한 서버 = 한 가게 주인일 때만).
 * 채널 키를 테스트 채널로 두면 돈이 나가지 않는다.
 */

export type PayKeys = { storeId: string; channelKey: string; secret: string; source: "tenant" | "env" };
export type PublicPayKeys = { storeId: string; channelKey: string };

/** 포트원 API 주소 — 로컬 확인용 가짜 서버를 쓸 때만 `PAY_PORTONE_API_BASE`로 바꾼다(운영에서는 비움). */
const portone = () => process.env.PAY_PORTONE_API_BASE?.trim() || "https://api.portone.io";
const keysKey = (tenant: string) => `paykeys:v1:${tenant}`;
type Stored = { storeId: string; channelKey: string; secret: string; at: number };

function cipherKey(): Buffer | null {
  const raw = process.env.PAY_KEYS_SECRET?.trim() ?? "";
  return raw.length >= 32 ? createHash("sha256").update(raw).digest() : null;
}

export function sealSecret(secret: string): string | null {
  const key = cipherKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

export function openSecret(sealed: string): string | null {
  const key = cipherKey();
  const parts = sealed.split(".");
  if (!key || parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[3], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export type SaveKeys = { ok: true } | { ok: false; error: "BAD_KEYS" | "PAY_KEYS_SECRET_MISSING" };

/** 운영자: 가게 PG 키 넣기. secret을 비우면 지금 비밀 키를 그대로 둔다(공개 값만 바꿀 때). */
export async function savePayKeys(tenant: string, input: { storeId?: unknown; channelKey?: unknown; secret?: unknown }, now = Date.now()): Promise<SaveKeys> {
  const storeId = clean(input.storeId, 100);
  const channelKey = clean(input.channelKey, 100);
  const secret = clean(input.secret, 300);
  if (!/^store-[\w-]+$/.test(storeId) || !/^channel-key-[\w-]+$/.test(channelKey)) return { ok: false, error: "BAD_KEYS" };
  const current = await kvGetJson<Stored>(keysKey(tenant));
  let sealed = current?.secret ?? "";
  if (secret) {
    const next = sealSecret(secret);
    if (!next) return { ok: false, error: "PAY_KEYS_SECRET_MISSING" };
    sealed = next;
  }
  if (!sealed) return { ok: false, error: "BAD_KEYS" };
  await kvSetJson(keysKey(tenant), { storeId, channelKey, secret: sealed, at: now } satisfies Stored);
  return { ok: true };
}

export async function removePayKeys(tenant: string): Promise<void> {
  await kvDelete([keysKey(tenant)]);
}

/** 운영자 화면에 보여 줄 것 — 비밀 키는 있는지만. */
export async function payKeysStatus(tenant: string): Promise<{ storeId: string; channelKey: string; hasSecret: boolean; at: number } | null> {
  const stored = await kvGetJson<Stored>(keysKey(tenant));
  return stored ? { storeId: stored.storeId, channelKey: stored.channelKey, hasSecret: Boolean(stored.secret), at: stored.at } : null;
}

/** 이 가게가 쓸 PG 키. 없으면 null(결제 준비 안 됨). */
export async function payKeysFor(tenant: string, env: Record<string, string | undefined> = process.env): Promise<PayKeys | null> {
  const stored = await kvGetJson<Stored>(keysKey(tenant));
  if (stored) {
    const secret = openSecret(stored.secret);
    return secret ? { storeId: stored.storeId, channelKey: stored.channelKey, secret, source: "tenant" } : null;
  }
  const secret = env.PAY_PORTONE_API_SECRET?.trim();
  const storeId = env.NEXT_PUBLIC_PAY_PORTONE_STORE_ID?.trim();
  const channelKey = env.NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY?.trim();
  if (!secret || !storeId || !channelKey) return null;
  if (tenant !== DEFAULT_TENANT && env.PAY_ENV_ALL_TENANTS !== "1") return null;
  return { storeId, channelKey, secret, source: "env" };
}

type Fetcher = typeof fetch;

export type PortonePayment = { status: string; amount: number; currency: string; paidAt: string | null; method: string | null };

/** 포트원에서 결제 한 건 읽기(서버가 직접 확인 — 화면이 보낸 금액·상태는 믿지 않는다). */
export async function fetchPayment(keys: PayKeys, paymentId: string, fetcher: Fetcher = fetch): Promise<PortonePayment | null> {
  try {
    const response = await fetcher(`${portone()}/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `PortOne ${keys.secret}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      status?: string;
      amount?: { total?: number };
      currency?: string;
      paidAt?: string;
      method?: { type?: string; card?: { name?: string } };
    };
    return {
      status: data.status ?? "UNKNOWN",
      amount: Number(data.amount?.total ?? -1),
      currency: data.currency ?? "",
      paidAt: data.paidAt ?? null,
      method: data.method?.card?.name ?? data.method?.type ?? null,
    };
  } catch {
    return null;
  }
}

/** 전액 취소(환불). */
export async function cancelPayment(keys: PayKeys, paymentId: string, reason: string, fetcher: Fetcher = fetch): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await fetcher(`${portone()}/payments/${encodeURIComponent(paymentId)}/cancel`, {
      method: "POST",
      headers: { Authorization: `PortOne ${keys.secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.slice(0, 200) || "관리자 환불" }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => ({}))) as { message?: string; type?: string };
    return { ok: false, message: (data.message ?? data.type ?? `HTTP ${response.status}`).slice(0, 200) };
  } catch (error) {
    return { ok: false, message: String(error).slice(0, 200) };
  }
}
