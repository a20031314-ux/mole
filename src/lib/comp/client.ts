import { postAction } from "@community/core/api.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import type { LearnClass } from "../learn/rules";
import type { CompFormat, CompState, Competition } from "./rules";

/** 화면 → /api/comp(가게 관리자·코치). 서버 동작 설명은 app/api/comp/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/comp", { action, ...body });

export type StoredComp = Competition & { rev: number; share: string | null };
export type CompSummary = { id: string; name: string; day: string; format: CompFormat; players: number; state: CompState; champion: string | null; at: number };
export type Roster = { classes: LearnClass[]; counts: Record<string, number> };
type One = { comp: StoredComp };

export const compApi = {
  list: () => call<{ comps: CompSummary[]; roster: Roster }>("list"),
  get: (id: string) => call<One>("get", { id }),
  create: (input: { name: string; day: string; format: CompFormat; groupCount: number; advance: number }) => call<One>("create", input),
  update: (comp: StoredComp, patch: Partial<Pick<Competition, "name" | "day" | "format" | "groupCount" | "advance">>) => call<One>("update", { id: comp.id, rev: comp.rev, ...patch }),
  setPlayers: (comp: StoredComp, text: string) => call<One>("players.set", { id: comp.id, rev: comp.rev, text }),
  roster: (comp: StoredComp, classIds: string[]) => call<One>("players.roster", { id: comp.id, rev: comp.rev, classIds }),
  draw: (comp: StoredComp, mode: "order" | "shuffle") => call<One>("draw", { id: comp.id, rev: comp.rev, mode }),
  reset: (comp: StoredComp) => call<One>("reset", { id: comp.id, rev: comp.rev }),
  result: (comp: StoredComp, match: string, sa: number | null, sb: number | null, winner?: string) => call<One>("result", { id: comp.id, rev: comp.rev, match, sa, sb, winner }),
  startKnockout: (comp: StoredComp) => call<One>("knockout.start", { id: comp.id, rev: comp.rev }),
  undoKnockout: (comp: StoredComp) => call<One>("knockout.undo", { id: comp.id, rev: comp.rev }),
  share: (comp: StoredComp, on: boolean) => call<One>("share", { id: comp.id, on }),
  remove: (comp: StoredComp) => call<{ ok: true }>("remove", { id: comp.id }),
};

export const compViewUrl = (key: string) => `${window.location.origin}${withTenantQuery(`/comp?k=${encodeURIComponent(key)}`)}`;
export type CompPublic = Competition;
export const compViewApi = { view: (key: string) => postAction<{ place: string; comp: CompPublic }>("/api/comp/view", { action: "view", key }) };
