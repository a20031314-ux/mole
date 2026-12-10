/**
 * 프로젝트 공개 채팅(`ideas` 모듈) — 사용자 화면의 "채팅" 칸. 회의가 없을 때도 늘 열려 있는 한 줄기 대화. 순수 함수만.
 *
 * - 가게 회원 누구나 글. 건의(바꿔 달라는 말)는 표시하고, 구조도에서 "고치자"로 오면 대상(ref)이 붙는다.
 * - 도배 막기: 한 사람 3초에 한 글, 건의는 하루 10개. 멤버(진행자)는 제한 없음.
 * - 멤버: 숨기기, 글 → 요청(쓴 사람 이름으로, 대상 그대로). 회의가 열리면 사용자 화면은 회의실을 먼저 보인다.
 * - 공감: 가게 회원 누구나 남의 글에(내 글 빼고, 다시 누르면 취소). 공감 2 이상인 글 중 많은 순 3개가 위에 고정 — 작업자가 본다.
 *   요청이 된 글·숨긴 글은 고정에서 빠진다.
 * - 무대: 멤버가 구조도 화면 하나를 띄우면 모두의 무대에 그 화면(보는 사람은 다른 화면으로 넘겨 볼 수 있음).
 */

import type { Clean, RoomRef } from "./room.ts";

export type ChatKind = "chat" | "suggest";
export type PublicChatMessage = {
  id: string;
  author: string;
  text: string;
  at: number;
  kind: ChatKind;
  ref?: RoomRef;
  hidden: boolean;
  requestId: string | null;
  /** 공감한 계정. */
  likes?: string[];
};

export const PUBLIC_CHAT_LIMITS = { text: 300, messages: 1000, gapMs: 3000, suggestsPerDay: 10, topMin: 2, top: 3 } as const;
const DAY = 86_400_000;

export function postChat(
  list: PublicChatMessage[],
  input: { id: string; author: string; text: unknown; kind: unknown; ref?: RoomRef | null; now: number; host: boolean },
): Clean<{ list: PublicChatMessage[]; message: PublicChatMessage }> {
  const text = typeof input.text === "string" ? input.text.replace(/\s+/g, " ").trim().slice(0, PUBLIC_CHAT_LIMITS.text) : "";
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  const kind: ChatKind = input.kind === "suggest" || input.ref ? "suggest" : "chat";
  if (!input.host) {
    const mine = list.filter((m) => m.author === input.author);
    const last = mine.at(-1);
    if (last && input.now - last.at < PUBLIC_CHAT_LIMITS.gapMs) return { ok: false, error: "MEET_SLOW" };
    if (kind === "suggest" && mine.filter((m) => m.kind === "suggest" && input.now - m.at < DAY).length >= PUBLIC_CHAT_LIMITS.suggestsPerDay) return { ok: false, error: "CHAT_SUGGESTS" };
  }
  const message: PublicChatMessage = { id: input.id, author: input.author, text, at: input.now, kind, ...(input.ref ? { ref: input.ref } : {}), hidden: false, requestId: null };
  return { ok: true, value: { list: [...list, message].slice(-PUBLIC_CHAT_LIMITS.messages), message } };
}

/** 공감 넣기/빼기. 내 글에는 못 한다. */
export function toggleLike(list: PublicChatMessage[], msgId: string, account: string): Clean<{ list: PublicChatMessage[]; on: boolean }> {
  const msg = list.find((m) => m.id === msgId);
  if (!msg || msg.hidden) return { ok: false, error: "NOT_FOUND" };
  if (msg.author === account) return { ok: false, error: "OWN_POST" };
  const likes = msg.likes ?? [];
  const on = !likes.includes(account);
  const next = on ? [...likes, account] : likes.filter((a) => a !== account);
  return { ok: true, value: { list: list.map((m) => (m.id === msgId ? { ...m, likes: next } : m)), on } };
}

/** 위에 고정할 글: 숨기지 않았고 아직 요청이 안 된 글 중 공감 topMin 이상, 많은 순(같으면 최근) top개. */
export function topAgreed(list: PublicChatMessage[]): PublicChatMessage[] {
  return list
    .filter((m) => !m.hidden && !m.requestId && (m.likes?.length ?? 0) >= PUBLIC_CHAT_LIMITS.topMin)
    .sort((a, b) => (b.likes?.length ?? 0) - (a.likes?.length ?? 0) || b.at - a.at)
    .slice(0, PUBLIC_CHAT_LIMITS.top);
}
