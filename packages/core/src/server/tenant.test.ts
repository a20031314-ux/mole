import { test } from "node:test";
import assert from "node:assert/strict";
import { kvGetJson, kvScanKeys, kvSetJson } from "./kv.ts";
import { DEFAULT_TENANT, isTenantId, runWithTenant, scopeKey, tenantFromRequest } from "./tenant.ts";
import {
  accountTenants,
  cleanBrand,
  createTenant,
  forgetTenantCache,
  listTenants,
  noteTenantMember,
  readTenant,
  tenantIsOpen,
  updateTenant,
} from "./tenantStore.ts";
import { inbox, openThreadDirect } from "./dmStore.ts";
import * as accounts from "./accountStore.ts";

// KV 접속 정보 없이 메모리로(kv.ts).
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const A = "lb_" + "a".repeat(24);
const B = "lb_" + "b".repeat(24);

test("가게 id 모양", () => {
  assert.ok(isTenantId("main"));
  assert.ok(isTenantId("seoul-run-club"));
  assert.ok(!isTenantId("a"));
  assert.ok(!isTenantId("-club"));
  assert.ok(!isTenantId("Club"));
  assert.ok(!isTenantId("club_1"));
});

test("가게마다 나뉘는 키만 접두어가 붙고, 기본 가게는 그대로", () => {
  assert.equal(scopeKey("dating:v1:profile:x", "club"), "t:club:dating:v1:profile:x");
  assert.equal(scopeKey("meet:v1:m:1", "club"), "t:club:meet:v1:m:1");
  assert.equal(scopeKey("social:v1:reports", "club"), "t:club:social:v1:reports");
  assert.equal(scopeKey("learn:v1:units", "club"), "t:club:learn:v1:units");
  assert.equal(scopeKey("record:v1:events", "club"), "t:club:record:v1:events");
  // 계정·차단·인증·가게 목록은 서비스 전체에 하나.
  assert.equal(scopeKey("account:v1:x", "club"), "account:v1:x");
  assert.equal(scopeKey("social:v1:block:x", "club"), "social:v1:block:x");
  assert.equal(scopeKey("random:v1:adult:x", "club"), "random:v1:adult:x");
  assert.equal(scopeKey("tenant:v1:club", "club"), "tenant:v1:club");
  // 기본 가게와 이미 붙은 키는 그대로.
  assert.equal(scopeKey("dating:v1:profile:x", DEFAULT_TENANT), "dating:v1:profile:x");
  assert.equal(scopeKey("t:other:dating:v1:x", "club"), "t:other:dating:v1:x");
});

test("같은 키라도 가게가 다르면 다른 값", async () => {
  await kvSetJson("dating:v1:profile:p1", { where: "main" });
  await runWithTenant("club", () => kvSetJson("dating:v1:profile:p1", { where: "club" }));
  assert.deepEqual(await kvGetJson("dating:v1:profile:p1"), { where: "main" });
  assert.deepEqual(await runWithTenant("club", () => kvGetJson("dating:v1:profile:p1")), { where: "club" });
  assert.equal(await runWithTenant("other", () => kvGetJson("dating:v1:profile:p1")), null);
  // 운영자 훑기는 접두어 없이 모든 가게를 본다.
  const found = await kvScanKeys("*dating:v1:profile:p1");
  assert.deepEqual(found.sort(), ["dating:v1:profile:p1", "t:club:dating:v1:profile:p1"]);
});

test("1:1 대화도 가게마다 따로", async () => {
  await runWithTenant("club", () => openThreadDirect(A, B));
  assert.equal((await runWithTenant("club", () => inbox(A))).length, 1);
  assert.equal((await inbox(A)).length, 0);
  assert.equal((await runWithTenant("other", () => inbox(A))).length, 0);
});

test("요청에서 가게 읽기: 헤더 → 쿼리 → 서브도메인 → 기본", () => {
  const req = (url: string, headers: Record<string, string> = {}) => ({ url, headers: new Headers(headers) });
  assert.equal(tenantFromRequest(req("https://x.app/api/dm", { "x-tenant": "club" })), "club");
  assert.equal(tenantFromRequest(req("https://x.app/api/dm", { "x-tenant": "Bad_Id" })), null);
  assert.equal(tenantFromRequest(req("https://x.app/api/dating/photo?u=1&t=club")), "club");
  assert.equal(tenantFromRequest(req("https://x.app/api/dm")), DEFAULT_TENANT);
  process.env.TENANT_ROOT_DOMAIN = "example.com";
  try {
    assert.equal(tenantFromRequest(req("https://club.example.com/api/dm", { host: "club.example.com" })), "club");
    assert.equal(tenantFromRequest(req("https://www.example.com/api/dm", { host: "www.example.com" })), DEFAULT_TENANT);
    assert.equal(tenantFromRequest(req("https://example.com/api/dm", { host: "example.com" })), DEFAULT_TENANT);
  } finally {
    delete process.env.TENANT_ROOT_DOMAIN;
  }
});

test("가게 만들기·열림·멈춤", async () => {
  assert.equal(await tenantIsOpen(DEFAULT_TENANT), true);
  assert.equal(await tenantIsOpen("nope"), false);
  assert.deepEqual(await createTenant({ id: "main" }), { ok: false, error: "RESERVED" });
  assert.deepEqual(await createTenant({ id: "bad_id" }), { ok: false, error: "BAD_ID" });
  const made = await createTenant({ id: "run-club", brand: { name: "러닝 크루", colors: { night: "#101010", evil: "red" } }, modules: { meet: true, dating: false }, owners: [A], now: 1000 });
  assert.ok(made.ok);
  assert.deepEqual(made.tenant.brand, { name: "러닝 크루", colors: { night: "#101010" } });
  assert.deepEqual(await createTenant({ id: "run-club" }), { ok: false, error: "TAKEN" });
  forgetTenantCache();
  assert.equal(await tenantIsOpen("run-club"), true);
  await updateTenant("run-club", { disabled: true });
  assert.equal(await tenantIsOpen("run-club"), false);
  const updated = await updateTenant("run-club", { disabled: false, modules: { dating: true } });
  assert.deepEqual(updated?.modules, { meet: true, dating: true });
  assert.equal((await readTenant("run-club"))?.owners[0], A);
  assert.ok((await listTenants()).some((tenant) => tenant.id === "run-club"));
});

test("브랜드 값 정리: 모르는 칸·잘못된 색·긴 글 버림", () => {
  assert.deepEqual(cleanBrand({ name: "  가게  ", headline: ["한 줄", "", 3], themeColor: "#ABCDEF", colors: { rose: "pink" }, script: "<x>" }), {
    name: "가게",
    headline: ["한 줄"],
    themeColor: "#abcdef",
  });
  assert.deepEqual(cleanBrand(null), {});
});

test("계정 삭제는 그 계정이 쓴 모든 가게에서 앱 데이터를 지운다", async () => {
  const { account } = await accounts.findOrCreateAccount({ kind: "email", email: "multi@example.com" }, "rc:multi");
  await noteTenantMember(account.id, "club");
  assert.deepEqual((await accountTenants(account.id)).sort(), ["club", "main"]);
  const cleaned: string[] = [];
  const { currentTenant } = await import("./tenant.ts");
  await accounts.deleteAccount(account, async () => {
    cleaned.push(currentTenant());
  });
  assert.deepEqual(cleaned.sort(), ["club", "main"]);
  assert.deepEqual(await accountTenants(account.id), ["main"]);
});

test("가게 회원 목록과 가게 안 정지는 그 가게에만", async () => {
  const { listTenantMembers, forgetTenantMember } = await import("./tenantStore.ts");
  const { readTenantBan, setTenantBan, readBan } = await import("./banStore.ts");
  const C = "lb_" + "c".repeat(24);
  await noteTenantMember(C, "shop", 5000);
  assert.deepEqual(await listTenantMembers("shop"), [{ id: C, lastSeen: 5000 }]);
  await runWithTenant("shop", () => setTenantBan(C, null, "도배"));
  assert.ok(await runWithTenant("shop", () => readTenantBan(C)));
  assert.equal(await readTenantBan(C), null);
  assert.equal(await runWithTenant("other", () => readTenantBan(C)), null);
  // 서비스 전체 정지와는 별개.
  assert.equal(await runWithTenant("shop", () => readBan(C)), null);
  await forgetTenantMember(C);
  assert.deepEqual(await listTenantMembers("shop"), []);
});

test("계정 찾기: 계정 id·아이디·이메일", async () => {
  const signup = await accounts.createPasswordAccount("finder", "long-enough-password", "rc:finder");
  assert.ok("account" in signup);
  const id = signup.account.id;
  assert.equal(await accounts.findAccountId(id), id);
  assert.equal(await accounts.findAccountId("finder"), id);
  assert.equal(await accounts.findAccountId("nobody"), null);
  const { account } = await accounts.findOrCreateAccount({ kind: "email", email: "find@example.com" }, "rc:find");
  assert.equal(await accounts.findAccountId("Find@Example.com"), account.id);
});

test("사용량: 가게·달마다 따로 세고, 이번 달 활동 회원을 센다", async () => {
  const { countUsage, readUsage, monthOf } = await import("./usageStore.ts");
  const now = Date.UTC(2026, 10, 13, 3);
  await countUsage({ dm: 2, meet: 1 }, now, "use-shop");
  await countUsage({ dm: 1 }, now, "use-shop");
  await countUsage({ dm: 5 }, now, "other-shop");
  await countUsage({ dm: 7 }, Date.UTC(2026, 9, 2), "use-shop");
  await noteTenantMember("lb_" + "e".repeat(24), "use-shop", now);
  const months = await readUsage("use-shop", 2, now);
  assert.equal(months[0].month, monthOf(now));
  assert.deepEqual(months[0].counts, { dm: 3, meet: 1 });
  assert.equal(months[0].activeMembers, 1);
  assert.deepEqual(months[1].counts, { dm: 7 });
  assert.equal(months[1].activeMembers, 0);
  // 한국 시간 기준: 11월 1일 새벽 1시(KST)는 11월.
  assert.equal(monthOf(Date.UTC(2026, 9, 31, 16)), "2026-11");
});

test("가게 아이콘: 모양 검사, 올리기·지우기, 설정의 iconAt", async () => {
  const { cleanIcon, decodeIcon, readTenantIcon, setTenantIcon, TENANT_ICON_MAX_CHARS } = await import("./tenantStore.ts");
  const png = "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
  assert.equal(cleanIcon(png), png);
  assert.equal(cleanIcon("data:image/svg+xml;base64,PHN2Zz4="), null);
  assert.equal(cleanIcon("https://example.com/a.png"), null);
  assert.equal(cleanIcon("data:image/png;base64," + "A".repeat(TENANT_ICON_MAX_CHARS)), null);
  assert.deepEqual(decodeIcon(png), { type: "image/png", bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) });

  assert.deepEqual(await setTenantIcon("no-such-shop", png), { ok: false, error: "NOT_FOUND" });
  await createTenant({ id: "icon-shop", brand: { name: "아이콘 가게" }, now: 1 });
  assert.deepEqual(await setTenantIcon("icon-shop", "nope"), { ok: false, error: "BAD_ICON" });

  const set = await setTenantIcon("icon-shop", png, 50);
  assert.ok(set.ok && set.tenant.iconAt === 50);
  assert.equal(await readTenantIcon("icon-shop"), png);
  // 브랜드를 고쳐도 아이콘 버전은 남는다.
  const renamed = await updateTenant("icon-shop", { brand: { name: "새 이름" } }, 60);
  assert.equal(renamed?.iconAt, 50);

  const cleared = await setTenantIcon("icon-shop", null, 70);
  assert.ok(cleared.ok && cleared.tenant.iconAt === undefined);
  assert.equal(await readTenantIcon("icon-shop"), null);
});
