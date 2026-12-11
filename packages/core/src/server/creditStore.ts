import { kvGetNumber, kvHashGetAll, kvHashIncrMany, kvIncrBy } from "./kv.ts";
import { countUsage, monthOf } from "./usageStore.ts";

/**
 * 크레딧 지갑 — 돈이 드는 기능(AI 호출 등)을 부를 때 미리 정한 크레딧을 깎는다.
 *
 * 지갑 하나 = 앱이 정한 단위(팀·방·프로젝트 카드 등). 지갑 id는 부르는 곳이 정하고 코어는 뜻을 모른다.
 * 크레딧은 두 칸이다.
 *   - 무료: 달마다 `monthlyFree`만큼. 남은 것은 다음 달로 넘어가지 않는다. 먼저 쓴다.
 *   - 충전: 결제·관리자 지급으로 더한 것. 달이 바뀌어도 남는다.
 *
 *   credit:v1:bal:<지갑>              충전 잔액(숫자)                       (가게별)
 *   credit:v1:free:<지갑>:<YYYY-MM>   그 달 쓴 무료 크레딧(숫자, 한국 시간)   (가게별, 40일)
 *   credit:v1:day:<지갑>:<YYYY-MM-DD> 그날 쓴 크레딧(해시: 기능 이름 → 양)    (가게별, 100일) — 사용 추이·소진 예상
 *
 * 깎기는 INCRBY로 먼저 빼고, 모자라면 되돌린다(동시에 두 번 불러도 잔액이 음수로 남지 않음).
 * 저장소가 실패하면 kv.ts가 0을 돌려주므로 기능을 막지 않는다(사용량 표시는 틀릴 수 있음).
 * 쓴 양은 가게 사용량(usage:v1)에 `credit`(합계)으로도 센다.
 */

const FREE_KEEP_SECONDS = 40 * 24 * 60 * 60;
const DAY_KEEP_SECONDS = 100 * 24 * 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_MS = 9 * 60 * 60 * 1000;

/** 한국 날짜 YYYY-MM-DD. */
export function creditDayOf(ms: number): string {
  return new Date(ms + KST_MS).toISOString().slice(0, 10);
}

const balKey = (wallet: string) => `credit:v1:bal:${wallet}`;
const freeKey = (wallet: string, month: string) => `credit:v1:free:${wallet}:${month}`;
const dayKey = (wallet: string, day: string) => `credit:v1:day:${wallet}:${day}`;
const cleanLabel = (label: string) => (/^[A-Za-z0-9_.-]{1,40}$/.test(label) ? label : "etc");

export function isWalletId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function whole(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export type CreditBalance = { free: number; paid: number; total: number };

/** 지금 남은 크레딧. free = 이번 달 남은 무료. */
export async function readCredits(wallet: string, monthlyFree: number, now = Date.now()): Promise<CreditBalance> {
  if (!isWalletId(wallet)) return { free: 0, paid: 0, total: 0 };
  const [used, paid] = await Promise.all([kvGetNumber(freeKey(wallet, monthOf(now))), kvGetNumber(balKey(wallet))]);
  const free = Math.max(0, whole(monthlyFree) - Math.max(0, used));
  const left = Math.max(0, paid);
  return { free, paid: left, total: free + left };
}

/** 어디서 얼마를 뺐나 — 되돌릴 때 그대로 넘긴다. */
export type CreditTake = { wallet: string; month: string; free: number; paid: number; day: string; label: string };

export type CreditSpend = { ok: true; take: CreditTake; balance: CreditBalance } | { ok: false; error: "CREDITS_SHORT" | "BAD_WALLET"; balance: CreditBalance };

/** cost만큼 깎는다(무료 먼저). 모자라면 아무것도 깎지 않고 CREDITS_SHORT. cost 0은 늘 통과. label = 기능 이름(그날 기록의 칸). */
export async function spendCredits(wallet: string, cost: number, monthlyFree: number, now = Date.now(), label = "etc"): Promise<CreditSpend> {
  const empty = { free: 0, paid: 0, total: 0 };
  if (!isWalletId(wallet)) return { ok: false, error: "BAD_WALLET", balance: empty };
  const amount = whole(cost);
  const limit = whole(monthlyFree);
  const month = monthOf(now);
  const day = creditDayOf(now);
  const tag = cleanLabel(label);
  if (amount === 0) return { ok: true, take: { wallet, month, free: 0, paid: 0, day, label: tag }, balance: await readCredits(wallet, limit, now) };

  // 무료 칸에서 먼저 가져간다. 넘친 만큼은 무료 칸에 되돌리고 충전 칸에서 뺀다.
  const usedAfter = await kvIncrBy(freeKey(wallet, month), amount, FREE_KEEP_SECONDS);
  const over = Math.min(amount, Math.max(0, usedAfter - limit));
  if (over > 0) await kvIncrBy(freeKey(wallet, month), -over, FREE_KEEP_SECONDS);
  const fromFree = amount - over;
  let fromPaid = 0;
  if (over > 0) {
    const paidAfter = await kvIncrBy(balKey(wallet), -over);
    if (paidAfter < 0) {
      await kvIncrBy(balKey(wallet), over);
      if (fromFree > 0) await kvIncrBy(freeKey(wallet, month), -fromFree, FREE_KEEP_SECONDS);
      return { ok: false, error: "CREDITS_SHORT", balance: await readCredits(wallet, limit, now) };
    }
    fromPaid = over;
  }
  await Promise.all([countUsage({ credit: amount }, now), kvHashIncrMany(dayKey(wallet, day), { [tag]: amount }, DAY_KEEP_SECONDS)]);
  return { ok: true, take: { wallet, month, free: fromFree, paid: fromPaid, day, label: tag }, balance: await readCredits(wallet, limit, now) };
}

/** 기능이 실패했을 때 spendCredits가 뺀 만큼 그대로 돌려준다. */
export async function refundCredits(take: CreditTake): Promise<void> {
  if (!isWalletId(take.wallet)) return;
  const free = whole(take.free);
  const paid = whole(take.paid);
  if (free > 0) await kvIncrBy(freeKey(take.wallet, take.month), -free, FREE_KEEP_SECONDS);
  if (paid > 0) await kvIncrBy(balKey(take.wallet), paid);
  if (free + paid > 0) {
    await countUsage({ credit: -(free + paid) });
    if (take.day) await kvHashIncrMany(dayKey(take.wallet, take.day), { [cleanLabel(take.label)]: -(free + paid) }, DAY_KEEP_SECONDS);
  }
}

export type CreditDay = { day: string; byLabel: Record<string, number>; total: number };

/** 최근 days일(오늘 포함, 오래된 날부터) 날마다 기능별로 쓴 크레딧. 최대 90일. */
export async function readCreditDays(wallet: string, days: number, now = Date.now()): Promise<CreditDay[]> {
  if (!isWalletId(wallet)) return [];
  const count = Math.min(90, Math.max(1, whole(days)));
  const list = Array.from({ length: count }, (_, i) => creditDayOf(now - (count - 1 - i) * DAY_MS));
  return Promise.all(
    list.map(async (day) => {
      const raw = await kvHashGetAll(dayKey(wallet, day));
      const byLabel = Object.fromEntries(Object.entries(raw).filter(([, v]) => v > 0));
      return { day, byLabel, total: Object.values(byLabel).reduce((sum, v) => sum + v, 0) };
    }),
  );
}

/** 최근 days일 평균 속도로 남은 크레딧을 다 쓰는 데 걸리는 날 수. 쓴 게 없으면 null. */
export function daysUntilEmpty(left: number, history: CreditDay[]): number | null {
  const spent = history.reduce((sum, d) => sum + d.total, 0);
  if (spent <= 0 || history.length === 0) return null;
  return Math.floor(Math.max(0, left) / (spent / history.length));
}

/** 충전 칸에 더한다(결제 확인·관리자 지급). 새 충전 잔액을 돌려준다. */
export async function addCredits(wallet: string, amount: number): Promise<number> {
  if (!isWalletId(wallet)) return 0;
  const add = whole(amount);
  if (add === 0) return Math.max(0, await kvGetNumber(balKey(wallet)));
  return kvIncrBy(balKey(wallet), add);
}
