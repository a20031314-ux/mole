import { postAction } from "@community/core/api.ts";
import type { Ambient, BoardId, Persona, ScriptLine } from "./rules";

/** 관리자 화면 → /api/agents. 서버 동작 설명은 app/api/agents/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/agents", { action, ...body });

export type AgentStatusView = {
  active: boolean;
  enabled: boolean;
  demo: boolean;
  moduleOn: boolean;
  aiReady: boolean;
  boards: BoardId[];
  personas: Persona[];
  script: ScriptLine[];
  run: { start: number; next: number } | null;
  queue: number;
  today: number;
  reactsToday: number;
  ambient: Ambient;
  pool: number;
  nextPostAt: number | null;
};

export const agentsApi = {
  status: () => call<{ status: AgentStatusView }>("status"),
  enable: (count: number) => call<{ status: AgentStatusView }>("enable", { count }),
  disable: () => call<{ status: AgentStatusView }>("disable"),
  savePersonas: (personas: Persona[]) => call<{ status: AgentStatusView }>("personas.save", { personas }),
  draftPersonas: (count: number) => call<{ personas: Persona[] }>("personas.draft", { count }),
  generate: (count: number, interests: string[]) => call<{ status: AgentStatusView }>("personas.generate", { count, interests }),
  saveAmbient: (ambient: Ambient) => call<{ status: AgentStatusView }>("ambient.save", { ambient }),
  saveScript: (script: unknown) => call<{ status: AgentStatusView }>("script.save", { script }),
  draftScript: () => call<{ script: ScriptLine[] }>("script.draft"),
  start: () => call<{ status: AgentStatusView }>("start"),
  stop: () => call<{ status: AgentStatusView }>("stop"),
};
