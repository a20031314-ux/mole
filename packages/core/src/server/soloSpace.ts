import { createHash } from "node:crypto";
import { kvDelete, kvGetNumber, kvIncrBy, kvScanKeys } from "./kv.ts";
import { runWithTenant } from "./tenant.ts";

/**
 * 혼자 쓰기(개인 공간) — "가게 → 관리자 → 학생"으로 만든 모듈을 조직 없이 한 사람이 쓰게 한다.
 *
 * 계정마다 서비스별 개인 공간 하나를 가게처럼 돌린다(`runWithTenant`). 그래서 모듈 저장소 코드는 그대로 두고,
 * 데이터는 저절로 `t:<공간>:…`로 사람마다 나뉜다. 가게 목록(tenantStore)에는 올리지 않는다 — withTenant를 거치지 않는 라우트에서만 쓴다.
 * 그 사람이 관리자이자 학생이다(앱이 공간 안에 필요한 최소 명단을 만든다).
 *
 * 공간 id: `s-` + sha256("<서비스>:<계정>") 앞 24자 — 가게 id 규칙(32자 이하)에 맞고, 계정 id가 키에 드러나지 않는다.
 * AI처럼 운영자 돈이 드는 동작은 `soloDailyLimit`로 사람별·서비스 전체 하루 수를 막는다(키 `solo:v1:day:…`는 전체 이름공간).
 */

const isServiceId = (v: string) => /^[a-z0-9][a-z0-9-]{0,30}$/.test(v);

export function soloSpaceId(service: string, accountId: string): string {
  if (!isServiceId(service)) throw new Error(`bad service id: ${service}`);
  if (!accountId) throw new Error("no account");
  return `s-${createHash("sha256").update(`${service}:${accountId}`).digest("hex").slice(0, 24)}`;
}

/** fn을 그 사람의 그 서비스 공간 안에서 돌린다. */
export function runInSoloSpace<T>(service: string, accountId: string, fn: () => T): T {
  return runWithTenant(soloSpaceId(service, accountId), fn);
}

/** 계정 삭제: 그 사람의 그 서비스 공간 키를 모두 지운다. */
export async function forgetSoloSpace(service: string, accountId: string): Promise<number> {
  const keys = await kvScanKeys(`t:${soloSpaceId(service, accountId)}:*`);
  if (keys.length) await kvDelete(keys);
  return keys.length;
}

const dayOf = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

/**
 * 하루 한도(한국 날짜): 사람별 perUser, 서비스 전체 total. 넘으면 세지 않고 false.
 * 서비스 전체 한도는 운영자 AI 사용료 안전장치.
 */
export async function soloDailyLimit(
  service: string,
  accountId: string,
  what: string,
  limits: { perUser: number; total: number },
  now = Date.now(),
): Promise<{ ok: true; left: number } | { ok: false; error: "SOLO_LIMIT" | "SOLO_BUSY" }> {
  const day = dayOf(now);
  const userKey = `solo:v1:day:${service}:${what}:${soloSpaceId(service, accountId)}:${day}`;
  const allKey = `solo:v1:day:${service}:${what}:all:${day}`;
  const mine = await kvIncrBy(userKey, 1, 2 * 86_400);
  if (mine > limits.perUser) {
    await kvIncrBy(userKey, -1, 2 * 86_400);
    return { ok: false, error: "SOLO_LIMIT" };
  }
  const all = await kvIncrBy(allKey, 1, 2 * 86_400);
  if (all > limits.total) {
    await kvIncrBy(userKey, -1, 2 * 86_400);
    await kvIncrBy(allKey, -1, 2 * 86_400);
    return { ok: false, error: "SOLO_BUSY" };
  }
  return { ok: true, left: limits.perUser - mine };
}

/** 한도를 썼는데 동작이 실패했을 때(못 읽은 사진 등) 되돌린다. */
export async function soloDailyRefund(service: string, accountId: string, what: string, now = Date.now()): Promise<void> {
  const day = dayOf(now);
  await kvIncrBy(`solo:v1:day:${service}:${what}:${soloSpaceId(service, accountId)}:${day}`, -1, 2 * 86_400);
  await kvIncrBy(`solo:v1:day:${service}:${what}:all:${day}`, -1, 2 * 86_400);
}

/** 오늘 남은 수(화면 표시용). */
export async function soloDailyLeft(service: string, accountId: string, what: string, perUser: number, now = Date.now()): Promise<number> {
  const used = await kvGetNumber(`solo:v1:day:${service}:${what}:${soloSpaceId(service, accountId)}:${dayOf(now)}`);
  return Math.max(0, perUser - Math.max(0, used));
}
