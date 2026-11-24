import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvSetJson } from "./kv.ts";
import { DEFAULT_TENANT } from "./tenant.ts";
import { cleanCurrency, DEFAULT_CURRENCY, type PayCurrency } from "../money.ts";
import { fetchCheckoutSession, refundStripePayment } from "./stripePay.ts";

/**
 * 회원 결제 — **가게(구매자) 명의 PG**로 회원이 가게에 돈을 낸다. 결제사는 가게마다 하나:
 *   포트원 V2 일반 결제(한국 가게, 원) 또는 Stripe Checkout(해외 가게, stripePay.ts — 통화는 가게가 고름).
 * 사장님 월 요금(billing.ts, 운영자 PG `PORTONE_API_SECRET`)과 섞지 않는다.
 *
 * 가게마다 PG 키를 고르는 순서
 *  1. 운영자가 /ops에서 넣은 가게 키 `paykeys:v1:<가게>` — 포트원 { storeId, channelKey, 비밀 키(암호화) }
 *     또는 Stripe { provider: "stripe", 비밀 키(암호화), 웹훅 서명 비밀 값(암호화, 없어도 됨), 통화, test/live }.
 *     비밀 키는 환경 변수 `PAY_KEYS_SECRET`(32자 이상)으로 AES-256-GCM 암호화해 둔다. 화면·응답에는 절대 안 나감.
 *  2. 없으면 환경 변수 `PAY_PORTONE_API_SECRET`·`NEXT_PUBLIC_PAY_PORTONE_STORE_ID`·`NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY`
 *     — 납품형(구매자 서버에 구매자 PG)용. **여러 가게가 같이 쓰는 서버(구독형)에서는 기본 가게(main)에만** 쓴다
 *     (`PAY_ENV_ALL_TENANTS=1`이면 모든 가게 — 한 서버 = 한 가게 주인일 때만).
 *     포트원 환경 변수가 없으면 Stripe `PAY_STRIPE_SECRET_KEY`·`PAY_STRIPE_WEBHOOK_SECRET`(선택)·`PAY_STRIPE_CURRENCY`(기본 usd) — 같은 규칙.
 * 포트원은 채널 키를 테스트 채널로, Stripe는 테스트 키(sk_test_…)로 두면 돈이 나가지 않는다.
 */

export type PortoneKeys = { provider: "portone"; storeId: string; channelKey: string; secret: string; source: "tenant" | "env" };
export type StripeKeys = { provider: "stripe"; secret: string; webhookSecret: string; currency: PayCurrency; source: "tenant" | "env" };
export type PayKeys = PortoneKeys | StripeKeys;
export type PublicPayKeys = { storeId: string; channelKey: string };

/** 이 가게 청구에 쓸 통화. 키가 없으면 원. */
export function payCurrency(keys: PayKeys | null): string {
  return keys?.provider === "stripe" ? keys.currency : DEFAULT_CURRENCY;
}

/** 포트원 API 주소 — 로컬 확인용 가짜 서버를 쓸 때만 `PAY_PORTONE_API_BASE`로 바꾼다(운영에서는 비움). */
const portone = () => process.env.PAY_PORTONE_API_BASE?.trim() || "https://api.portone.io";
const keysKey = (tenant: string) => `paykeys:v1:${tenant}`;
type StoredPortone = { provider?: "portone"; storeId: string; channelKey: string; secret: string; at: number };
type StoredStripe = { provider: "stripe"; secret: string; webhookSecret: string; currency: PayCurrency; mode: "test" | "live"; at: number };
type Stored = StoredPortone | StoredStripe;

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
  let sealed = current && current.provider !== "stripe" ? current.secret : "";
  if (secret) {
    const next = sealSecret(secret);
    if (!next) return { ok: false, error: "PAY_KEYS_SECRET_MISSING" };
    sealed = next;
  }
  if (!sealed) return { ok: false, error: "BAD_KEYS" };
  await kvSetJson(keysKey(tenant), { provider: "portone", storeId, channelKey, secret: sealed, at: now } satisfies Stored);
  return { ok: true };
}

/**
 * 운영자: 가게 Stripe 키 넣기(가게 주인의 Stripe 대시보드 → 개발자 → API 키·웹훅).
 * secret·webhookSecret을 비우면 지금 값을 그대로 둔다. 웹훅 값은 없어도 된다(돌아온 주소·"결제 확인"으로 맞춤).
 * 포트원 키가 있던 가게면 포트원 키는 지워진다(가게마다 결제사 하나).
 */
export async function saveStripeKeys(tenant: string, input: { secret?: unknown; webhookSecret?: unknown; currency?: unknown }, now = Date.now()): Promise<SaveKeys> {
  const secret = clean(input.secret, 300);
  const webhookSecret = clean(input.webhookSecret, 300);
  const currency = cleanCurrency(input.currency);
  if (!currency) return { ok: false, error: "BAD_KEYS" };
  if (secret && !/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(secret)) return { ok: false, error: "BAD_KEYS" };
  if (webhookSecret && !/^whsec_[A-Za-z0-9]+$/.test(webhookSecret)) return { ok: false, error: "BAD_KEYS" };
  const current = await kvGetJson<Stored>(keysKey(tenant));
  const prev = current?.provider === "stripe" ? current : null;
  let sealed = prev?.secret ?? "";
  let mode = prev?.mode ?? "test";
  if (secret) {
    const next = sealSecret(secret);
    if (!next) return { ok: false, error: "PAY_KEYS_SECRET_MISSING" };
    sealed = next;
    mode = secret.includes("_live_") ? "live" : "test";
  }
  if (!sealed) return { ok: false, error: "BAD_KEYS" };
  let sealedHook = prev?.webhookSecret ?? "";
  if (webhookSecret) {
    const next = sealSecret(webhookSecret);
    if (!next) return { ok: false, error: "PAY_KEYS_SECRET_MISSING" };
    sealedHook = next;
  }
  await kvSetJson(keysKey(tenant), { provider: "stripe", secret: sealed, webhookSecret: sealedHook, currency, mode, at: now } satisfies Stored);
  return { ok: true };
}

export async function removePayKeys(tenant: string): Promise<void> {
  await kvDelete([keysKey(tenant)]);
}

export type PayKeysStatus =
  | { provider: "portone"; storeId: string; channelKey: string; hasSecret: boolean; at: number }
  | { provider: "stripe"; currency: PayCurrency; mode: "test" | "live"; hasSecret: boolean; hasWebhook: boolean; at: number }
  | null;

/** 운영자 화면에 보여 줄 것 — 비밀 키는 있는지만. */
export async function payKeysStatus(tenant: string): Promise<PayKeysStatus> {
  const stored = await kvGetJson<Stored>(keysKey(tenant));
  if (!stored) return null;
  if (stored.provider === "stripe") {
    return { provider: "stripe", currency: stored.currency, mode: stored.mode, hasSecret: Boolean(stored.secret), hasWebhook: Boolean(stored.webhookSecret), at: stored.at };
  }
  return { provider: "portone", storeId: stored.storeId, channelKey: stored.channelKey, hasSecret: Boolean(stored.secret), at: stored.at };
}

/** 이 가게가 쓸 PG 키. 없으면 null(결제 준비 안 됨). */
export async function payKeysFor(tenant: string, env: Record<string, string | undefined> = process.env): Promise<PayKeys | null> {
  const stored = await kvGetJson<Stored>(keysKey(tenant));
  if (stored?.provider === "stripe") {
    const secret = openSecret(stored.secret);
    const webhookSecret = stored.webhookSecret ? openSecret(stored.webhookSecret) : "";
    return secret && webhookSecret !== null ? { provider: "stripe", secret, webhookSecret, currency: stored.currency, source: "tenant" } : null;
  }
  if (stored) {
    const secret = openSecret(stored.secret);
    return secret ? { provider: "portone", storeId: stored.storeId, channelKey: stored.channelKey, secret, source: "tenant" } : null;
  }
  if (tenant !== DEFAULT_TENANT && env.PAY_ENV_ALL_TENANTS !== "1") return null;
  const secret = env.PAY_PORTONE_API_SECRET?.trim();
  const storeId = env.NEXT_PUBLIC_PAY_PORTONE_STORE_ID?.trim();
  const channelKey = env.NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY?.trim();
  if (secret && storeId && channelKey) return { provider: "portone", storeId, channelKey, secret, source: "env" };
  const stripeSecret = env.PAY_STRIPE_SECRET_KEY?.trim();
  const currency = cleanCurrency(env.PAY_STRIPE_CURRENCY?.trim() || "usd");
  if (stripeSecret && currency) return { provider: "stripe", secret: stripeSecret, webhookSecret: env.PAY_STRIPE_WEBHOOK_SECRET?.trim() ?? "", currency, source: "env" };
  return null;
}

type Fetcher = typeof fetch;

export type PortonePayment = { status: string; amount: number; currency: string; paidAt: string | null; method: string | null };

/** 포트원에서 결제 한 건 읽기(서버가 직접 확인 — 화면이 보낸 금액·상태는 믿지 않는다). */
export async function fetchPayment(keys: PortoneKeys, paymentId: string, fetcher: Fetcher = fetch): Promise<PortonePayment | null> {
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
export async function cancelPayment(keys: PortoneKeys, paymentId: string, reason: string, fetcher: Fetcher = fetch): Promise<{ ok: true } | { ok: false; message: string }> {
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

/** 결제사와 상관없이 한 모양으로: 결제 시도 하나의 상태. currency는 대문자. ref = 환불에 쓸 결제사 쪽 id. */
export type PaymentState = { status: string; amount: number; currency: string; paidAt: string | null; method: string | null; ref: string | null; invoice: string | null };

/** 결제 시도 읽기 — 포트원은 paymentId, Stripe는 Checkout Session id(cs_…). */
export async function readPayment(keys: PayKeys, attempt: string, fetcher: Fetcher = fetch): Promise<PaymentState | null> {
  if (keys.provider === "stripe") {
    const s = await fetchCheckoutSession(keys.secret, attempt, fetcher);
    return s ? { status: s.status, amount: s.amount, currency: s.currency, paidAt: null, method: s.method, ref: s.paymentIntent, invoice: s.invoice } : null;
  }
  const p = await fetchPayment(keys, attempt, fetcher);
  return p ? { ...p, ref: attempt, invoice: null } : null;
}

/** 전액 환불 — 포트원은 paymentId 취소, Stripe는 PaymentIntent 환불. */
export async function refundPayment(keys: PayKeys, ref: string, reason: string, fetcher: Fetcher = fetch): Promise<{ ok: true } | { ok: false; message: string }> {
  return keys.provider === "stripe" ? refundStripePayment(keys.secret, ref, reason, fetcher) : cancelPayment(keys, ref, reason, fetcher);
}
