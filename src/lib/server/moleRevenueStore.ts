import { kvDelete, kvGetJson, kvHashGetAll, kvHashIncrMany, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { currentTenant, isTenantId, runWithTenant } from "@community/core/server/tenant.ts";
import { monthIncrement, monthKst, recentMonths, revenueMonth, type RevenueEntry, type RevenueMonth } from "../ideas/moleRevenue.ts";

/**
 * mole 매출 자동 집계 저장소 — 규칙은 lib/ideas/moleRevenue.ts.
 *   molelink:v1:<결제 가게>                 { tenant, card, by, at } — 전체 키(가게 밖): 결제가 난 가게 → 그 매출을 받는 프로젝트(카드가 사는 가게·카드)
 *   ideas:v1:molesrc:<카드>                  { tenant, by, at } — 이 프로젝트에 이은 결제 가게
 *   ideas:v1:molerev:<카드>:<YYYY-MM>        HASH won·n·refund·cur:<통화> — 그달 자동 매출(원, 환불은 뺌)
 *   ideas:v1:moleref:<카드>:<ref>            같은 결제·환불을 두 번 세지 않는 표시(400일)
 * 결제 가게 하나는 프로젝트 하나에만 잇는다. 잇기 전의 결제는 세지 않는다.
 */

export type MoleLink = { tenant: string; card: string; by: string; at: number };
export type MoleSource = { tenant: string; by: string; at: number };

const linkKey = (payTenant: string) => `molelink:v1:${payTenant}`;
const srcKey = (card: string) => `ideas:v1:molesrc:${card}`;
const revKey = (card: string, month: string) => `ideas:v1:molerev:${card}:${month}`;
const refKey = (card: string, ref: string) => `ideas:v1:moleref:${card}:${ref}`;
const REF_TTL = 400 * 24 * 3600;

export async function readSource(card: string): Promise<MoleSource | null> {
  return kvGetJson<MoleSource>(srcKey(card));
}

export async function readLink(payTenant: string): Promise<MoleLink | null> {
  return kvGetJson<MoleLink>(linkKey(payTenant));
}

/** 이 프로젝트(지금 가게의 카드)에 결제 가게를 잇는다. 다른 프로젝트에 이어져 있으면 TENANT_LINKED. */
export async function linkSource(card: string, payTenant: string, by: string, now = Date.now()): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isTenantId(payTenant)) return { ok: false, error: "BAD_TENANT" };
  const tenant = currentTenant();
  const link: MoleLink = { tenant, card, by, at: now };
  const current = await readLink(payTenant);
  if (current && !(current.tenant === tenant && current.card === card)) return { ok: false, error: "TENANT_LINKED" };
  if (!current && !(await kvSetJsonIfAbsent(linkKey(payTenant), link))) return { ok: false, error: "TENANT_LINKED" };
  const old = await readSource(card);
  if (old && old.tenant !== payTenant) await unlinkTenant(old.tenant, card);
  await kvSetJson(srcKey(card), { tenant: payTenant, by, at: now } satisfies MoleSource);
  return { ok: true };
}

async function unlinkTenant(payTenant: string, card: string): Promise<void> {
  const link = await readLink(payTenant);
  if (link && link.tenant === currentTenant() && link.card === card) await kvDelete([linkKey(payTenant)]);
}

export async function unlinkSource(card: string): Promise<void> {
  const old = await readSource(card);
  if (old) await unlinkTenant(old.tenant, card);
  await kvDelete([srcKey(card)]);
}

/** 그 카드의 달 매출에 한 건을 더한다(같은 ref는 한 번만). 지금 가게 = 카드가 사는 가게. */
async function addToCard(card: string, entry: RevenueEntry): Promise<boolean> {
  const inc = monthIncrement(entry);
  if (!inc) return false;
  if (!(await kvSetJsonIfAbsent(refKey(card, entry.ref), entry.at, REF_TTL))) return false;
  await kvHashIncrMany(revKey(card, monthKst(entry.at)), inc);
  return true;
}

/**
 * 결제 가게에서 난 매출 한 건 → 이어진 프로젝트의 달 매출. 이어진 곳이 없으면 아무것도 안 한다.
 * 결제·환불 흐름을 막지 않게 실패는 삼킨다(돌려주는 값만 false).
 */
export async function recordRevenue(payTenant: string, entry: RevenueEntry | null): Promise<boolean> {
  if (!entry || !entry.minor) return false;
  try {
    const link = await readLink(payTenant);
    if (!link) return false;
    return await runWithTenant(link.tenant, () => addToCard(link.card, entry));
  } catch (error) {
    console.warn("[mole-revenue]", payTenant, entry.ref, error);
    return false;
  }
}

export async function readRevenue(card: string, month: string): Promise<RevenueMonth> {
  return revenueMonth(month, await kvHashGetAll(revKey(card, month)));
}

/** 이번 달부터 거꾸로 n달. */
export async function recentRevenue(card: string, now = Date.now(), n = 6): Promise<RevenueMonth[]> {
  return Promise.all(recentMonths(now, n).map((month) => readRevenue(card, month)));
}
