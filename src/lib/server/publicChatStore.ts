import { randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { cleanRef, type Clean } from "../ideas/room.ts";
import { postChat, type PublicChatMessage } from "../ideas/publicChat.ts";

/**
 * 프로젝트 공개 채팅 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *   ideas:v1:pchat:<카드>  글[](최근 1000)
 * 읽고 → 고치고 → 쓰기(방 대화·회의와 같음). 3초마다 새 글을 불러온다.
 */

const key = (cardId: string) => `ideas:v1:pchat:${cardId}`;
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
