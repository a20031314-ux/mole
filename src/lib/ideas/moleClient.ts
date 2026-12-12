import type { RevenueMonth } from "./moleRevenue.ts";
import { postAction } from "@community/core/api.ts";
import type { JobStatus, MoleClaim, MoleEvent, MolePolicy, MoleRates, Payout, Settlement } from "./mole";

/** 앱 → /api/ideas/mole. 동작 설명은 app/api/ideas/mole/route.ts 머리 주석. */
const call = <T>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/mole", { action, ...body });

export type MolePerson = { id: string; name: string; units: number; pending: number };
export type ClaimView = MoleClaim & { name: string; text: string };
export type MoleCardView = { policy: MolePolicy; owner: boolean; claims: ClaimView[]; cashAllowed: boolean; terms: string[]; people: MolePerson[]; settlements: Settlement[] };
export type MoleHistory = { name: string; units: number; closed: number; events: Omit<MoleEvent, "account">[] };

export type BidderView = { id: string; name: string; ask: number; note: string; score: number; picked: number; done: number; rating: number | null; value: number };
export type JobView = {
  id: string;
  title: string;
  due: string;
  status: JobStatus;
  at: number;
  pick?: { id: string; name: string; units: number };
  rating?: number;
  bids: number;
  mine?: { ask: number; note: string };
  list?: BidderView[];
};

export type MoleSource = { tenant: string; by: string; at: number };
export type RevenueView = { source: MoleSource | null; months: RevenueMonth[]; tenants: { id: string; name: string }[] };

export const moleApi = {
  card: (card: string) => call<MoleCardView>("card", { card }),
  history: (card: string, account: string) => call<MoleHistory>("history", { card, account }),
  policy: (card: string, next: { on?: boolean; share?: number; rates?: Partial<MoleRates>; payout?: Payout }) => call<{ policy: MolePolicy }>("policy", { card, ...next }),
  grant: (card: string, to: string, units: number, reason: string) => call<{ ok: true }>("grant", { card, to, units, reason }),
  /** revenue를 비우면(null) 그달 자동 매출로. */
  settle: (card: string, month: string, revenue: number | null) => call<{ settlement: Settlement }>("settle", { card, month, revenue: revenue ?? "" }),
  revenue: (card: string) => call<RevenueView>("revenue", { card }),
  revenueLink: (card: string, tenant: string) => call<{ source: MoleSource | null }>("revenue.link", { card, tenant }),
  revenueUnlink: (card: string) => call<{ source: null }>("revenue.unlink", { card }),
  claim: (card: string, ref: string, ask: number) => call<{ ok: true }>("claim", { card, ref, ask }),
  claimAgree: (card: string, ref: string, agree: boolean) => call<{ ok: true }>("claim.agree", { card, ref, agree }),
  claimAnswer: (card: string, ref: string, account: string, answer: "accept" | "reject" | "counter", counter?: number) => call<{ ok: true }>("claim.answer", { card, ref, account, answer, counter }),
  jobs: (card: string) => call<{ owner: boolean; jobs: JobView[] }>("jobs", { card }),
  bid: (card: string, job: string, ask: number, note: string) => call<{ ok: true }>("bid", { card, job, ask, note }),
  unbid: (card: string, job: string) => call<{ ok: true }>("unbid", { card, job }),
  offerAnswer: (card: string, job: string, agree: boolean) => call<{ ok: true }>("offer.answer", { card, job, agree }),
  jobAdd: (card: string, title: string, due: string) => call<{ ok: true }>("job.add", { card, title, due }),
  jobPick: (card: string, job: string, account: string, units?: number) => call<{ ok: true }>("job.pick", { card, job, account, units }),
  jobDone: (card: string, job: string, rating: number) => call<{ ok: true }>("job.done", { card, job, rating }),
  jobClose: (card: string, job: string) => call<{ ok: true }>("job.close", { card, job }),
};
