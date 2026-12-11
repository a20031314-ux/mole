import { createPublicKey, randomBytes, verify as verifySignature, type JsonWebKey } from "node:crypto";
import { kvDelete, kvGetJson, kvSetJson } from "./kv.ts";
import { cleanBirth, type Birth, type OAuthProvider } from "../account/shared.ts";

/**
 * 바깥 로그인(웹): Apple · 카카오 · GitHub. 주소를 그쪽으로 옮겼다가 우리 콜백으로 돌아온다.
 *
 *   1. 앱이 POST /api/account/oauth {action:"start", provider, link?} → { url } 받아 그 주소로 이동
 *   2. 그쪽에서 로그인 → /api/account/oauth/<provider> (Apple은 form POST, 나머지는 GET)
 *   3. 콜백이 신원을 확인 → 계정을 찾거나 만들어 1회용 표(ticket)를 만들고 `/?login_ticket=…`로 돌려보냄
 *      (잇기(link)면 그 계정에 붙이고 `/?linked=<provider>`)
 *   4. 앱이 시작할 때 표를 로그인 토큰으로 바꾼다(account/client.ts refreshAccount)
 *
 *   account:v1:ostate:<state>  시작 정보(곳·잇기 계정·nonce·기록 id·돌아갈 경로), 10분, 한 번 쓰면 지움
 *   account:v1:ticket:<표>     1회용 로그인 표 → 계정 id, 2분
 *
 * 키(환경 변수)
 *   APPLE_CLIENT_ID     Apple Services ID(웹 로그인용 식별자). id_token만 확인하므로 비밀 키(.p8)는 필요 없다.
 *   KAKAO_REST_API_KEY  카카오 앱 REST API 키 (+ 선택 KAKAO_CLIENT_SECRET)
 *                       동의항목에 생일·출생 연도를 켜 두면 첫 로그인 때 함께 묻고, 받은 값으로 생일을 미리 채운다(scope를 따로 보내지 않음 — 콘솔 설정을 따름).
 *   GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET  GitHub OAuth App
 * 콜백 주소: <사이트>/api/account/oauth/<apple|kakao|github> — 각 콘솔에 그대로 등록.
 */

const STATE_TTL = 10 * 60;
const TICKET_TTL = 2 * 60;

const stateKey = (state: string) => `account:v1:ostate:${state}`;
const ticketKey = (ticket: string) => `account:v1:ticket:${ticket}`;

export function oauthEnabled(provider: OAuthProvider): boolean {
  if (provider === "apple") return Boolean((process.env.APPLE_CLIENT_ID ?? "").trim());
  if (provider === "kakao") return Boolean((process.env.KAKAO_REST_API_KEY ?? "").trim());
  return Boolean((process.env.GITHUB_CLIENT_ID ?? "").trim() && (process.env.GITHUB_CLIENT_SECRET ?? "").trim());
}

export function enabledProviders(): OAuthProvider[] {
  return (["apple", "kakao", "github"] as const).filter(oauthEnabled);
}

export function callbackUrl(siteOrigin: string, provider: OAuthProvider): string {
  return `${siteOrigin.replace(/\/+$/, "")}/api/account/oauth/${provider}`;
}

export type OAuthState = {
  provider: OAuthProvider;
  /** 잇기: 로그인한 계정 id. 로그인이면 null. */
  linkAccountId: string | null;
  nonce: string;
  /** 새 계정을 만들 때 쓸 이 기기의 기록 id(request.ts requestUserId). */
  dataUserId: string;
  /** 돌아갈 경로("/"로 시작하는 같은 사이트 경로만). */
  back: string;
};

/** 같은 사이트 경로만 — 바깥 주소로 돌려보내는 데 쓰이지 않게. */
export function safeBackPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 300) return "/";
  return value;
}

/** 시작: 상태를 저장하고 그쪽 로그인 주소를 만든다. */
export async function startOAuth(
  provider: OAuthProvider,
  siteOrigin: string,
  options: { linkAccountId: string | null; dataUserId: string; back: string },
): Promise<string> {
  const state = randomBytes(24).toString("base64url");
  const nonce = randomBytes(16).toString("base64url");
  const row: OAuthState = { provider, nonce, ...options, back: safeBackPath(options.back) };
  await kvSetJson(stateKey(state), row, STATE_TTL);
  const redirectUri = callbackUrl(siteOrigin, provider);
  if (provider === "apple") {
    return `https://appleid.apple.com/auth/authorize?${new URLSearchParams({
      client_id: (process.env.APPLE_CLIENT_ID ?? "").trim(),
      redirect_uri: redirectUri,
      response_type: "code id_token",
      response_mode: "form_post",
      scope: "name email",
      state,
      nonce,
    })}`;
  }
  if (provider === "kakao") {
    return `https://kauth.kakao.com/oauth/authorize?${new URLSearchParams({
      client_id: (process.env.KAKAO_REST_API_KEY ?? "").trim(),
      redirect_uri: redirectUri,
      response_type: "code",
      state,
    })}`;
  }
  return `https://github.com/login/oauth/authorize?${new URLSearchParams({
    client_id: (process.env.GITHUB_CLIENT_ID ?? "").trim(),
    redirect_uri: redirectUri,
    scope: "read:user",
    state,
    allow_signup: "true",
  })}`;
}

/** 콜백에서 상태를 꺼낸다(한 번만). 곳이 다르면 null. */
export async function takeOAuthState(state: unknown, provider: OAuthProvider): Promise<OAuthState | null> {
  if (typeof state !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(state)) return null;
  const row = await kvGetJson<OAuthState>(stateKey(state));
  if (!row) return null;
  await kvDelete([stateKey(state)]);
  return row.provider === provider ? row : null;
}

export type OAuthIdentity = { sub: string; email: string | null; name: string | null; label: string; birth?: Birth | null };

// ── Apple ─────────────────────────────────────────────────────

type AppleJwk = JsonWebKey & { kid?: string; alg?: string };
let appleKeys: { at: number; keys: AppleJwk[] } | null = null;

async function appleJwks(force = false): Promise<AppleJwk[]> {
  if (!force && appleKeys && Date.now() - appleKeys.at < 60 * 60 * 1000) return appleKeys.keys;
  const response = await fetch("https://appleid.apple.com/auth/keys", { cache: "no-store" });
  if (!response.ok) throw new Error(`apple keys ${response.status}`);
  const body = (await response.json()) as { keys?: AppleJwk[] };
  appleKeys = { at: Date.now(), keys: body.keys ?? [] };
  return appleKeys.keys;
}

type AppleClaims = { iss?: unknown; aud?: unknown; exp?: unknown; sub?: unknown; nonce?: unknown; email?: unknown; email_verified?: unknown };

/** id_token 확인(RS256 서명·발급자·대상·만료·nonce). 순수 부분은 checkAppleClaims로 따로 테스트. */
export function checkAppleClaims(claims: AppleClaims, clientId: string, nonce: string, nowSeconds = Math.floor(Date.now() / 1000)): { sub: string; email: string | null } | null {
  if (claims.iss !== "https://appleid.apple.com") return null;
  if (claims.aud !== clientId) return null;
  if (typeof claims.exp !== "number" || claims.exp < nowSeconds) return null;
  if (claims.nonce !== nonce) return null;
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 200) return null;
  const verified = claims.email_verified === true || claims.email_verified === "true";
  const email = verified && typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null;
  return { sub: claims.sub, email };
}

export async function verifyAppleIdToken(idToken: unknown, nonce: string): Promise<{ sub: string; email: string | null } | null> {
  if (typeof idToken !== "string" || idToken.length > 8000) return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { kid?: string; alg?: string };
    if (header.alg !== "RS256") return null;
    let jwk = (await appleJwks()).find((key) => key.kid === header.kid);
    if (!jwk) jwk = (await appleJwks(true)).find((key) => key.kid === header.kid);
    if (!jwk) return null;
    const ok = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${parts[0]}.${parts[1]}`),
      createPublicKey({ key: jwk, format: "jwk" }),
      Buffer.from(parts[2], "base64url"),
    );
    if (!ok) return null;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as AppleClaims;
    return checkAppleClaims(claims, (process.env.APPLE_CLIENT_ID ?? "").trim(), nonce);
  } catch (error) {
    console.warn("[oauth] apple id_token failed", error);
    return null;
  }
}

/** Apple은 이름을 처음 한 번만, form의 user(JSON)로 준다. */
export function appleName(user: unknown): string | null {
  if (typeof user !== "string" || user.length > 2000) return null;
  try {
    const parsed = JSON.parse(user) as { name?: { firstName?: string; lastName?: string } };
    const name = [parsed.name?.lastName, parsed.name?.firstName].filter((part) => typeof part === "string" && part.trim()).join("");
    return name || null;
  } catch {
    return null;
  }
}

// ── 카카오 ────────────────────────────────────────────────────

export async function kakaoIdentity(code: string, redirectUri: string): Promise<OAuthIdentity | null> {
  try {
    const form = new URLSearchParams({ grant_type: "authorization_code", client_id: (process.env.KAKAO_REST_API_KEY ?? "").trim(), redirect_uri: redirectUri, code });
    if ((process.env.KAKAO_CLIENT_SECRET ?? "").trim()) form.set("client_secret", (process.env.KAKAO_CLIENT_SECRET ?? "").trim());
    const tokenResponse = await fetch("https://kauth.kakao.com/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
      body: form,
      cache: "no-store",
    });
    const token = (await tokenResponse.json().catch(() => ({}))) as { access_token?: string };
    if (!tokenResponse.ok || !token.access_token) return null;
    const meResponse = await fetch("https://kapi.kakao.com/v2/user/me", { headers: { Authorization: `Bearer ${token.access_token}` }, cache: "no-store" });
    if (!meResponse.ok) return null;
    return readKakaoUser(await meResponse.json());
  } catch (error) {
    console.warn("[oauth] kakao failed", error);
    return null;
  }
}

type KakaoUser = {
  id?: unknown;
  kakao_account?: {
    email?: unknown;
    is_email_valid?: unknown;
    is_email_verified?: unknown;
    profile?: { nickname?: unknown };
    /** 동의항목 "생일"(MMDD)·"출생 연도"(YYYY, 비즈 앱만) — 콘솔에서 켜고 사람이 동의했을 때만 온다. */
    birthday?: unknown;
    birthday_type?: unknown;
    birthyear?: unknown;
  };
  properties?: { nickname?: unknown };
};

export function readKakaoUser(user: KakaoUser): OAuthIdentity | null {
  if ((typeof user.id !== "number" && typeof user.id !== "string") || !String(user.id)) return null;
  const account = user.kakao_account ?? {};
  const email = account.is_email_valid === true && account.is_email_verified === true && typeof account.email === "string" ? account.email.trim().toLowerCase() : null;
  const nickname = typeof account.profile?.nickname === "string" ? account.profile.nickname : typeof user.properties?.nickname === "string" ? user.properties.nickname : null;
  // 음력 생일은 양력으로 바꾸지 않고 버린다(해마다 날짜가 달라짐).
  const solar = account.birthday_type === undefined || account.birthday_type === "SOLAR";
  const birth = cleanBirth(account.birthyear, solar ? account.birthday : undefined);
  return { sub: String(user.id), email, name: nickname, label: nickname ?? "", birth };
}

// ── GitHub ────────────────────────────────────────────────────

export async function githubIdentity(code: string, redirectUri: string): Promise<OAuthIdentity | null> {
  try {
    const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: (process.env.GITHUB_CLIENT_ID ?? "").trim(), client_secret: (process.env.GITHUB_CLIENT_SECRET ?? "").trim(), code, redirect_uri: redirectUri }),
      cache: "no-store",
    });
    const token = (await tokenResponse.json().catch(() => ({}))) as { access_token?: string };
    if (!token.access_token) return null;
    const userResponse = await fetch("https://api.github.com/user", {
      headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/vnd.github+json", "User-Agent": "appgongbang-engine" },
      cache: "no-store",
    });
    if (!userResponse.ok) return null;
    const user = (await userResponse.json()) as { id?: unknown; login?: unknown; name?: unknown };
    if (typeof user.id !== "number" || typeof user.login !== "string") return null;
    // 이메일은 받지 않는다(read:user) — GitHub은 예비 로그인으로만, 이메일 계정과 합치지 않는다.
    return { sub: String(user.id), email: null, name: typeof user.name === "string" ? user.name : user.login, label: user.login };
  } catch (error) {
    console.warn("[oauth] github failed", error);
    return null;
  }
}

// ── 1회용 로그인 표 ───────────────────────────────────────────

export async function createTicket(accountId: string, created: boolean): Promise<string> {
  const ticket = randomBytes(24).toString("base64url");
  await kvSetJson(ticketKey(ticket), { accountId, created }, TICKET_TTL);
  return ticket;
}

export async function takeTicket(ticket: unknown): Promise<{ accountId: string; created: boolean } | null> {
  if (typeof ticket !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(ticket)) return null;
  const row = await kvGetJson<{ accountId: string; created: boolean }>(ticketKey(ticket));
  if (!row) return null;
  await kvDelete([ticketKey(ticket)]);
  return row;
}
