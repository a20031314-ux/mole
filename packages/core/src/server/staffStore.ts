import { kvGetJson, kvSetJson } from "./kv.ts";
import type { TenantRecord } from "./tenantStore.ts";

/**
 * 가게 직원 역할 — 가게마다 따로(이름공간 `role`, tenant.ts TENANT_SCOPED).
 *
 *   role:v1:staff   [{ id, role, at, by }]   최대 100명
 *
 * 역할은 셋: 관리자(owner = 가게 설정 owners, 운영자가 정함) · 매니저(manager) · 강사·코치(staff).
 * 매니저·강사는 가게 관리자가 정한다. 무엇을 할 수 있는지는 앱이 정한다(src/lib/roles.ts) — 코어는 누가 무슨 역할인지만.
 */

export type StaffRole = "manager" | "staff";
export type TenantRole = "owner" | StaffRole;
export type StaffRow = { id: string; role: StaffRole; at: number; by: string };

const KEY = "role:v1:staff";
const MAX = 100;

export function isStaffRole(value: unknown): value is StaffRole {
  return value === "manager" || value === "staff";
}

export async function readStaff(): Promise<StaffRow[]> {
  return (await kvGetJson<StaffRow[]>(KEY)) ?? [];
}

/** 역할 주기·바꾸기. 같은 사람이면 역할만 바뀜. */
export async function setStaff(id: string, role: StaffRole, by: string, now = Date.now()): Promise<StaffRow[]> {
  const rows = await readStaff();
  const at = rows.findIndex((row) => row.id === id);
  const next = at === -1 ? [...rows, { id, role, at: now, by }] : rows.map((row, i) => (i === at ? { ...row, role } : row));
  await kvSetJson(KEY, next.slice(0, MAX));
  return next;
}

export async function removeStaff(id: string): Promise<StaffRow[]> {
  const next = (await readStaff()).filter((row) => row.id !== id);
  await kvSetJson(KEY, next);
  return next;
}

/** 지금 가게에서 이 계정의 역할. 관리자(owners)가 먼저, 직원 목록, 없으면 null(일반 회원). */
export async function tenantRole(tenant: TenantRecord | null, accountId: string): Promise<TenantRole | null> {
  if (!tenant) return null;
  if (tenant.owners.includes(accountId)) return "owner";
  return (await readStaff()).find((row) => row.id === accountId)?.role ?? null;
}

/** 관리자 + 매니저 — 공지·가입 승인처럼 "운영진"이 하는 일에. */
export async function leaderIds(tenant: TenantRecord | null): Promise<string[]> {
  const managers = (await readStaff()).filter((row) => row.role === "manager").map((row) => row.id);
  return [...new Set([...(tenant?.owners ?? []), ...managers])];
}
