import { postAction } from "@community/core/api.ts";
import type { MoleEvent, MolePolicy, MoleRates, Payout, Settlement } from "./mole";

/** 앱 → /api/ideas/mole. 동작 설명은 app/api/ideas/mole/route.ts 머리 주석. */
const call = <T>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/mole", { action, ...body });

export type MolePerson = { id: string; name: string; units: number; pending: number };
export type MoleCardView = { policy: MolePolicy; owner: boolean; cashAllowed: boolean; terms: string[]; people: MolePerson[]; settlements: Settlement[] };
export type MoleHistory = { name: string; units: number; events: Omit<MoleEvent, "account">[] };

export const moleApi = {
  card: (card: string) => call<MoleCardView>("card", { card }),
  history: (card: string, account: string) => call<MoleHistory>("history", { card, account }),
  policy: (card: string, next: { on?: boolean; share?: number; rates?: Partial<MoleRates>; payout?: Payout }) => call<{ policy: MolePolicy }>("policy", { card, ...next }),
  grant: (card: string, to: string, units: number, reason: string) => call<{ ok: true }>("grant", { card, to, units, reason }),
  settle: (card: string, month: string, revenue: number) => call<{ settlement: Settlement }>("settle", { card, month, revenue }),
};
