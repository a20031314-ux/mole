import { postAction } from "@community/core/api.ts";
import type { BoardId, Persona, ScriptLine } from "./rules";

/** 관리자 화면 → /api/agents. 서버 동작 설명은 app/api/agents/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/agents", { action, ...body });

export type AgentStatusView = {
  active: boolean;
  demo: boolean;
  moduleOn: boolean;
  aiReady: boolean;
  boards: BoardId[];
  personas: Persona[];
  script: ScriptLine[];
  run: { start: number; next: number } | null;
  queue: number;
  today: number;
};

export const agentsApi = {
  status: () => call<{ status: AgentStatusView }>("status"),
  savePersonas: (personas: Persona[]) => call<{ status: AgentStatusView }>("personas.save", { personas }),
  draftPersonas: () => call<{ personas: Persona[] }>("personas.draft"),
  saveScript: (script: unknown) => call<{ status: AgentStatusView }>("script.save", { script }),
  draftScript: () => call<{ script: ScriptLine[] }>("script.draft"),
  start: () => call<{ status: AgentStatusView }>("start"),
  stop: () => call<{ status: AgentStatusView }>("stop"),
};
