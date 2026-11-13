import { kvHashGetAll, kvHashIncrMany } from "./kv.ts";
import { currentTenant } from "./tenant.ts";
import { listTenantMembers } from "./tenantStore.ts";

/**
 * 가게별 사용량 — 달마다 칸별 숫자(해시). 운영자·가게 관리자 화면과 요금 판단에 쓴다.
 *
 *   usage:v1:<가게>:<YYYY-MM>   { 칸 → 수 }   (서비스 전체 키, 가게는 키 이름에 직접)
 *
 * 칸 이름은 부르는 곳이 정한다: dm(1:1 메시지), group(모임 단체방 메시지), meet(모임 만들기),
 * apply(모임 신청), like(좋아요), match(매칭), report(신고) …
 * 달은 한국 시간 기준. 세는 실패가 요청을 막지 않는다(kv.ts가 실패를 삼킴).
 */

const KEEP_SECONDS = 400 * 24 * 60 * 60;
const KST_MS = 9 * 60 * 60 * 1000;

export function monthOf(ms: number): string {
  return new Date(ms + KST_MS).toISOString().slice(0, 7);
}

/** 그 달 1일 0시(한국 시간)의 ms. */
export function monthStart(month: string): number {
  return Date.parse(`${month}-01T00:00:00Z`) - KST_MS;
}

const usageKey = (tenant: string, month: string) => `usage:v1:${tenant}:${month}`;

/** 지금 요청의 가게에 더한다. */
export async function countUsage(amounts: Record<string, number>, now = Date.now(), tenant = currentTenant()): Promise<void> {
  await kvHashIncrMany(usageKey(tenant, monthOf(now)), amounts, KEEP_SECONDS);
}

export type UsageMonth = { month: string; counts: Record<string, number>; activeMembers: number };

/** 최근 몇 달(이번 달부터 거꾸로). activeMembers = 그 달에 쓴 회원 수(마지막 사용 기준이라 지난달은 적게 나올 수 있음). */
export async function readUsage(tenant: string, months = 3, now = Date.now()): Promise<UsageMonth[]> {
  const members = await listTenantMembers(tenant, 5000);
  const list: string[] = [];
  let cursor = monthOf(now);
  for (let i = 0; i < months; i += 1) {
    list.push(cursor);
    cursor = monthOf(monthStart(cursor) - 1);
  }
  return Promise.all(
    list.map(async (month, index) => {
      const from = monthStart(month);
      const to = index === 0 ? Infinity : monthStart(list[index - 1]);
      return {
        month,
        counts: await kvHashGetAll(usageKey(tenant, month)),
        activeMembers: members.filter((m) => m.lastSeen >= from && m.lastSeen < to).length,
      };
    }),
  );
}
