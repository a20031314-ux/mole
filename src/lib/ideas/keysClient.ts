import { postAction } from "@community/core/api.ts";
import type { EnvKeyRow } from "./envScan";

/** 앱 → /api/ideas/keys(프로젝트 방 "만들기 › 키"). 서버 동작은 app/api/ideas/keys/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown>) => postAction<T>("/api/ideas/keys", { action, ...body });

export type KeysView = {
  rows: EnvKeyRow[];
  scan: { at: number; sha: string; files: number; capped: boolean; error: string };
  vercel: { connected: boolean; project: string; tail: string; error: string };
  github: { connected: boolean; via: "room" | "server" | ""; tail: string; error: string };
  vaultReady: boolean;
  summary: { todo: number; total: number; known: boolean };
};

export type KeyEntry = { name: string; value: string; vercel: boolean; github: boolean };
export type SaveResult = {
  results: { name: string; vercel: string; github: string }[];
  redeploy: { ok: boolean; url: string; error: string } | null;
};

export const keysApi = {
  get: (id: string, force = false) => call<KeysView>("keys.get", { id, force }),
  summary: (id: string) => call<{ summary: KeysView["summary"] }>("keys.summary", { id }),
  connectVercel: (id: string, token: string, project: string, team: string) => call<{ ok: true }>("keys.connect.vercel", { id, token, project, team }),
  connectGithub: (id: string, token: string) => call<{ ok: true }>("keys.connect.github", { id, token }),
  disconnect: (id: string, which: "vercel" | "github") => call<{ ok: true }>("keys.disconnect", { id, which }),
  save: (id: string, entries: KeyEntry[], redeploy: boolean) => call<SaveResult>("keys.save", { id, entries, redeploy }),
};
