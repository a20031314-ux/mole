/**
 * 프로젝트 공개 채팅(`ideas` 모듈) — 사용자 화면의 "채팅" 칸. 회의가 없을 때도 늘 열려 있는 한 줄기 대화. 순수 함수만.
 *
 * - 가게 회원 누구나 글. 건의(바꿔 달라는 말)는 표시하고, 구조도에서 "고치자"로 오면 대상(ref)이 붙는다.
 * - 도배 막기: 한 사람 3초에 한 글, 건의는 하루 10개. 멤버(진행자)는 제한 없음.
 * - 멤버: 숨기기, 글 → 요청(쓴 사람 이름으로, 대상 그대로). 회의가 열리면 사용자 화면은 회의실을 먼저 보인다.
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
};

export const PUBLIC_CHAT_LIMITS = { text: 300, messages: 1000, gapMs: 3000, suggestsPerDay: 10 } as const;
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
