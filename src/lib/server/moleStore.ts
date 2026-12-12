import { randomBytes } from "node:crypto";
import { addCredits } from "@community/core/server/creditStore.ts";
import { kvDelete, kvGetJson, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { walletOfAccount } from "../navi/credits.ts";
import {
  MOLE_LIMITS,
  defaultPolicy,
  eventsOf,
  holdingsOf,
  lastClosed,
  perUnitCredits,
  settle,
  sumUnits,
  type Clean,
  type MoleEvent,
  type MoleGrant,
  type MolePolicy,
  type Settlement,
} from "../ideas/mole.ts";
import { peekRooms } from "./roomStore.ts";
import { listMeetingRecords } from "./meetingStore.ts";

/**
 * mole(기여 지분) 저장소 — 가게마다 따로(TENANT_SCOPED "ideas"). 규칙은 lib/ideas/mole.ts.
 *   ideas:v1:mole:<카드>                 정책 { on, share, rates, payout, at }
 *   ideas:v1:molegrant:<카드>            직접 주기[](새 것 먼저, 500개)
 *   ideas:v1:molesettle:<카드>           정산 기록[](새 것 먼저, 120개) — 사람마다 누적 mole·몫·지급
 *   ideas:v1:molemonth:<카드>:<YYYY-MM>  그달 정산 잠금(두 번 정산하지 않게)
 * mole 수는 저장하지 않고 매번 센다: 마지막 정산의 누적 + 그 뒤 타임라인·회의·직접 주기.
 * 사고팔기·넘기기 동작은 없다. 계정을 지워도 정산 기록은 남긴다(프로젝트 수익 정산 근거).
 */

const policyKey = (card: string) => `ideas:v1:mole:${card}`;
const grantKey = (card: string) => `ideas:v1:molegrant:${card}`;
const settleKey = (card: string) => `ideas:v1:molesettle:${card}`;
const monthKey = (card: string, month: string) => `ideas:v1:molemonth:${card}:${month}`;

/** 현금 지급은 운영자가 서버에서 허락해야(기본 꺼짐). */
export const cashAllowed = () => process.env.MOLE_CASH_PAYOUT?.trim() === "1";

export async function readPolicy(card: string): Promise<MolePolicy> {
  const saved = await kvGetJson<MolePolicy>(policyKey(card));
  const base = defaultPolicy();
  return saved ? { ...base, ...saved, rates: { ...base.rates, ...saved.rates } } : base;
}

export async function writePolicy(card: string, policy: MolePolicy): Promise<void> {
  await kvSetJson(policyKey(card), policy);
}

export async function listGrants(card: string): Promise<MoleGrant[]> {
  return (await kvGetJson<MoleGrant[]>(grantKey(card))) ?? [];
}

export async function addGrant(card: string, grant: Omit<MoleGrant, "id">): Promise<MoleGrant> {
  const row: MoleGrant = { id: randomBytes(5).toString("hex"), ...grant };
  await kvSetJson(grantKey(card), [row, ...(await listGrants(card))].slice(0, MOLE_LIMITS.grants));
  return row;
}

export async function listSettlements(card: string): Promise<Settlement[]> {
  return (await kvGetJson<Settlement[]>(settleKey(card))) ?? [];
}

export type MoleState = { policy: MolePolicy; events: MoleEvent[]; settlements: Settlement[]; holdings: Record<string, number>; pending: Record<string, number> };

/** 카드 하나의 지금 상태. */
export async function moleState(card: string): Promise<MoleState> {
  const [policy, grants, settlements, room, meetings] = await Promise.all([readPolicy(card), listGrants(card), listSettlements(card), peekRooms([card]), listMeetingRecords(card)]);
  const events = eventsOf(policy.rates, room[0]?.timeline ?? [], meetings, grants);
  return { policy, events, settlements, holdings: holdingsOf(settlements, events), pending: sumUnits(events, lastClosed(settlements)) };
}

/** 프로필용 한 프로젝트: 가진 mole · 지난 정산 몫·달 · 받은 합(원) · 지난 정산의 1 mole 값(크레딧, 프로젝트끼리 비교). */
export type MoleHeld = { units: number; lastWon: number; lastMonth: string; paidWon: number; unitCredits: number };

/** 프로필용: 카드마다 그 사람의 mole(켠 카드만). */
export async function molesOf(account: string, cards: string[]): Promise<Map<string, MoleHeld>> {
  const out = new Map<string, MoleHeld>();
  if (cards.length === 0) return out;
  const [policies, grants, settles, rooms, meetings] = await Promise.all([
    Promise.all(cards.map(readPolicy)),
    Promise.all(cards.map(listGrants)),
    Promise.all(cards.map(listSettlements)),
    peekRooms(cards),
    Promise.all(cards.map(listMeetingRecords)),
  ]);
  cards.forEach((card, i) => {
    if (!policies[i].on && settles[i].length === 0) return;
    const events = eventsOf(policies[i].rates, rooms[i]?.timeline ?? [], meetings[i], grants[i]);
    const units = holdingsOf(settles[i], events)[account] ?? 0;
    const mine = settles[i].map((s) => s.rows.find((r) => r.account === account)?.won ?? 0);
    out.set(card, { units, lastWon: mine[0] ?? 0, lastMonth: settles[i][0]?.month ?? "", paidWon: mine.reduce((n, x) => n + x, 0), unitCredits: perUnitCredits(settles[i][0]?.perUnit ?? 0) });
  });
  return out;
}

/** 달 정산: 표를 만들고 저장한 뒤, 크레딧 지급이면 사람 지갑에 넣는다. 그달은 한 번만. */
export async function runSettlement(card: string, month: string, revenue: number, by: string, now = Date.now()): Promise<Clean<Settlement>> {
  const state = await moleState(card);
  const made = settle({ month, revenue, policy: state.policy, settlements: state.settlements, events: state.events, closedUntil: now, by, now });
  if (!made.ok) return made;
  if (!(await kvSetJsonIfAbsent(monthKey(card, month), now))) return { ok: false, error: "ALREADY_SETTLED" };
  const latest = await listSettlements(card);
  if (latest.length !== state.settlements.length) {
    await kvDelete([monthKey(card, month)]);
    return { ok: false, error: "TRY_AGAIN" };
  }
  await kvSetJson(settleKey(card), [made.value, ...latest].slice(0, MOLE_LIMITS.settlements));
  if (made.value.payout === "credits") {
    for (const row of made.value.rows) if (row.credits > 0) await addCredits(walletOfAccount(row.account), row.credits);
  }
  return made;
}
