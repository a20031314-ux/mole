import { createHash, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { kvDelete, kvGetJson, kvGetJsonMany, kvIncrBy, kvSetJson } from "./kv.ts";
import { readAccount, writeAccount, type AccountRecord } from "./accountStore.ts";
import type { PasskeyInfo } from "../account/shared.ts";

/**
 * 패스키(WebAuthn) — 지문·얼굴·패턴·PIN으로 로그인. 비밀번호도 서버 금고도 없다:
 * 기기(또는 Google·Apple 비밀번호 관리자)가 비밀 열쇠를 갖고, 서버는 공개 열쇠만 둔다.
 *
 *   account:v1:pk:<자격 id>     공개 열쇠·카운터·전송 방식·계정·이름·시각
 *   account:v1:pks:<계정>       이 계정의 자격 id 목록(최대 MAX_PASSKEYS)
 *   account:v1:pkreg:<계정>     등록 도전값, 5분
 *   account:v1:pkauth:<도전 id> 로그인 도전값, 5분(한 번 쓰면 지움)
 *   account:v1:pkip:<IP 해시>:<시> 로그인 도전 수, 한 시간 120번
 *
 * 로그인은 "아이디를 묻지 않는" 방식(discoverable credential): 기기가 이 사이트의 패스키를 골라 보여 준다.
 *
 * RP ID(패스키가 묶이는 도메인): 환경 변수 PASSKEY_RP_ID, 없으면 요청이 들어온 호스트.
 * 받는 출처(origin): RP ID 안의 https 주소(로컬은 http://localhost), PASSKEY_ORIGINS, 안드로이드 앱(ANDROID_CERT_SHA256).
 */

export const MAX_PASSKEYS = 10;
const CHALLENGE_TTL = 5 * 60;
const LOGIN_CHALLENGES_PER_HOUR = 120;

type StoredPasskey = {
  accountId: string;
  /** base64url 공개 열쇠(COSE). */
  publicKey: string;
  counter: number;
  transports: AuthenticatorTransportFuture[];
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

const pkKey = (credentialId: string) => `account:v1:pk:${credentialId}`;
const listKey = (accountId: string) => `account:v1:pks:${accountId}`;
const regKey = (accountId: string) => `account:v1:pkreg:${accountId}`;
const authKey = (challengeId: string) => `account:v1:pkauth:${challengeId}`;
const ipKey = (ip: string) => `account:v1:pkip:${createHash("sha256").update(ip).digest("hex").slice(0, 16)}:${Math.floor(Date.now() / 3_600_000)}`;

/** 요청 쪽 정보 — 라우트가 NextRequest에서 뽑아 넘긴다(여기는 Next를 모른다 → 테스트가 쉽다). */
export type PasskeyContext = {
  /** 요청이 들어온 호스트(포트 없이). */
  host: string;
  /** 요청의 Origin 헤더(없을 수 있음). */
  origin: string | null;
  /** 기기 이름을 짐작할 User-Agent. */
  userAgent: string;
  ip: string;
};

export function rpIdFor(context: PasskeyContext): string {
  return (process.env.PASSKEY_RP_ID ?? "").trim().toLowerCase() || context.host.toLowerCase();
}

/** "AB:CD:…"(SHA-256 인증서 지문, 쉼표로 여러 개) → 바이트 목록. */
export function androidCertFingerprints(): string[] {
  return (process.env.ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));
}

/** 안드로이드 앱(Credential Manager)이 보내는 출처: android:apk-key-hash:<지문 base64url>. */
export function androidOrigins(): string[] {
  return androidCertFingerprints().map(
    (hex) => `android:apk-key-hash:${Buffer.from(hex.replace(/:/g, ""), "hex").toString("base64url")}`,
  );
}

export function expectedOrigins(context: PasskeyContext, rpId: string = rpIdFor(context)): string[] {
  const origins = new Set<string>([`https://${rpId}`]);
  for (const value of (process.env.PASSKEY_ORIGINS ?? "").split(",")) {
    const origin = value.trim().replace(/\/+$/, "");
    if (origin) origins.add(origin);
  }
  // 하위 도메인(가게 주소)·로컬 개발: 요청의 출처가 RP ID 안이면 받는다 — 다른 사이트는 브라우저가 이 RP ID로 서명해 주지 않는다.
  if (context.origin) {
    try {
      const url = new URL(context.origin);
      const inside = url.hostname === rpId || url.hostname.endsWith(`.${rpId}`);
      const secure = url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost");
      if (inside && secure) origins.add(url.origin);
    } catch {
      // 깨진 Origin 헤더는 무시.
    }
  }
  for (const origin of androidOrigins()) origins.add(origin);
  return [...origins];
}

/** User-Agent로 기기 이름을 짐작한다("Android · Chrome", "iPhone · Safari" …). 목록에서 구별하는 데만 쓴다. */
export function deviceName(userAgent: string): string {
  const ua = userAgent || "";
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X|Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /CrOS/.test(ua)
              ? "Chromebook"
              : /Linux/.test(ua)
                ? "Linux"
                : "";
  const browser = /SamsungBrowser/.test(ua)
    ? "Samsung Internet"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : /wv\)|Capacitor/.test(ua)
              ? "앱"
              : "";
  return [os, browser].filter(Boolean).join(" · ") || "기기";
}

function appName(): string {
  return (process.env.APP_NAME ?? "").trim() || "app";
}

async function storedFor(accountId: string): Promise<{ ids: string[]; rows: (StoredPasskey | null)[] }> {
  const ids = (await kvGetJson<string[]>(listKey(accountId))) ?? [];
  const rows = ids.length ? await kvGetJsonMany<StoredPasskey>(ids.map(pkKey)) : [];
  return { ids, rows };
}

export async function listPasskeys(accountId: string): Promise<PasskeyInfo[]> {
  const { ids, rows } = await storedFor(accountId);
  return ids.flatMap((id, i) => {
    const row = rows[i];
    if (!row || row.accountId !== accountId) return [];
    return [{ id, name: row.name, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt }];
  });
}

// ── 등록(로그인한 계정에 기기 더하기) ─────────────────────────

export async function registrationOptions(
  account: AccountRecord,
  context: PasskeyContext,
): Promise<PublicKeyCredentialCreationOptionsJSON | { error: "TOO_MANY" }> {
  const { ids, rows } = await storedFor(account.id);
  if (ids.length >= MAX_PASSKEYS) return { error: "TOO_MANY" };
  const label = account.handle ? `@${account.handle}` : account.profile.nickname || account.username || account.id;
  const options = await generateRegistrationOptions({
    rpName: appName(),
    rpID: rpIdFor(context),
    userName: label,
    userDisplayName: account.profile.nickname || label,
    // 패스키의 사용자 id = 계정 id(바이트). 같은 계정의 다른 기기 패스키도 같은 id.
    userID: new Uint8Array(Buffer.from(account.id, "utf8")),
    attestationType: "none",
    excludeCredentials: ids.flatMap((id, i) => (rows[i] ? [{ id, transports: rows[i]!.transports }] : [])),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  await kvSetJson(regKey(account.id), { challenge: options.challenge }, CHALLENGE_TTL);
  return options;
}

export type RegisterResult = { account: AccountRecord; passkeys: PasskeyInfo[] } | { error: "PASSKEY_EXPIRED" | "PASSKEY_INVALID" | "TOO_MANY" };

export async function registerPasskey(
  account: AccountRecord,
  response: RegistrationResponseJSON,
  context: PasskeyContext,
  now: Date = new Date(),
): Promise<RegisterResult> {
  const pending = await kvGetJson<{ challenge: string }>(regKey(account.id));
  if (!pending) return { error: "PASSKEY_EXPIRED" };
  await kvDelete([regKey(account.id)]);
  const rpId = rpIdFor(context);
  let verified;
  try {
    verified = await verifyRegistrationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: expectedOrigins(context, rpId),
      expectedRPID: rpId,
      requireUserVerification: false,
    });
  } catch (error) {
    console.warn("[passkey] register verify failed", error);
    return { error: "PASSKEY_INVALID" };
  }
  if (!verified.verified || !verified.registrationInfo) return { error: "PASSKEY_INVALID" };
  const { credential } = verified.registrationInfo;
  const ids = (await kvGetJson<string[]>(listKey(account.id))) ?? [];
  if (!ids.includes(credential.id) && ids.length >= MAX_PASSKEYS) return { error: "TOO_MANY" };
  const row: StoredPasskey = {
    accountId: account.id,
    publicKey: Buffer.from(credential.publicKey).toString("base64url"),
    counter: credential.counter,
    transports: credential.transports ?? [],
    name: deviceName(context.userAgent),
    createdAt: now.toISOString(),
    lastUsedAt: null,
  };
  await kvSetJson(pkKey(credential.id), row);
  const next = ids.includes(credential.id) ? ids : [...ids, credential.id];
  await kvSetJson(listKey(account.id), next);
  const updated = { ...account, passkeys: next.length };
  await writeAccount(updated);
  return { account: updated, passkeys: await listPasskeys(account.id) };
}

// ── 로그인 ────────────────────────────────────────────────────

export async function loginOptions(
  context: PasskeyContext,
): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON } | { error: "TOO_MANY_TRIES" }> {
  if ((await kvIncrBy(ipKey(context.ip), 1, 2 * 60 * 60)) > LOGIN_CHALLENGES_PER_HOUR) return { error: "TOO_MANY_TRIES" };
  const options = await generateAuthenticationOptions({ rpID: rpIdFor(context), userVerification: "preferred" });
  const challengeId = randomBytes(16).toString("base64url");
  await kvSetJson(authKey(challengeId), { challenge: options.challenge }, CHALLENGE_TTL);
  return { challengeId, options };
}

export type PasskeyLogin = { account: AccountRecord } | { error: "PASSKEY_EXPIRED" | "PASSKEY_UNKNOWN" | "PASSKEY_INVALID" };

export async function loginWithPasskey(
  challengeId: string,
  response: AuthenticationResponseJSON,
  context: PasskeyContext,
  now: Date = new Date(),
): Promise<PasskeyLogin> {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(challengeId)) return { error: "PASSKEY_EXPIRED" };
  const pending = await kvGetJson<{ challenge: string }>(authKey(challengeId));
  if (!pending) return { error: "PASSKEY_EXPIRED" };
  await kvDelete([authKey(challengeId)]);
  if (typeof response?.id !== "string" || response.id.length > 1024) return { error: "PASSKEY_INVALID" };
  const row = await kvGetJson<StoredPasskey>(pkKey(response.id));
  // 지운 패스키(또는 지운 계정)는 기기에 남아 있어도 모른다고 답한다 — 화면이 "이 기기에서 지운 패스키" 안내를 띄운다.
  const account = row ? await readAccount(row.accountId) : null;
  if (!row || !account) return { error: "PASSKEY_UNKNOWN" };
  const rpId = rpIdFor(context);
  let verified;
  try {
    verified = await verifyAuthenticationResponse({
      response,
      expectedChallenge: pending.challenge,
      expectedOrigin: expectedOrigins(context, rpId),
      expectedRPID: rpId,
      credential: {
        id: response.id,
        publicKey: new Uint8Array(Buffer.from(row.publicKey, "base64url")),
        counter: row.counter,
        transports: row.transports,
      },
      requireUserVerification: false,
    });
  } catch (error) {
    console.warn("[passkey] login verify failed", error);
    return { error: "PASSKEY_INVALID" };
  }
  if (!verified.verified) return { error: "PASSKEY_INVALID" };
  await kvSetJson(pkKey(response.id), { ...row, counter: verified.authenticationInfo.newCounter, lastUsedAt: now.toISOString() });
  return { account };
}

// ── 지우기 ────────────────────────────────────────────────────

export async function deletePasskey(account: AccountRecord, credentialId: string): Promise<{ account: AccountRecord; passkeys: PasskeyInfo[] }> {
  const ids = (await kvGetJson<string[]>(listKey(account.id))) ?? [];
  if (!ids.includes(credentialId)) return { account, passkeys: await listPasskeys(account.id) };
  const row = await kvGetJson<StoredPasskey>(pkKey(credentialId));
  if (row?.accountId === account.id) await kvDelete([pkKey(credentialId)]);
  const next = ids.filter((id) => id !== credentialId);
  await kvSetJson(listKey(account.id), next);
  const updated = { ...account, passkeys: next.length };
  await writeAccount(updated);
  return { account: updated, passkeys: await listPasskeys(account.id) };
}

/** 계정 삭제 때(accountStore.deleteAccount). */
export async function forgetPasskeys(accountId: string): Promise<void> {
  const ids = (await kvGetJson<string[]>(listKey(accountId))) ?? [];
  await kvDelete([...ids.map(pkKey), listKey(accountId), regKey(accountId)]);
}
