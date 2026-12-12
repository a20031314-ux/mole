import type { ProfileFacts, ProfileShow } from "./profileFacts";
import { Capacitor } from "@capacitor/core";
import { apiUrl } from "../apiBase.ts";
import { authHeaders } from "../api.ts";
import { clearSession, readAuthToken, saveAccount, saveSession } from "./session";
import type { AuthConfig, LoginResult, OAuthProvider, OAuthReturn, PasskeyInfo, PublicAccount } from "./shared";

/**
 * 앱 쪽 로그인·프로필 요청. 화면은 components/account/.
 *
 * 원본(english-chat-mvp `lib/account/client.ts`)에서 결제(RevenueCat) 연결만 뺐다.
 * 로그인에 성공하면: 토큰 저장 → 앱을 다시 연다(모든 화면이 계정 기록으로 다시 그림).
 */

export type AccountError =
  | "INVALID_EMAIL"
  | "RATE_LIMITED"
  | "SEND_FAILED"
  | "WRONG_CODE"
  | "CODE_EXPIRED"
  | "TOO_MANY_TRIES"
  | "GOOGLE_CANCELLED"
  | "GOOGLE_FAILED"
  | "PHOTO_INVALID"
  | "USERNAME_INVALID"
  | "USERNAME_TAKEN"
  | "PASSWORD_WEAK"
  | "WRONG_PASSWORD"
  | "SIGNED_OUT"
  | "HANDLE_INVALID"
  | "HANDLE_TAKEN"
  | "PASSKEY_CANCELLED"
  | "PASSKEY_FAILED"
  | "PASSKEY_UNKNOWN"
  | "PASSKEY_UNSUPPORTED"
  | "RECOVERY_WRONG"
  | "OAUTH_FAILED"
  | "LINKED_ELSEWHERE"
  | "TOO_MANY"
  | "BAD_BIRTH"
  | "NETWORK";

export class AccountRequestError extends Error {
  /** detail: 화면 아래 작게 보여 줄 원인(Google 로그인 실패를 기기에서 가려내려고). */
  constructor(readonly code: AccountError, readonly detail = "") {
    super(code);
  }
}

async function call<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method: init?.method ?? (init?.body === undefined ? "GET" : "POST"),
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new AccountRequestError("NETWORK");
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    const code = data.error;
    if (code === "ACCOUNT_GONE" || code === "SIGNED_OUT") throw new AccountRequestError("SIGNED_OUT");
    if (code === "GOOGLE_INVALID" || code === "GOOGLE_DISABLED") throw new AccountRequestError("GOOGLE_FAILED", `server ${code}`);
    const known: AccountError[] = [
      "INVALID_EMAIL", "RATE_LIMITED", "SEND_FAILED", "WRONG_CODE", "CODE_EXPIRED", "TOO_MANY_TRIES", "PHOTO_INVALID",
      "USERNAME_INVALID", "USERNAME_TAKEN", "PASSWORD_WEAK", "WRONG_PASSWORD",
      "HANDLE_INVALID", "HANDLE_TAKEN", "PASSKEY_UNKNOWN", "RECOVERY_WRONG", "TOO_MANY", "BAD_BIRTH",
    ];
    if (code === "PASSKEY_INVALID" || code === "PASSKEY_EXPIRED") throw new AccountRequestError("PASSKEY_FAILED", `server ${code}`);
    if (code === "OAUTH_DISABLED" || code === "TICKET_EXPIRED") throw new AccountRequestError("OAUTH_FAILED", `server ${code}`);
    throw new AccountRequestError(known.includes(code as AccountError) ? (code as AccountError) : "NETWORK");
  }
  return data;
}

let configPromise: Promise<AuthConfig> | null = null;

/**
 * 서버가 켜 둔 로그인 방식. Google은 안드로이드 앱에서만 띄운다 — iOS는 Google을
 * 띄우면 Apple 로그인도 요구되므로 1차엔 아이디·비밀번호·이메일만(`lib/platform.ts`).
 */
export function fetchAuthConfig(): Promise<AuthConfig> {
  configPromise ??= call<AuthConfig>("/api/account/config")
    .then((config) => ({
      googleClientId: config.googleClientId,
      email: config.email,
      password: config.password === true,
      passkey: config.passkey === true,
      oauth: Array.isArray(config.oauth) ? config.oauth : [],
    }))
    .catch(() => {
      configPromise = null;
      return { googleClientId: null, email: false, password: false, passkey: false, oauth: [] };
    });
  return configPromise;
}

async function finishLogin(result: LoginResult): Promise<void> {
  saveSession(result.token, result.account);
  if (typeof window !== "undefined") window.location.reload();
}

export async function startEmailLogin(email: string, locale: string): Promise<void> {
  await call("/api/account/email/start", { body: { email, locale } });
}

export async function verifyEmailLogin(email: string, code: string): Promise<void> {
  await finishLogin(await call<LoginResult>("/api/account/email/verify", { body: { email, code } }));
}

export async function passwordSignup(username: string, password: string): Promise<void> {
  await finishLogin(await call<LoginResult>("/api/account/password/signup", { body: { username, password } }));
}

export async function passwordLogin(username: string, password: string): Promise<void> {
  await finishLogin(await call<LoginResult>("/api/account/password/login", { body: { username, password } }));
}

export async function changePassword(current: string, next: string): Promise<void> {
  await call("/api/account/password/change", { body: { current, next } });
}

let googleReady: Promise<void> | null = null;

export async function googleLogin(clientId: string): Promise<void> {
  const { SocialLogin } = await import("@capgo/capacitor-social-login");
  googleReady ??= SocialLogin.initialize({ google: { webClientId: clientId } }).catch((error) => {
    googleReady = null;
    throw error;
  });
  let idToken: string | null = null;
  try {
    await googleReady;
    // scopes를 넘기지 않는다: 플러그인은 email·profile·openid를 늘 요청하고, scopes를 주면
    // MainActivity를 바꾸지 않은 앱에선 "You CANNOT use scopes…"로 바로 거절한다(2.68·2.69에서 Google 로그인이 늘 실패한 원인).
    const response = await SocialLogin.login({ provider: "google", options: {} });
    const result = response.result as { idToken?: string | null };
    idToken = result.idToken ?? null;
  } catch (error) {
    const message = String((error as { message?: string })?.message ?? error).toLowerCase();
    if (message.includes("cancel")) throw new AccountRequestError("GOOGLE_CANCELLED");
    console.warn("[account] google login failed", error);
    throw new AccountRequestError("GOOGLE_FAILED", String((error as { message?: string })?.message ?? error).slice(0, 140));
  }
  if (!idToken) throw new AccountRequestError("GOOGLE_FAILED", "no idToken");
  await finishLogin(await call<LoginResult>("/api/account/google", { body: { idToken } }));
}

// ── 패스키(지문·얼굴·패턴·PIN) ─────────────────────────────
// 웹: 브라우저 WebAuthn(@simplewebauthn/browser). 앱: @capgo/capacitor-passkey(안드로이드 Credential Manager·iOS) —
// 앱은 사이트의 /.well-known/assetlinks.json(ANDROID_CERT_SHA256)이 있어야 같은 패스키를 쓴다.

function passkeyError(error: unknown): AccountRequestError {
  const name = String((error as { name?: string })?.name ?? "");
  const message = String((error as { message?: string })?.message ?? error);
  if (name === "NotAllowedError" || name === "AbortError" || /cancel/i.test(message)) return new AccountRequestError("PASSKEY_CANCELLED");
  if (name === "InvalidStateError") return new AccountRequestError("PASSKEY_FAILED", "already registered");
  return new AccountRequestError("PASSKEY_FAILED", message.slice(0, 140));
}

/** 이 기기에서 패스키를 쓸 수 있는지. */
export async function passkeySupported(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    if (Capacitor.isNativePlatform()) {
      const { CapacitorPasskey } = await import("@capgo/capacitor-passkey");
      return (await CapacitorPasskey.isSupported()).available;
    }
    const { browserSupportsWebAuthn } = await import("@simplewebauthn/browser");
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
}

async function createPasskey(options: unknown): Promise<unknown> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { CapacitorPasskey } = await import("@capgo/capacitor-passkey");
      return await CapacitorPasskey.createCredential({ publicKey: options as never });
    }
    const { startRegistration } = await import("@simplewebauthn/browser");
    return await startRegistration({ optionsJSON: options as never });
  } catch (error) {
    throw passkeyError(error);
  }
}

async function getPasskey(options: unknown): Promise<unknown> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { CapacitorPasskey } = await import("@capgo/capacitor-passkey");
      return await CapacitorPasskey.getCredential({ publicKey: options as never });
    }
    const { startAuthentication } = await import("@simplewebauthn/browser");
    return await startAuthentication({ optionsJSON: options as never });
  } catch (error) {
    throw passkeyError(error);
  }
}

/** 패스키로 로그인(아이디를 묻지 않음 — 기기가 이 사이트의 패스키를 보여 준다). */
export async function passkeyLogin(): Promise<void> {
  const { challengeId, options } = await call<{ challengeId: string; options: unknown }>("/api/account/passkey", { body: { action: "login-options" } });
  const response = await getPasskey(options);
  await finishLogin(await call<LoginResult>("/api/account/passkey", { body: { action: "login", challengeId, response } }));
}

/** 로그인한 계정에 이 기기의 패스키를 더한다. */
export async function registerPasskey(): Promise<PasskeyInfo[]> {
  const { options } = await call<{ options: unknown }>("/api/account/passkey", { body: { action: "register-options" } });
  const response = await createPasskey(options);
  const result = await call<{ account: PublicAccount; passkeys: PasskeyInfo[] }>("/api/account/passkey", { body: { action: "register", response } });
  saveAccount(result.account);
  return result.passkeys;
}

export async function listPasskeys(): Promise<PasskeyInfo[]> {
  return (await call<{ passkeys: PasskeyInfo[] }>("/api/account/passkey", { body: { action: "list" } })).passkeys;
}

export async function deletePasskey(id: string): Promise<PasskeyInfo[]> {
  const result = await call<{ account: PublicAccount; passkeys: PasskeyInfo[] }>("/api/account/passkey", { body: { action: "delete", id } });
  saveAccount(result.account);
  return result.passkeys;
}

// ── 프로필 아이디(@핸들) ────────────────────────────────────

export type HandleCheck = { handle: string | null; available: boolean; suggestions: string[] };

export async function checkHandle(handle: string): Promise<HandleCheck> {
  return call<HandleCheck>(`/api/account/handle?h=${encodeURIComponent(handle)}`);
}

export async function saveHandle(handle: string): Promise<PublicAccount> {
  const { account } = await call<{ account: PublicAccount }>("/api/account/handle", { body: { handle } });
  saveAccount(account);
  return account;
}

export type HandleCard = { id: string; handle: string; nickname: string; bio: string; photo: string | null };

/** 프로필 주소 /@핸들의 공개 카드. 없거나 숨긴 사람이면 null. */
export async function lookupHandle(handle: string): Promise<HandleCard | null> {
  try {
    return (await call<{ card: HandleCard }>(`/api/account/handle?card=1&h=${encodeURIComponent(handle)}`)).card;
  } catch (error) {
    if (error instanceof AccountRequestError && error.code === "NETWORK") return null;
    throw error;
  }
}

// ── 생일(본인만 보임) ──────────────────────────────────────

/** 생일 저장. monthDay는 "MMDD". 둘 다 null이면 지움. */
export async function saveBirth(year: number | null, monthDay: string | null): Promise<PublicAccount> {
  const { account } = await call<{ account: PublicAccount }>("/api/account/birth", { body: { year, monthDay } });
  saveAccount(account);
  return account;
}

// ── 복구 코드 ───────────────────────────────────────────────

/** 새 복구 코드("K7QM 2XRP 94DA") — 원문은 이때 한 번만 받는다. 예전 코드는 못 쓰게 된다. */
export async function createRecoveryCode(): Promise<string> {
  const { account, code } = await call<{ account: PublicAccount; code: string }>("/api/account/recovery", { body: { action: "create" } });
  saveAccount(account);
  return code;
}

/** 복구 코드로 로그인. 쓴 코드는 사라진다 — 들어간 뒤 새 코드를 만들게 한다. */
export async function recoveryLogin(code: string): Promise<void> {
  await finishLogin(await call<LoginResult>("/api/account/recovery", { body: { action: "login", code } }));
}

// ── 바깥 로그인(Apple·카카오·GitHub, 웹) ─────────────────────

/** 그쪽 로그인 화면으로 옮겨 간다. link면 지금 계정에 잇는다(예비 로그인). 돌아오면 refreshAccount가 마무리. */
export async function startOAuth(provider: OAuthProvider, link = false): Promise<void> {
  const back = typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`;
  const { url } = await call<{ url: string }>("/api/account/oauth", { body: { action: "start", provider, link, back } });
  window.location.assign(url);
}

export async function unlinkOAuth(provider: OAuthProvider): Promise<PublicAccount> {
  const { account } = await call<{ account: PublicAccount }>("/api/account/oauth", { body: { action: "unlink", provider } });
  saveAccount(account);
  return account;
}

let oauthReturn: OAuthReturn | null = null;

/** 바깥 로그인에서 돌아온 결과(오류·연결됨)를 한 번 읽는다. 로그인 성공은 그냥 로그인된 상태로 보인다. */
export function takeOAuthReturn(): OAuthReturn | null {
  const value = oauthReturn;
  oauthReturn = null;
  return value;
}

/** 주소의 login_ticket·login_error·linked를 읽어 처리하고 주소에서 지운다. */
async function consumeOAuthReturn(): Promise<void> {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const ticket = url.searchParams.get("login_ticket");
  const error = url.searchParams.get("login_error");
  const linked = url.searchParams.get("linked");
  if (!ticket && !error && !linked) return;
  for (const key of ["login_ticket", "login_error", "linked"]) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, "", url.toString());
  if (error) oauthReturn = { kind: "error", code: error };
  if (linked === "apple" || linked === "kakao" || linked === "github") oauthReturn = { kind: "linked", provider: linked };
  if (ticket) {
    try {
      const result = await call<LoginResult>("/api/account/oauth", { body: { action: "finish", ticket } });
      saveSession(result.token, result.account);
    } catch (caught) {
      oauthReturn = { kind: "error", code: caught instanceof AccountRequestError ? caught.code : "OAUTH_FAILED" };
    }
  }
}

/** 앱을 열 때 계정을 새로 받는다. 계정이 지워졌으면 로그아웃 상태로. 바깥 로그인에서 돌아왔으면 먼저 마무리. */
export async function refreshAccount(): Promise<PublicAccount | null> {
  await consumeOAuthReturn();
  if (!readAuthToken()) return null;
  try {
    const { account } = await call<{ account: PublicAccount }>("/api/account/me");
    saveAccount(account);
    return account;
  } catch (error) {
    if (error instanceof AccountRequestError && error.code === "SIGNED_OUT") {
      clearSession();
    }
    return null;
  }
}

export async function saveProfile(next: {
  nickname: string;
  bio: string;
  photo?: string | null;
  hidden?: boolean;
  readReceipts?: boolean;
  /** 나에 대한 사실·프로필에 보일 칸(account/profileFacts.ts). 안 보내면 서버 값 그대로. */
  facts?: ProfileFacts;
  show?: Partial<ProfileShow>;
}): Promise<PublicAccount> {
  const { account } = await call<{ account: PublicAccount }>("/api/account/profile", { body: next });
  saveAccount(account);
  return account;
}

async function signOutHere(): Promise<void> {
  clearSession();
  if (Capacitor.isNativePlatform()) {
    try {
      const { SocialLogin } = await import("@capgo/capacitor-social-login");
      if (googleReady) await SocialLogin.logout({ provider: "google" });
    } catch {
      // Google 쪽 로그아웃이 안 돼도 앱 로그아웃은 끝났다.
    }
  }
  if (typeof window !== "undefined") window.location.reload();
}

export async function logout(): Promise<void> {
  await signOutHere();
}

export async function deleteAccount(): Promise<void> {
  await call("/api/account/delete", { body: {} });
  await signOutHere();
}
