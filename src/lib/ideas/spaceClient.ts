import { postAction } from "@community/core/api.ts";
import type { CardLook } from "./rules";
import type { BlockData, ChecklistItem, Space, VoiceSignal } from "./space";

/** 앱 → /api/ideas/space. 동작 설명은 app/api/ideas/space/route.ts 머리 주석. */
/**
 * 어느 공간 — 글자 하나로(화면의 effect 의존값이 흔들리지 않게): 프로젝트 카드 id, 또는 사람 프로필 "u:<계정>"(profileRef).
 * 카드 id는 16진수라 겹치지 않는다.
 */
export type SpaceScope = string;
export const profileRef = (account: string) => `u:${account}`;
const call = <T>(action: string, scope: SpaceScope, body: Record<string, unknown> = {}) =>
  postAction<T>("/api/ideas/space", { action, ...(scope.startsWith("u:") ? { profile: scope.slice(2) } : { id: scope }), ...body });

export type SpaceView = { space: Space; history: { at: number; name: string; pages: number }[]; aiReady: boolean; me: string; name: string };
export type SpaceTemplateView = { id: string; name: string; at: number; pages: number };
export type ProfileHead = { name: string; skills: string[]; own: boolean };
export type ProjectCardView = { id: string; title: string; status: "forming" | "started" | "archived"; look: CardLook | null };
export type SpaceChatView = { id: string; text: string; at: number; name: string; own: boolean; author: string };
export type VoicePeerView = { id: string; name: string; muted: boolean; me: boolean };

export const spaceApi = {
  get: (scope: SpaceScope) => call<SpaceView>("get", scope),
  publicView: (scope: SpaceScope) => call<{ space: Space | null; name: string; head: ProfileHead | null }>("public", scope),
  version: (scope: SpaceScope) => call<{ at: number }>("version", scope),
  save: (scope: SpaceScope, space: Space, base: number) => call<{ space: Space }>("save", scope, { space, base }),
  restore: (scope: SpaceScope, at: number) => call<{ space: Space }>("restore", scope, { at }),
  templates: (scope: SpaceScope) => call<{ templates: SpaceTemplateView[] }>("templates", scope),
  saveTemplate: (scope: SpaceScope, name: string) => call<{ templates: SpaceTemplateView[] }>("template.save", scope, { name }),
  applyTemplate: (scope: SpaceScope, tpl: string) => call<{ space: Space }>("template.apply", scope, { tpl }),
  dropTemplate: (scope: SpaceScope, tpl: string) => call<{ templates: SpaceTemplateView[] }>("template.drop", scope, { tpl }),
  generate: (scope: SpaceScope, prompt: string, pageId?: string) => call<{ space: Space; pageId: string; via: "ai" | "recipe" }>("generate", scope, { prompt, ...(pageId ? { pageId } : {}) }),
  projects: (scope: SpaceScope, block: string) => call<{ cards: ProjectCardView[] }>("projects", scope, { block }),
  data: (scope: SpaceScope, block: string) => call<{ data: BlockData }>("data", scope, { block }),
  notes: (scope: SpaceScope, block: string, notes: string) => call<{ data: BlockData }>("notes", scope, { block, notes }),
  items: (scope: SpaceScope, block: string, items: ChecklistItem[]) => call<{ data: BlockData }>("items", scope, { block, items }),
  kv: (scope: SpaceScope, block: string, key: string, value: unknown) => call<{ data: BlockData }>("kv", scope, { block, key, value }),
  chat: (scope: SpaceScope, block: string, since: number) => call<{ messages: SpaceChatView[] }>("chat", scope, { block, since }),
  say: (scope: SpaceScope, block: string, text: string) => call<{ ok: true }>("chat.say", scope, { block, text }),
  voicePoll: (scope: SpaceScope, block: string, muted: boolean) => call<{ peers: VoicePeerView[]; signals: VoiceSignal[] }>("voice.poll", scope, { block, muted }),
  voiceSignal: (scope: SpaceScope, block: string, to: string, type: VoiceSignal["type"], data: unknown) => call<{ ok: true }>("voice.signal", scope, { block, to, type, data }),
  voiceLeave: (scope: SpaceScope, block: string) => call<{ ok: true }>("voice.leave", scope, { block }),
};
