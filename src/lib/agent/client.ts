import { postAction } from "@community/core/api.ts";
import type { AgentItem, ClaudeKeyKind } from "./chat";

/** 앱 → /api/ideas/agent. 서버 동작 설명은 app/api/ideas/agent/route.ts 머리 주석. */
const call = (action: string, body: Record<string, unknown>) => postAction<AgentView>("/api/ideas/agent", { action, ...body });

export type AgentView = {
  key: { kind: ClaudeKeyKind; tail: string; github: boolean } | null;
  session: {
    repo: string;
    branch: string;
    state: "preparing" | "ready" | "failed";
    error: string;
    running: boolean;
    items: AgentItem[];
    pr: { number: number; url: string } | null;
  } | null;
  repo: string;
  hosted: boolean;
  hosting: boolean;
  ready: boolean;
  canTransfer: boolean;
};

export type ConnectInput = { claude?: string; github?: string; mode: "hosted" | "own"; repo?: string };

export const agentApi = {
  status: (id: string) => call("status", { id }),
  connect: (id: string, input: ConnectInput) => call("connect", { id, ...input }),
  say: (id: string, text: string) => call("say", { id, text }),
  poll: (id: string) => call("poll", { id }),
  pr: (id: string) => call("pr", { id }),
  disconnect: (id: string, all = false) => call("disconnect", { id, all }),
  transfer: (id: string, to: string) => postAction<{ ok: true; to: string }>("/api/ideas/agent", { action: "transfer", id, to }),
};
