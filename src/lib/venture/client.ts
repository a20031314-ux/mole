import { postAction } from "@community/core/api.ts";
import type { Dividend, Holding, HoldingView, NavPoint, Order, PerfMonth, Progress, Reward, VentureProject } from "./rules";

/** 앱 → /api/venture. 서버 동작 설명은 app/api/venture/route.ts 머리 주석. 결제 창은 lib/pay/client.ts payInvoice. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/venture", { action, ...body });

export type VentureHome = {
  project: VentureProject;
  progress: Progress;
  rewards: (Reward & { left: number | null })[];
  orders: Order[];
  ready: boolean;
  holding: (HoldingView & { dividends: Dividend[] }) | null;
  series: NavPoint[];
  nav: number | null;
  today: string;
};

export type VentureAdminView = {
  project: VentureProject;
  progress: Progress;
  orders: (Order & { name?: string })[];
  holdings: (Holding & { name?: string; view: HoldingView })[];
  perf: PerfMonth[];
  dividends: (Dividend & { name?: string })[];
  capital: number;
  nav: number;
  today: string;
};

export const ventureApi = {
  home: () => call<VentureHome>("home"),
  order: (rewardId: string) => call<{ order: Order; invoiceId: string }>("order", { rewardId }),
  cancel: (id: string) => call<{ order: Order }>("cancel", { id }),
};

export const ventureAdmin = {
  get: () => call<VentureAdminView>("admin"),
  save: (input: { title: string; summary: string; goal: number; minPeople: number; deadline: string | null; capital: number | null }) => call<{ project: VentureProject }>("save", input),
  open: (open: boolean) => call<{ project: VentureProject }>("open", { open }),
  saveReward: (reward: Partial<Reward>) => call<{ project: VentureProject }>("reward.save", { reward }),
  removeReward: (id: string) => call<{ project: VentureProject }>("reward.remove", { id }),
  close: (outcome: "launch" | "cancel") => call<{ project: VentureProject; refunded: number; failed: number }>("close", { outcome }),
  saveHolding: (input: { target: string; paid: number; sharePct: number; note: string }) => call<{ ok: true }>("hold.save", input),
  removeHolding: (account: string) => call<{ ok: true }>("hold.remove", { account }),
  savePerf: (input: { month: string; revenue: number; cost: number; note: string }) => call<{ ok: true }>("perf.save", input),
  removePerf: (month: string) => call<{ ok: true }>("perf.remove", { month }),
  dividend: (total: number) => call<{ ok: true }>("dividend", { total }),
};
