import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvGetNumber, kvIncrBy, kvListPush, kvSetJson, kvSetJsonIfAbsent } from "./kv.ts";
import { forgetPresence } from "./presenceStore.ts";
import { forgetRandom } from "./randomStore.ts";
import { forgetBan, liftTenantBan } from "./banStore.ts";
import { leaveAllGroups } from "./groupStore.ts";
import { runWithTenant } from "./tenant.ts";
import { accountTenants, forgetTenantMember } from "./tenantStore.ts";
import { isIdentified } from "./identity.ts";
import { forgetPasskeys } from "./passkeyStore.ts";
import {
  RECOVERY_ALPHABET,
  RECOVERY_LENGTH,
  isReservedHandle,
  type Birth,
  type OAuthProvider,
  EMAIL_CODE_LENGTH,
  EMAIL_CODE_TTL_SECONDS,
  type AccountProfile,
  type PublicAccount,
} from "../account/shared.ts";
import { factsOf, showOf, type ProfileFacts, type ProfileShow } from "../account/profileFacts.ts";

/**
 * 계정 저장소 (KV).
 *
 *   account:v1:<id>            계정 한 줄 (아래 AccountRecord)
 *   account:v1:email:<email>   이메일 → 계정 id
 *   account:v1:google:<sub>    Google 사용자 → 계정 id
 *   account:v1:user:<아이디>   아이디 → 계정 id (SET NX로 먼저 잡은 사람이 가짐)
 *   account:v1:fail:<아이디>   비밀번호 틀린 횟수, 1시간
 *   account:v1:photo:<id>      프로필 사진 data URL (따로 두어 계정 읽기를 가볍게)
 *   account:v1:code:<email>    이메일 코드(해시·시도 수), 10분
 *   account:v1:send:<email>    코드 보낸 횟수, 1시간
 *   account:v1:purge           지운 계정의 기록 id 목록 — scripts/account-purge.mjs가 비움
 *   account:v1:handle:<핸들>   프로필 아이디(@핸들) → 계정 id (SET NX)
 *   account:v1:oauth:<곳>:<id> 바깥 로그인(apple·kakao·github) 사용자 → 계정 id
 *   account:v1:recovery:<해시> 복구 코드 해시 → 계정 id (한 번 쓰면 지움)
 *   패스키는 passkeyStore.ts (account:v1:pk:*)
 *
 * 기록을 옮기지 않는다. 처음 로그인한 기기의 사용자 id(`rc:…`)를 계정의
 * `dataUserId`로 정하고, 이후 어느 기기든 로그인 토큰이 있으면 그 id로 기록을
 * 읽고 쓴다(request.ts requestUserId). 그래서 첫 기기의 기록은 그대로
 * 계정 기록이 되고, 두 번째 기기의 로그인 전 기록은 그 기기의 익명 id에 남는다.
 *
 * 계정은 지우지 않는 한 남는다(TTL 없음). 학습 기록 쪽 TTL은 각 저장소가 정한다.
 */

export type AccountRecord = {
  id: string;
  createdAt: string;
  dataUserId: string;
  email: string | null;
  googleSub: string | null;
  /** 아이디·비밀번호 계정. 예전 줄에는 없을 수 있다(undefined = null). */
  username?: string | null;
  passwordHash?: string | null;
  /** 프로필 아이디(@핸들). 없으면 아직 안 정함. */
  handle?: string | null;
  /** 이어 둔 바깥 로그인: 곳 → { sub: 그쪽 사용자 id, label: 보여 줄 이름 }. */
  links?: Partial<Record<OAuthProvider, { sub: string; label: string; at: string }>>;
  /** 복구 코드 해시(지금 것 하나)와 만든 시각. */
  recoveryHash?: string | null;
  recoveryAt?: string | null;
  /** 생일(카카오가 준 것 또는 본인이 넣은 것). */
  birth?: Birth | null;
  /** 등록한 패스키 수(passkeyStore가 고침). */
  passkeys?: number;
  /** hidden: 사람 목록에서 숨김(없으면 보임). */
  profile: {
    nickname: string;
    bio: string;
    hasPhoto: boolean;
    updatedAt: string;
    hidden?: boolean;
    /** 1:1·단체방 읽음 표시를 끔(없으면 켬) — 끄면 내가 읽은 것도 안 알리고 남이 읽은 것도 안 봄. */
    noReadReceipts?: boolean;
    /** 나에 대한 사실(칩 id, account/profileFacts.ts). 예전 계정은 없음 = 빈 값. */
    facts?: ProfileFacts;
    /** 프로필에 보일 칸 켬/끔. 없으면 처음 값(DEFAULT_SHOW). */
    show?: ProfileShow;
  };
};

const accountKey = (id: string) => `account:v1:${id}`;
const emailKey = (email: string) => `account:v1:email:${email}`;
const googleKey = (sub: string) => `account:v1:google:${sub}`;
const photoKey = (id: string) => `account:v1:photo:${id}`;
/** 읽음 표시를 끈 계정(있으면 끔) — 1:1·단체방이 3초마다 한 번에 읽도록 계정 줄과 따로 둔다. */
const readReceiptsOffKey = (id: string) => `account:v1:rroff:${id}`;
const userKey = (name: string) => `account:v1:user:${name}`;
const failKey = (name: string) => `account:v1:fail:${name}`;
const codeKey = (email: string) => `account:v1:code:${email}`;
const sendKey = (email: string) => `account:v1:send:${email}`;
const handleKey = (handle: string) => `account:v1:handle:${handle}`;
const oauthKey = (provider: OAuthProvider, sub: string) => `account:v1:oauth:${provider}:${sub}`;
const recoveryKey = (hash: string) => `account:v1:recovery:${hash}`;

/** 한 주소에 한 시간 동안 보낼 수 있는 코드 수. */
export const EMAIL_SENDS_PER_HOUR = 5;
/** 코드 하나에 틀릴 수 있는 횟수. 넘으면 코드를 버리고 새로 받게 한다. */
export const EMAIL_CODE_ATTEMPTS = 5;

export function newAccountId(): string {
  return `lb_${randomBytes(12).toString("hex")}`;
}

export async function readAccount(id: string): Promise<AccountRecord | null> {
  if (!/^lb_[0-9a-f]{24}$/.test(id)) return null;
  return kvGetJson<AccountRecord>(accountKey(id));
}

/** 여러 계정을 한 번에(사람 목록). 없는 것은 null. */
/** 운영자·가게 관리자 화면에서 사람 찾기: 계정 id, 아이디, 이메일 중 하나로. 없으면 null. */
export async function findAccountId(query: string): Promise<string | null> {
  const q = query.trim();
  if (/^lb_[0-9a-f]{24}$/.test(q)) return (await readAccount(q)) ? q : null;
  if (q.startsWith("@")) return kvGetJson<string>(handleKey(q.slice(1).toLowerCase()));
  if (q.includes("@")) return kvGetJson<string>(emailKey(q.toLowerCase()));
  return (await kvGetJson<string>(userKey(q))) ?? (await kvGetJson<string>(userKey(q.toLowerCase())));
}

export async function readAccounts(ids: string[]): Promise<(AccountRecord | null)[]> {
  return kvGetJsonMany<AccountRecord>(ids.map(accountKey));
}

export async function readPhoto(id: string): Promise<string | null> {
  const row = await kvGetJson<{ photo: string }>(photoKey(id));
  return row?.photo ?? null;
}

export async function toPublic(record: AccountRecord): Promise<PublicAccount> {
  return {
    id: record.id,
    createdAt: record.createdAt,
    email: record.email,
    google: record.googleSub !== null,
    username: record.username ?? null,
    handle: record.handle ?? null,
    links: Object.fromEntries(Object.entries(record.links ?? {}).map(([provider, link]) => [provider, link?.label ?? ""])),
    passkeys: record.passkeys ?? 0,
    recoveryAt: record.recoveryAt ?? null,
    birth: record.birth ?? null,
    profile: {
      nickname: record.profile.nickname,
      bio: record.profile.bio,
      photo: record.profile.hasPhoto ? await readPhoto(record.id) : null,
      hidden: record.profile.hidden === true,
      readReceipts: record.profile.noReadReceipts !== true,
      facts: factsOf(record.profile.facts),
      show: showOf(record.profile.show),
    },
  };
}

export type LoginIdentity =
  | { kind: "google"; sub: string; email: string | null; name: string | null }
  | { kind: "email"; email: string }
  /** 바깥 로그인(apple·kakao·github). email은 그쪽이 확인한 것만. label은 연결 목록에 보일 이름. */
  | { kind: OAuthProvider; sub: string; email: string | null; name: string | null; label: string; birth?: Birth | null };

/**
 * 로그인한 신원으로 계정을 찾거나 만든다.
 *
 * Google이 확인한 이메일이 이메일 로그인 계정과 같으면 같은 계정으로 잇는다
 * (반대도 같다) — 같은 사람이 버튼을 바꿔 눌러 계정이 둘로 갈리지 않게.
 * `currentUserId`는 지금 이 기기의 사용자 id. 새 계정이면 그게 계정의 기록이 된다.
 */
export async function findOrCreateAccount(
  identity: LoginIdentity,
  currentUserId: string,
  now: Date = new Date(),
): Promise<{ account: AccountRecord; created: boolean }> {
  let id: string | null = null;
  if (identity.kind === "google") {
    id = await kvGetJson<string>(googleKey(identity.sub));
    if (!id && identity.email) id = await kvGetJson<string>(emailKey(identity.email));
  } else if (identity.kind === "email") {
    id = await kvGetJson<string>(emailKey(identity.email));
  } else {
    id = await kvGetJson<string>(oauthKey(identity.kind, identity.sub));
    if (!id && identity.email) id = await kvGetJson<string>(emailKey(identity.email));
  }

  const existing = id ? await readAccount(id) : null;
  if (existing) {
    let changed = false;
    if (identity.kind === "google" && existing.googleSub !== identity.sub) {
      existing.googleSub = identity.sub;
      await kvSetJson(googleKey(identity.sub), existing.id);
      changed = true;
    }
    if (identity.kind !== "google" && identity.kind !== "email" && existing.links?.[identity.kind]?.sub !== identity.sub) {
      existing.links = { ...existing.links, [identity.kind]: { sub: identity.sub, label: identity.label, at: now.toISOString() } };
      await kvSetJson(oauthKey(identity.kind, identity.sub), existing.id);
      changed = true;
    }
    const email = identity.email;
    if (email && !existing.email) {
      existing.email = email;
      await kvSetJson(emailKey(email), existing.id);
      changed = true;
    }
    if (identity.kind !== "google" && identity.kind !== "email" && identity.birth) {
      const merged = fillBirth(existing.birth, identity.birth);
      if (merged !== existing.birth) {
        existing.birth = merged;
        changed = true;
      }
    }
    if (changed) await kvSetJson(accountKey(existing.id), existing);
    return { account: existing, created: false };
  }

  const accountId = newAccountId();
  const email = identity.email ?? null;
  const record: AccountRecord = {
    id: accountId,
    createdAt: now.toISOString(),
    // 로그인 전 기록이 없던 기기(웹 등)는 계정 자신의 id로 새로 시작.
    dataUserId: isIdentified(currentUserId) ? currentUserId : `acct:${accountId}`,
    email,
    googleSub: identity.kind === "google" ? identity.sub : null,
    ...(identity.kind !== "google" && identity.kind !== "email"
      ? { links: { [identity.kind]: { sub: identity.sub, label: identity.label, at: now.toISOString() } }, birth: identity.birth ?? null }
      : {}),
    profile: {
      nickname: identity.kind !== "email" ? defaultNickname(identity.name) : "",
      bio: "",
      hasPhoto: false,
      updatedAt: now.toISOString(),
    },
  };
  await kvSetJson(accountKey(accountId), record);
  if (email) await kvSetJson(emailKey(email), accountId);
  if (record.googleSub) await kvSetJson(googleKey(record.googleSub), accountId);
  if (identity.kind !== "google" && identity.kind !== "email") await kvSetJson(oauthKey(identity.kind, identity.sub), accountId);
  return { account: record, created: true };
}

// ── 바깥 로그인 잇기·끊기(예비 로그인) ───────────────────────

export type LinkResult = { account: AccountRecord } | { error: "LINKED_ELSEWHERE" };

/** 로그인한 계정에 바깥 로그인을 잇는다. 그 사용자가 이미 다른 계정이면 거절(계정을 합치지 않는다). */
export async function linkProvider(
  record: AccountRecord,
  provider: OAuthProvider,
  sub: string,
  label: string,
  now: Date = new Date(),
): Promise<LinkResult> {
  const owner = await kvGetJson<string>(oauthKey(provider, sub));
  if (owner && owner !== record.id) return { error: "LINKED_ELSEWHERE" };
  const old = record.links?.[provider];
  if (old && old.sub !== sub) await kvDelete([oauthKey(provider, old.sub)]);
  const updated: AccountRecord = { ...record, links: { ...record.links, [provider]: { sub, label, at: now.toISOString() } } };
  await kvSetJson(oauthKey(provider, sub), record.id);
  await kvSetJson(accountKey(record.id), updated);
  return { account: updated };
}

export async function unlinkProvider(record: AccountRecord, provider: OAuthProvider): Promise<AccountRecord> {
  const old = record.links?.[provider];
  if (!old) return record;
  const links = { ...record.links };
  delete links[provider];
  const updated: AccountRecord = { ...record, links };
  await kvDelete([oauthKey(provider, old.sub)]);
  await kvSetJson(accountKey(record.id), updated);
  return updated;
}

// ── 프로필 아이디(@핸들) ──────────────────────────────────────

export async function handleOwner(handle: string): Promise<string | null> {
  return kvGetJson<string>(handleKey(handle));
}

export type HandleResult = { account: AccountRecord } | { error: "HANDLE_TAKEN" | "HANDLE_INVALID" | "STORE_FAILED" };

/** 핸들을 정하거나 바꾼다(normalizeHandle을 거친 값). 먼저 잡은 사람이 가진다. 바꾸면 옛 핸들은 풀린다. */
export async function setHandle(record: AccountRecord, handle: string): Promise<HandleResult> {
  if (isReservedHandle(handle)) return { error: "HANDLE_INVALID" };
  if (record.handle === handle) return { account: record };
  if (!(await kvSetJsonIfAbsent(handleKey(handle), record.id))) {
    const owner = await handleOwner(handle);
    if (owner === record.id) return { account: { ...record, handle } };
    return owner ? { error: "HANDLE_TAKEN" } : { error: "STORE_FAILED" };
  }
  if (record.handle) await kvDelete([handleKey(record.handle)]);
  const updated: AccountRecord = { ...record, handle };
  await kvSetJson(accountKey(record.id), updated);
  return { account: updated };
}

/** 쓸 수 있는 핸들 후보 몇 개(이미 있는 것을 고를 때 아래에 보인다). */
export async function suggestHandles(base: string, count = 2): Promise<string[]> {
  const stem = base.replace(/[^a-z0-9_.]/g, "").replace(/[._]+$/, "").slice(0, 14) || "user";
  const tries = [`${stem}_${randomInt(10, 100)}`, `${stem}.${randomInt(10, 100)}`, `${stem}${randomInt(100, 1000)}`, `${stem}_${randomInt(1000, 10000)}`];
  const owners = await kvGetJsonMany<string>(tries.map(handleKey));
  return tries.filter((_, i) => owners[i] === null && !isReservedHandle(tries[i])).slice(0, count);
}

// ── 복구 코드 ─────────────────────────────────────────────────

function hashRecovery(code: string): string {
  return createHash("sha256").update(`recovery:${code}`).digest("hex");
}

export function newRecoveryCode(): string {
  let code = "";
  for (let i = 0; i < RECOVERY_LENGTH; i++) code += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)];
  return code;
}

/** 새 복구 코드를 만들고(예전 것은 못 씀) 원문을 한 번만 돌려준다. 저장은 해시만. */
export async function createRecoveryCode(record: AccountRecord, now: Date = new Date()): Promise<{ account: AccountRecord; code: string }> {
  const code = newRecoveryCode();
  const hash = hashRecovery(code);
  if (record.recoveryHash) await kvDelete([recoveryKey(record.recoveryHash)]);
  await kvSetJson(recoveryKey(hash), record.id);
  const updated: AccountRecord = { ...record, recoveryHash: hash, recoveryAt: now.toISOString() };
  await kvSetJson(accountKey(record.id), updated);
  return { account: updated, code };
}

/** 복구 코드(normalizeRecoveryCode를 거친 값)로 계정을 찾고, 맞으면 그 코드를 지운다(한 번만 씀). */
export async function redeemRecoveryCode(code: string): Promise<AccountRecord | null> {
  const hash = hashRecovery(code);
  const id = await kvGetJson<string>(recoveryKey(hash));
  const account = id ? await readAccount(id) : null;
  if (!account || account.recoveryHash !== hash) return null;
  await kvDelete([recoveryKey(hash)]);
  const updated: AccountRecord = { ...account, recoveryHash: null, recoveryAt: null };
  await kvSetJson(accountKey(account.id), updated);
  return updated;
}

/** 계정 줄 저장(다른 저장소가 계정 줄의 한 칸을 고칠 때 — passkeyStore). */
export async function writeAccount(record: AccountRecord): Promise<void> {
  await kvSetJson(accountKey(record.id), record);
}

/** 비어 있는 칸만 채운다(사람이 넣은 값을 덮지 않음). 바뀐 게 없으면 같은 객체. */
export function fillBirth(current: Birth | null | undefined, given: Birth): Birth | null {
  const year = current?.year ?? given.year;
  const monthDay = current?.monthDay ?? given.monthDay;
  if (current && current.year === year && current.monthDay === monthDay) return current;
  return year === null && monthDay === null ? (current ?? null) : { year, monthDay };
}

/** 본인이 넣은 생일(빈 값이면 지움). */
export async function saveBirth(record: AccountRecord, birth: Birth | null): Promise<AccountRecord> {
  const updated: AccountRecord = { ...record, birth };
  await kvSetJson(accountKey(record.id), updated);
  return updated;
}

function defaultNickname(name: string | null): string {
  return (name ?? "").trim().slice(0, 20);
}

export async function saveProfile(
  record: AccountRecord,
  next: { nickname: string; bio: string; photo?: string | null; hidden?: boolean; readReceipts?: boolean; facts?: ProfileFacts; show?: ProfileShow },
  now: Date = new Date(),
): Promise<AccountRecord> {
  const updated: AccountRecord = {
    ...record,
    profile: {
      nickname: next.nickname,
      bio: next.bio,
      hasPhoto: next.photo === undefined ? record.profile.hasPhoto : next.photo !== null,
      updatedAt: now.toISOString(),
      hidden: next.hidden === undefined ? record.profile.hidden === true : next.hidden,
      ...((next.readReceipts === undefined ? record.profile.noReadReceipts === true : !next.readReceipts) ? { noReadReceipts: true } : {}),
      // 보내지 않은 칸은 그대로 — 예전 앱(사실·칸을 모름)이 저장해도 지워지지 않게.
      ...((next.facts ?? record.profile.facts) ? { facts: next.facts ?? record.profile.facts } : {}),
      ...((next.show ?? record.profile.show) ? { show: next.show ?? record.profile.show } : {}),
    },
  };
  if (next.readReceipts === false) await kvSetJson(readReceiptsOffKey(record.id), 1);
  else if (next.readReceipts === true) await kvDelete([readReceiptsOffKey(record.id)]);
  if (next.photo === null) await kvDelete([photoKey(record.id)]);
  else if (typeof next.photo === "string") await kvSetJson(photoKey(record.id), { photo: next.photo });
  await kvSetJson(accountKey(record.id), updated);
  return updated;
}

export const PURGE_QUEUE_KEY = "account:v1:purge";

/**
 * 계정을 지운다: 계정 줄, 이메일·Google 연결, 사진, 코드는 바로.
 * 학습 기록(계정의 dataUserId로 키가 잡힌 모든 줄)은 키 공간을 훑어야 해서
 * 요청 안에서 지우지 않고(kv.ts kvScanKeys 주석) 목록에 넣는다 —
 * `scripts/account-purge.mjs`가 그 목록을 비우며 지운다.
 */
/** onDelete: 앱 전용 저장 키를 지울 함수(hooks.onAccountDelete). 단체방에서 나가기 전에 부른다 — 앱이 단체방에 묶인 것(모임 등)을 먼저 정리하도록. */
export async function deleteAccount(record: AccountRecord, onDelete?: (accountId: string) => Promise<void>): Promise<void> {
  const keys = [accountKey(record.id), photoKey(record.id), readReceiptsOffKey(record.id)];
  if (record.email) keys.push(emailKey(record.email), codeKey(record.email), sendKey(record.email));
  if (record.googleSub) keys.push(googleKey(record.googleSub));
  if (record.username) keys.push(userKey(record.username), failKey(record.username));
  if (record.handle) keys.push(handleKey(record.handle));
  if (record.recoveryHash) keys.push(recoveryKey(record.recoveryHash));
  for (const [provider, link] of Object.entries(record.links ?? {})) if (link) keys.push(oauthKey(provider as OAuthProvider, link.sub));
  await kvDelete(keys);
  await forgetPasskeys(record.id);
  await forgetPresence(record.id);
  // 가게(테넌트)마다 앱 전용 키를 지우고 단체방에서 나간다 — 이 계정이 쓴 가게 모두(tenantStore.accountTenants).
  for (const tenant of await accountTenants(record.id)) {
    await runWithTenant(tenant, async () => {
      await onDelete?.(record.id);
      // 모든 단체방에서 나간다(groupStore).
      await leaveAllGroups(record.id);
      await liftTenantBan(record.id);
    });
  }
  await forgetTenantMember(record.id);
  // 성인인증 기록·랜덤 대화 대기·만난 사람(lib/server/randomStore.ts).
  await forgetRandom(record.id);
  // 운영자 정지 표시(lib/server/banStore.ts).
  await forgetBan(record.id);
  await kvListPush(PURGE_QUEUE_KEY, [record.dataUserId], 400 * 24 * 60 * 60);
}

// ── 이메일 코드 ──────────────────────────────────────────────

type CodeRow = { hash: string; attempts: number };

function hashCode(email: string, code: string): string {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}

export function newEmailCode(): string {
  return String(randomInt(0, 10 ** EMAIL_CODE_LENGTH)).padStart(EMAIL_CODE_LENGTH, "0");
}

/** 보낼 수 있으면 코드를 저장하고 돌려준다. 한도를 넘으면 null. */
export async function createEmailCode(email: string): Promise<string | null> {
  const sent = await kvIncrBy(sendKey(email), 1, 60 * 60);
  if (sent > EMAIL_SENDS_PER_HOUR) return null;
  const code = newEmailCode();
  await kvSetJson(codeKey(email), { hash: hashCode(email, code), attempts: 0 } satisfies CodeRow, EMAIL_CODE_TTL_SECONDS);
  return code;
}

export type CodeCheck = "ok" | "wrong" | "expired" | "locked";

export async function checkEmailCode(email: string, code: string): Promise<CodeCheck> {
  const row = await kvGetJson<CodeRow>(codeKey(email));
  if (!row) return "expired";
  if (row.attempts >= EMAIL_CODE_ATTEMPTS) return "locked";
  const given = Buffer.from(hashCode(email, code));
  const expected = Buffer.from(row.hash);
  if (given.length === expected.length && timingSafeEqual(given, expected)) {
    await kvDelete([codeKey(email)]);
    return "ok";
  }
  const attempts = row.attempts + 1;
  if (attempts >= EMAIL_CODE_ATTEMPTS) {
    await kvDelete([codeKey(email)]);
    return "locked";
  }
  await kvSetJson(codeKey(email), { ...row, attempts }, EMAIL_CODE_TTL_SECONDS);
  return "wrong";
}

// ── 아이디·비밀번호 ──────────────────────────────────────────

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
/** 한 아이디에 한 시간 동안 틀릴 수 있는 횟수. */
export const PASSWORD_FAILS_PER_HOUR = 10;

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

/** "scrypt$N$r$p$소금$해시" — 원문은 어디에도 남기지 않는다. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const { N, r, p, keylen } = SCRYPT;
  const key = await derive(password, salt, N, r, p, keylen);
  return ["scrypt", N, r, p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await derive(password, Buffer.from(salt, "base64url"), Number(N), Number(r), Number(p), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** 아무 계정에도 없는 아이디로 물어도 같은 시간이 들게 쓰는 가짜 해시. */
let decoyHash: Promise<string> | null = null;

export type SignupResult = { account: AccountRecord } | { error: "USERNAME_TAKEN" | "STORE_FAILED" };

/** 새 아이디·비밀번호 계정. 이 기기의 기록이 계정 기록이 된다. */
export async function createPasswordAccount(
  username: string,
  password: string,
  currentUserId: string,
  now: Date = new Date(),
): Promise<SignupResult> {
  const accountId = newAccountId();
  if (!(await kvSetJsonIfAbsent(userKey(username), accountId))) {
    // 이미 있거나 저장소에 못 닿음 — 둘을 가려 말한다.
    return (await kvGetJson<string>(userKey(username))) ? { error: "USERNAME_TAKEN" } : { error: "STORE_FAILED" };
  }
  const record: AccountRecord = {
    id: accountId,
    createdAt: now.toISOString(),
    dataUserId: isIdentified(currentUserId) ? currentUserId : `acct:${accountId}`,
    email: null,
    googleSub: null,
    username,
    passwordHash: await hashPassword(password),
    profile: { nickname: "", bio: "", hasPhoto: false, updatedAt: now.toISOString() },
  };
  await kvSetJson(accountKey(accountId), record);
  return { account: record };
}

export type PasswordLogin = { account: AccountRecord } | { error: "WRONG_PASSWORD" | "TOO_MANY_TRIES" };

/** 아이디가 없든 비밀번호가 틀리든 같은 답(WRONG_PASSWORD) — 있는 아이디를 알려 주지 않는다. */
export async function loginWithPassword(username: string, password: string): Promise<PasswordLogin> {
  const fails = await kvGetNumber(failKey(username));
  if (fails >= PASSWORD_FAILS_PER_HOUR) return { error: "TOO_MANY_TRIES" };
  const id = await kvGetJson<string>(userKey(username));
  const account = id ? await readAccount(id) : null;
  let ok = false;
  if (account?.passwordHash) ok = await verifyPassword(password, account.passwordHash);
  else await verifyPassword(password, await (decoyHash ??= hashPassword("decoy-password")));
  if (!ok || !account) {
    await kvIncrBy(failKey(username), 1, 60 * 60);
    return { error: "WRONG_PASSWORD" };
  }
  await kvDelete([failKey(username)]);
  return { account };
}

export async function changePassword(
  record: AccountRecord,
  current: string,
  next: string,
): Promise<"ok" | "WRONG_PASSWORD" | "TOO_MANY_TRIES"> {
  if (!record.username || !record.passwordHash) return "WRONG_PASSWORD";
  const fails = await kvGetNumber(failKey(record.username));
  if (fails >= PASSWORD_FAILS_PER_HOUR) return "TOO_MANY_TRIES";
  if (!(await verifyPassword(current, record.passwordHash))) {
    await kvIncrBy(failKey(record.username), 1, 60 * 60);
    return "WRONG_PASSWORD";
  }
  await kvSetJson(accountKey(record.id), { ...record, passwordHash: await hashPassword(next) });
  return "ok";
}

export type { AccountProfile };

/** 계정마다 읽음 표시를 껐는지(같은 순서) — 키 하나씩, 한 번에 읽는다. */
export async function readReceiptsOff(ids: string[]): Promise<boolean[]> {
  if (!ids.length) return [];
  const rows = await kvGetJsonMany<number>(ids.map(readReceiptsOffKey));
  return rows.map((row) => row !== null);
}

/** 계정이 아직 있는지(같은 순서) — 팔로우 목록에서 지운 계정을 뺄 때. 한 번에 읽는다. */
export async function accountsExist(ids: string[]): Promise<boolean[]> {
  if (!ids.length) return [];
  const rows = await kvGetJsonMany<unknown>(ids.map(accountKey));
  return rows.map((row) => row !== null);
}
