import assert from "node:assert/strict";
import test from "node:test";
import { createHash, generateKeyPairSync, sign, type KeyObject } from "node:crypto";

delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.PASSKEY_RP_ID;
delete process.env.PASSKEY_ORIGINS;
delete process.env.ANDROID_CERT_SHA256;

const store = await import("./accountStore.ts");
const passkeys = await import("./passkeyStore.ts");
const oauth = await import("./oauthLogin.ts");
const shared = await import("../account/shared.ts");

const originalWarn = console.warn;
console.warn = () => {};
test.after(() => {
  console.warn = originalWarn;
});

let seq = 0;
async function newAccount() {
  const made = await store.createPasswordAccount(`tester${seq++}x`, "password123", "");
  assert.ok("account" in made);
  return made.account;
}

// ── 핸들 ─────────────────────────────────────────────────────

test("핸들: 모양 검사 — 소문자로, @ 떼고, 예약어·끝 점 거절", () => {
  assert.equal(shared.normalizeHandle("@SeoYeon"), "seoyeon");
  assert.equal(shared.normalizeHandle("seo.yeon_1"), "seo.yeon_1");
  assert.equal(shared.normalizeHandle("ab"), null);
  assert.equal(shared.normalizeHandle("_abc"), null);
  assert.equal(shared.normalizeHandle("abc."), null);
  assert.equal(shared.normalizeHandle("a..b"), null);
  assert.equal(shared.normalizeHandle("한글이름"), null);
  assert.equal(shared.isReservedHandle("admin"), true);
  assert.equal(shared.isReservedHandle("ad_min"), true);
  assert.equal(shared.isReservedHandle("seoyeon"), false);
});

test("핸들: 먼저 잡은 사람이 갖고, 바꾸면 옛 핸들이 풀리고, 계정을 지우면 풀린다", async () => {
  const a = await newAccount();
  const b = await newAccount();
  const first = await store.setHandle(a, "seoyeon");
  assert.ok("account" in first);
  assert.equal(await store.handleOwner("seoyeon"), a.id);
  assert.deepEqual(await store.setHandle(b, "seoyeon"), { error: "HANDLE_TAKEN" });
  assert.deepEqual(await store.setHandle(b, "admin"), { error: "HANDLE_INVALID" });
  const suggestions = await store.suggestHandles("seoyeon");
  assert.equal(suggestions.length, 2);
  for (const s of suggestions) assert.ok(s.startsWith("seoyeon") && shared.normalizeHandle(s) === s);

  const moved = await store.setHandle(first.account, "seoyeon_l");
  assert.ok("account" in moved);
  assert.equal(await store.handleOwner("seoyeon"), null);
  assert.equal(await store.findAccountId("@seoyeon_l"), a.id);
  assert.equal((await store.toPublic(moved.account)).handle, "seoyeon_l");

  await store.deleteAccount(moved.account);
  assert.equal(await store.handleOwner("seoyeon_l"), null);
});

// ── 복구 코드 ─────────────────────────────────────────────────

test("복구 코드: 12자, 띄어쓰기·소문자로 넣어도 되고, 한 번 쓰면 사라지고, 새로 만들면 예전 것은 못 씀", async () => {
  const a = await newAccount();
  const one = await store.createRecoveryCode(a);
  assert.match(one.code, /^[23456789A-HJ-NP-Z]{12}$/);
  const second = await store.createRecoveryCode(one.account);
  assert.equal(await store.redeemRecoveryCode(one.code), null);

  const typed = shared.formatRecoveryCode(second.code).toLowerCase();
  const normalized = shared.normalizeRecoveryCode(typed);
  assert.equal(normalized, second.code);
  const used = await store.redeemRecoveryCode(normalized!);
  assert.equal(used?.id, a.id);
  assert.equal(used?.recoveryAt, null);
  assert.equal(await store.redeemRecoveryCode(second.code), null);
  assert.equal(shared.normalizeRecoveryCode("0000 1111 OOOO"), null);
});

// ── 바깥 로그인 ───────────────────────────────────────────────

test("바깥 로그인: 같은 사람은 같은 계정, 확인된 이메일이면 이메일 계정과 잇고, 다른 계정에 붙은 것은 잇지 못함", async () => {
  const kakao = { kind: "kakao" as const, sub: "1001", email: null, name: "서연", label: "서연" };
  const first = await store.findOrCreateAccount(kakao, "");
  assert.equal(first.created, true);
  assert.equal(first.account.profile.nickname, "서연");
  const again = await store.findOrCreateAccount(kakao, "");
  assert.equal(again.account.id, first.account.id);
  assert.equal(again.created, false);
  assert.deepEqual((await store.toPublic(again.account)).links, { kakao: "서연" });

  const byEmail = await store.findOrCreateAccount({ kind: "email", email: "a@example.com" }, "");
  const apple = await store.findOrCreateAccount({ kind: "apple", sub: "apple.1", email: "a@example.com", name: null, label: "a@example.com" }, "");
  assert.equal(apple.account.id, byEmail.account.id);

  const other = await newAccount();
  assert.deepEqual(await store.linkProvider(other, "kakao", "1001", "서연"), { error: "LINKED_ELSEWHERE" });
  const linked = await store.linkProvider(other, "github", "77", "seoyeon-l");
  assert.ok("account" in linked);
  const unlinked = await store.unlinkProvider(linked.account, "github");
  assert.deepEqual(unlinked.links, {});
  const fresh = await store.findOrCreateAccount({ kind: "github", sub: "77", email: null, name: null, label: "seoyeon-l" }, "");
  assert.notEqual(fresh.account.id, other.id);
});

test("바깥 로그인: 상태·표는 한 번만, 곳이 다르면 거절, 돌아갈 경로는 같은 사이트만", async () => {
  process.env.KAKAO_REST_API_KEY = "k".repeat(32);
  const url = new URL(await oauth.startOAuth("kakao", "https://mole.app", { linkAccountId: null, dataUserId: "", back: "/?t=main" }));
  assert.equal(url.origin, "https://kauth.kakao.com");
  assert.equal(url.searchParams.get("redirect_uri"), "https://mole.app/api/account/oauth/kakao");
  const state = url.searchParams.get("state");
  assert.equal(await oauth.takeOAuthState(state, "github"), null);
  const again = new URL(await oauth.startOAuth("kakao", "https://mole.app", { linkAccountId: null, dataUserId: "", back: "https://evil.example" }));
  const row = await oauth.takeOAuthState(again.searchParams.get("state"), "kakao");
  assert.equal(row?.back, "/");
  assert.equal(await oauth.takeOAuthState(again.searchParams.get("state"), "kakao"), null);
  assert.equal(oauth.safeBackPath("//evil.example"), "/");
  assert.equal(oauth.safeBackPath("/me?x=1"), "/me?x=1");

  const ticket = await oauth.createTicket("lb_" + "1".repeat(24), true);
  assert.deepEqual(await oauth.takeTicket(ticket), { accountId: "lb_" + "1".repeat(24), created: true });
  assert.equal(await oauth.takeTicket(ticket), null);
  delete process.env.KAKAO_REST_API_KEY;
});

test("Apple id_token 내용: 발급자·대상·만료·nonce가 맞아야 하고, 이메일은 확인된 것만", () => {
  const now = 1_800_000_000;
  const good = { iss: "https://appleid.apple.com", aud: "com.mole.web", exp: now + 60, sub: "001.abc", nonce: "n1", email: "A@privaterelay.appleid.com", email_verified: "true" };
  assert.deepEqual(oauth.checkAppleClaims(good, "com.mole.web", "n1", now), { sub: "001.abc", email: "a@privaterelay.appleid.com" });
  assert.equal(oauth.checkAppleClaims({ ...good, aud: "other" }, "com.mole.web", "n1", now), null);
  assert.equal(oauth.checkAppleClaims({ ...good, nonce: "n2" }, "com.mole.web", "n1", now), null);
  assert.equal(oauth.checkAppleClaims({ ...good, exp: now - 1 }, "com.mole.web", "n1", now), null);
  assert.equal(oauth.checkAppleClaims({ ...good, email_verified: false }, "com.mole.web", "n1", now)?.email, null);
  assert.equal(oauth.appleName(JSON.stringify({ name: { firstName: "서연", lastName: "이" } })), "이서연");
});

test("카카오 사용자: 확인된 이메일만, 닉네임은 이름·보일 이름으로", () => {
  assert.deepEqual(
    oauth.readKakaoUser({ id: 42, kakao_account: { email: "K@ex.com", is_email_valid: true, is_email_verified: true, profile: { nickname: "모래" } } }),
    { sub: "42", email: "k@ex.com", name: "모래", label: "모래", birth: null },
  );
  assert.equal(oauth.readKakaoUser({ id: 42, kakao_account: { email: "k@ex.com", is_email_valid: true, is_email_verified: false } })?.email, null);
  assert.equal(oauth.readKakaoUser({}), null);
});

// ── 패스키 ────────────────────────────────────────────────────

test("패스키: 받는 출처 — RP ID 안의 https, 로컬 http, 안드로이드 앱 지문", () => {
  const ctx = { host: "mole.app", origin: "https://shop.mole.app", userAgent: "", ip: "1.1.1.1" };
  assert.deepEqual(passkeys.expectedOrigins(ctx), ["https://mole.app", "https://shop.mole.app"]);
  assert.deepEqual(passkeys.expectedOrigins({ ...ctx, origin: "https://evil.app" }), ["https://mole.app"]);
  assert.deepEqual(passkeys.expectedOrigins({ ...ctx, origin: "http://shop.mole.app" }), ["https://mole.app"]);
  assert.deepEqual(passkeys.expectedOrigins({ host: "localhost", origin: "http://localhost:3000", userAgent: "", ip: "" }), ["https://localhost", "http://localhost:3000"]);
  process.env.ANDROID_CERT_SHA256 = Array(32).fill("AB").join(":");
  assert.deepEqual(passkeys.androidOrigins(), [`android:apk-key-hash:${Buffer.alloc(32, 0xab).toString("base64url")}`]);
  delete process.env.ANDROID_CERT_SHA256;
  assert.equal(passkeys.deviceName("Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"), "Android · Chrome");
  assert.equal(passkeys.deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "iPhone · Safari");
});

/** 아주 작은 CBOR(맵·정수·바이트·글자만) — 가짜 인증기가 등록 응답을 만들 때. */
function cbor(value: unknown): Buffer {
  const head = (major: number, n: number) =>
    n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
  if (typeof value === "number") return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === "string") return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (Buffer.isBuffer(value)) return Buffer.concat([head(2, value.length), value]);
  const entries = value instanceof Map ? [...value.entries()] : Object.entries(value as object);
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)])]);
}

/** 이 기기(테스트)의 가짜 인증기: ES256 열쇠 하나로 등록·로그인 응답을 만든다. */
function fakeAuthenticator(rpId: string, origin: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const credentialId = Buffer.from(createHash("sha256").update(String(Math.random())).digest()).subarray(0, 16);
  const rpIdHash = createHash("sha256").update(rpId).digest();
  let counter = 0;
  const b64 = (buf: Buffer) => buf.toString("base64url");
  const clientData = (type: string, challenge: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const count = () => {
    const out = Buffer.alloc(4);
    out.writeUInt32BE(++counter);
    return out;
  };
  return {
    id: b64(credentialId),
    register(challenge: string) {
      const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
      const idLength = Buffer.from([0, credentialId.length]);
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x45]), count(), Buffer.alloc(16), idLength, credentialId, cose]);
      return {
        id: b64(credentialId),
        rawId: b64(credentialId),
        type: "public-key" as const,
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientData("webauthn.create", challenge)),
          attestationObject: b64(cbor({ fmt: "none", attStmt: {}, authData })),
          transports: ["internal" as const],
        },
      };
    },
    login(challenge: string, key: KeyObject = privateKey) {
      const data = clientData("webauthn.get", challenge);
      const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), count()]);
      const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(data).digest()]), key);
      return {
        id: b64(credentialId),
        rawId: b64(credentialId),
        type: "public-key" as const,
        clientExtensionResults: {},
        response: { clientDataJSON: b64(data), authenticatorData: b64(authData), signature: b64(signature) },
      };
    },
  };
}

test("패스키: 등록 → 로그인(다른 출처·다른 열쇠·같은 도전값 다시는 거절) → 지우면 모르는 패스키", async () => {
  const ctx = { host: "mole.app", origin: "https://mole.app", userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131", ip: "2.2.2.2" };
  const account = await newAccount();
  const device = fakeAuthenticator("mole.app", "https://mole.app");

  const options = await passkeys.registrationOptions(account, ctx);
  assert.ok(!("error" in options));
  assert.equal(options.rp.id, "mole.app");
  const registered = await passkeys.registerPasskey(account, device.register(options.challenge), ctx);
  assert.ok("passkeys" in registered, JSON.stringify(registered));
  assert.equal(registered.passkeys.length, 1);
  assert.equal(registered.passkeys[0].name, "Android · Chrome");
  assert.equal(registered.account.passkeys, 1);
  // 같은 도전값으로 두 번 등록은 안 됨.
  assert.deepEqual(await passkeys.registerPasskey(account, device.register(options.challenge), ctx), { error: "PASSKEY_EXPIRED" });

  const start = await passkeys.loginOptions(ctx);
  assert.ok(!("error" in start));
  const login = await passkeys.loginWithPasskey(start.challengeId, device.login(start.options.challenge), ctx);
  assert.ok("account" in login, JSON.stringify(login));
  assert.equal(login.account.id, account.id);
  assert.deepEqual(await passkeys.loginWithPasskey(start.challengeId, device.login(start.options.challenge), ctx), { error: "PASSKEY_EXPIRED" });

  const phishing = fakeAuthenticator("mole.app", "https://mole-login.example");
  const opt2 = await passkeys.registrationOptions(account, ctx);
  assert.ok(!("error" in opt2));
  assert.deepEqual(await passkeys.registerPasskey(account, phishing.register(opt2.challenge), ctx), { error: "PASSKEY_INVALID" });

  const start2 = await passkeys.loginOptions(ctx);
  assert.ok(!("error" in start2));
  const forged = device.login(start2.options.challenge, generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey);
  assert.deepEqual(await passkeys.loginWithPasskey(start2.challengeId, forged, ctx), { error: "PASSKEY_INVALID" });

  const fresh = (await store.readAccount(account.id))!;
  const removed = await passkeys.deletePasskey(fresh, device.id);
  assert.equal(removed.passkeys.length, 0);
  const start3 = await passkeys.loginOptions(ctx);
  assert.ok(!("error" in start3));
  assert.deepEqual(await passkeys.loginWithPasskey(start3.challengeId, device.login(start3.options.challenge), ctx), { error: "PASSKEY_UNKNOWN" });
});

test("패스키: 계정을 지우면 패스키도 사라진다", async () => {
  const ctx = { host: "mole.app", origin: "https://mole.app", userAgent: "", ip: "3.3.3.3" };
  const account = await newAccount();
  const device = fakeAuthenticator("mole.app", "https://mole.app");
  const options = await passkeys.registrationOptions(account, ctx);
  assert.ok(!("error" in options));
  const registered = await passkeys.registerPasskey(account, device.register(options.challenge), ctx);
  assert.ok("account" in registered);
  await store.deleteAccount(registered.account);
  assert.deepEqual(await passkeys.listPasskeys(account.id), []);
  const start = await passkeys.loginOptions(ctx);
  assert.ok(!("error" in start));
  assert.deepEqual(await passkeys.loginWithPasskey(start.challengeId, device.login(start.options.challenge), ctx), { error: "PASSKEY_UNKNOWN" });
});

// ── 생일 ─────────────────────────────────────────────────────

test("생일: 모양 검사·만 나이, 카카오 값(양력만)으로 빈 칸만 채움", async () => {
  const now = new Date(2026, 11, 11);
  assert.deepEqual(shared.cleanBirth(1999, "0315", now), { year: 1999, monthDay: "0315" });
  assert.deepEqual(shared.cleanBirth("2000", "0229", now), { year: 2000, monthDay: "0229" });
  assert.deepEqual(shared.cleanBirth(2001, "0229", now), { year: 2001, monthDay: null });
  assert.deepEqual(shared.cleanBirth(null, "1231", now), { year: null, monthDay: "1231" });
  assert.equal(shared.cleanBirth(1800, "1340", now), null);
  assert.equal(shared.ageOf({ year: 2000, monthDay: "1211" }, now), 26);
  assert.equal(shared.ageOf({ year: 2000, monthDay: "1212" }, now), 25);
  assert.equal(shared.ageOf({ year: 2000, monthDay: null }, now), null);

  const kakao = oauth.readKakaoUser({ id: 77, kakao_account: { birthday: "0315", birthday_type: "SOLAR", birthyear: "1999" } });
  assert.deepEqual(kakao?.birth, { year: 1999, monthDay: "0315" });
  assert.deepEqual(oauth.readKakaoUser({ id: 77, kakao_account: { birthday: "0315", birthday_type: "LUNAR" } })?.birth, null);
  assert.deepEqual(oauth.readKakaoUser({ id: 77, kakao_account: { birthday: "0315" } })?.birth, { year: null, monthDay: "0315" });

  // 처음: 카카오가 월일만 → 본인이 해를 넣음 → 다음 로그인 때 카카오 값이 덮지 않음
  const first = await store.findOrCreateAccount({ kind: "kakao", sub: "b1", email: null, name: null, label: "", birth: { year: null, monthDay: "0315" } }, "");
  assert.deepEqual(first.account.birth, { year: null, monthDay: "0315" });
  const mine = await store.saveBirth(first.account, { year: 1998, monthDay: "0316" });
  const again = await store.findOrCreateAccount({ kind: "kakao", sub: "b1", email: null, name: null, label: "", birth: { year: 1999, monthDay: "0315" } }, "");
  assert.deepEqual(again.account.birth, mine.birth);
  assert.deepEqual(store.fillBirth({ year: null, monthDay: "0315" }, { year: 1999, monthDay: "0101" }), { year: 1999, monthDay: "0315" });
});
