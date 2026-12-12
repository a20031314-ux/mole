import { randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { cleanRef, type Clean } from "../ideas/room.ts";
import { postChat, toggleLike, type PublicChatMessage } from "../ideas/publicChat.ts";

/**
 * 프로젝트 공개 채팅 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *   ideas:v1:pchat:<카드>   글[](최근 1000, 공감한 계정 포함)
 *   ideas:v1:pstage:<카드>  무대에 띄운 구조도 화면 id("" = 없음)
 * 읽고 → 고치고 → 쓰기(방 대화·회의와 같음). 3초마다 새 글을 불러온다.
 */

const key = (cardId: string) => `ideas:v1:pchat:${cardId}`;
const stageKey = (cardId: string) => `ideas:v1:pstage:${cardId}`;
const newId = () => randomBytes(8).toString("hex");

export async function readChat(cardId: string): Promise<PublicChatMessage[]> {
  return (await kvGetJson<PublicChatMessage[]>(key(cardId))) ?? [];
}

export async function sayInChat(cardId: string, author: string, input: { text: unknown; kind: unknown; ref: unknown }, host: boolean, now = Date.now()): Promise<Clean<PublicChatMessage>> {
  const result = postChat(await readChat(cardId), { id: newId(), author, text: input.text, kind: input.kind, ref: cleanRef(input.ref), now, host });
  if (!result.ok) return result;
  await kvSetJson(key(cardId), result.value.list);
  return { ok: true, value: result.value.message };
}

async function patch(cardId: string, msgId: string, change: (m: PublicChatMessage) => PublicChatMessage): Promise<Clean<PublicChatMessage[]>> {
  const list = await readChat(cardId);
  if (!list.some((m) => m.id === msgId)) return { ok: false, error: "NOT_FOUND" };
  const next = list.map((m) => (m.id === msgId ? change(m) : m));
  await kvSetJson(key(cardId), next);
  return { ok: true, value: next };
}

export const hideChat = (cardId: string, msgId: string, hidden: boolean) => patch(cardId, msgId, (m) => ({ ...m, hidden }));
export const linkChatRequest = (cardId: string, msgId: string, requestId: string) => patch(cardId, msgId, (m) => ({ ...m, requestId }));

export async function likeChat(cardId: string, msgId: string, account: string): Promise<Clean<boolean>> {
  const result = toggleLike(await readChat(cardId), msgId, account);
  if (!result.ok) return result;
  await kvSetJson(key(cardId), result.value.list);
  return { ok: true, value: result.value.on };
}

export async function readStage(cardId: string): Promise<string> {
  return (await kvGetJson<string>(stageKey(cardId))) ?? "";
}

/** 무대에 화면 띄우기(멤버). screen = 구조도 화면 id, "" = 내리기. 모양만 확인(있는 화면인지는 화면이 본다). */
export async function setStage(cardId: string, screen: unknown): Promise<Clean<string>> {
  const id = typeof screen === "string" ? screen.trim().slice(0, 80) : "";
  if (id && !/^[\w.:-]+$/.test(id)) return { ok: false, error: "NOT_FOUND" };
  await kvSetJson(stageKey(cardId), id);
  return { ok: true, value: id };
}
