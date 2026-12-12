import { postAction } from "@community/core/api.ts";
import type { BlockData, ChecklistItem, Space, VoiceSignal } from "./space";

/** 앱 → /api/ideas/space. 동작 설명은 app/api/ideas/space/route.ts 머리 주석. */
const call = <T,>(action: string, id: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/space", { action, id, ...body });

export type SpaceView = { space: Space; history: { at: number; name: string; pages: number }[]; aiReady: boolean; me: string; name: string };
export type SpaceChatView = { id: string; text: string; at: number; name: string; own: boolean; author: string };
export type VoicePeerView = { id: string; name: string; muted: boolean; me: boolean };

export const spaceApi = {
  get: (id: string) => call<SpaceView>("get", id),
  publicView: (id: string) => call<{ space: Space | null; name: string }>("public", id),
  version: (id: string) => call<{ at: number }>("version", id),
  save: (id: string, space: Space, base: number) => call<{ space: Space }>("save", id, { space, base }),
  restore: (id: string, at: number) => call<{ space: Space }>("restore", id, { at }),
  generate: (id: string, prompt: string, pageId?: string) => call<{ space: Space; pageId: string; via: "ai" | "recipe" }>("generate", id, { prompt, ...(pageId ? { pageId } : {}) }),
  data: (id: string, block: string) => call<{ data: BlockData }>("data", id, { block }),
  notes: (id: string, block: string, notes: string) => call<{ data: BlockData }>("notes", id, { block, notes }),
  items: (id: string, block: string, items: ChecklistItem[]) => call<{ data: BlockData }>("items", id, { block, items }),
  kv: (id: string, block: string, key: string, value: unknown) => call<{ data: BlockData }>("kv", id, { block, key, value }),
  chat: (id: string, block: string, since: number) => call<{ messages: SpaceChatView[] }>("chat", id, { block, since }),
  say: (id: string, block: string, text: string) => call<{ ok: true }>("chat.say", id, { block, text }),
  voicePoll: (id: string, block: string, muted: boolean) => call<{ peers: VoicePeerView[]; signals: VoiceSignal[] }>("voice.poll", id, { block, muted }),
  voiceSignal: (id: string, block: string, to: string, type: VoiceSignal["type"], data: unknown) => call<{ ok: true }>("voice.signal", id, { block, to, type, data }),
  voiceLeave: (id: string, block: string) => call<{ ok: true }>("voice.leave", id, { block }),
};
