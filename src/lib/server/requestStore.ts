import { randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { cleanRef, type Clean } from "../ideas/room.ts";
import {
  REQUEST_KINDS,
  REQUEST_LIMITS,
  REQUEST_STATUSES,
  cleanRequestText,
  mergeRequests,
  requestsToday,
  type RequestKind,
  type RequestStatus,
  type RoomRequest,
} from "../ideas/requests.ts";

/**
 * 프로젝트 요청 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *
 *   ideas:v1:reqs:<카드>   요청[](최근 500개)
 *   ideas:v1:tried:<카드>  데모를 써 본 계정[](최근 5000명) — 공감 무게에 쓴다
 */

const reqsKey = (cardId: string) => `ideas:v1:reqs:${cardId}`;
const triedKey = (cardId: string) => `ideas:v1:tried:${cardId}`;
const newId = () => randomBytes(8).toString("hex");

export async function listRequests(cardId: string): Promise<RoomRequest[]> {
  return (await kvGetJson<RoomRequest[]>(reqsKey(cardId))) ?? [];
}

async function update(cardId: string, change: (list: RoomRequest[]) => Clean<RoomRequest[]>): Promise<Clean<RoomRequest[]>> {
  const result = change(await listRequests(cardId));
  if (result.ok) await kvSetJson(reqsKey(cardId), result.value);
  return result;
}

function patch(list: RoomRequest[], id: string, change: (r: RoomRequest) => RoomRequest): Clean<RoomRequest[]> {
  if (!list.some((r) => r.id === id)) return { ok: false, error: "NOT_FOUND" };
  return { ok: true, value: list.map((r) => (r.id === id ? change(r) : r)) };
}

/** 요청 남기기: 하루 10개까지(회의 진행자가 회의 글로 만드는 것은 빼고 — limit false). 오래된 끝난 요청부터 밀려난다. */
export function addRequest(cardId: string, author: string, input: { text: unknown; kind: unknown; ref: unknown }, now = Date.now(), limit = true) {
  return update(cardId, (list) => {
    const text = cleanRequestText(input.text);
    if (!text.ok) return text;
    if (limit && requestsToday(list, author, now) >= REQUEST_LIMITS.perDay) return { ok: false, error: "TOO_MANY_POSTS" };
    const kind: RequestKind = REQUEST_KINDS.includes(input.kind as RequestKind) ? (input.kind as RequestKind) : "change";
    const ref = cleanRef(input.ref);
    const request: RoomRequest = { id: newId(), author, text: text.value, kind, ...(ref ? { ref } : {}), at: now, likes: [], parent: null, pinned: false, status: "open", taker: null, taskId: null };
    let next = [...list, request];
    while (next.length > REQUEST_LIMITS.requests) {
      const old = next.findIndex((r) => r.status === "done" || r.status === "closed");
      next = next.filter((_, i) => i !== (old >= 0 ? old : 0));
    }
    return { ok: true, value: next };
  });
}

/** 공감 켜고 끄기. 내 요청에는 못 누른다(남긴 사람은 이미 "공감한 사람 수"에 들어감). */
export function likeRequest(cardId: string, id: string, account: string) {
  return update(cardId, (list) => {
    const target = list.find((r) => r.id === id);
    if (!target) return { ok: false, error: "NOT_FOUND" };
    if (target.author === account) return { ok: false, error: "OWN_POST" };
    return patch(list, id, (r) => ({ ...r, likes: r.likes.includes(account) ? r.likes.filter((a) => a !== account) : [...r.likes, account] }));
  });
}

export function mergeRequest(cardId: string, id: string, into: string) {
  return update(cardId, (list) => mergeRequests(list, id, into));
}

export function pinRequest(cardId: string, id: string, on: boolean) {
  return update(cardId, (list) => patch(list, id, (r) => ({ ...r, pinned: on })));
}

/** 상태 바꾸기. open으로 되돌리면 맡은 사람도 비운다(할 일은 방에 그대로). */
export function setRequestStatus(cardId: string, id: string, status: unknown) {
  return update(cardId, (list) => {
    if (!REQUEST_STATUSES.includes(status as RequestStatus)) return { ok: false, error: "BAD_KIND" };
    const next = status as RequestStatus;
    return patch(list, id, (r) => ({ ...r, status: next, ...(next === "open" ? { taker: null, taskId: null } : {}) }));
  });
}

/** 맡기: 대표 요청만. 방 할 일 id를 같이 적는다. */
export function takeRequest(cardId: string, id: string, account: string, taskId: string) {
  return update(cardId, (list) => {
    const target = list.find((r) => r.id === id);
    if (!target) return { ok: false, error: "NOT_FOUND" };
    if (target.status !== "open") return { ok: false, error: "REQ_TAKEN" };
    return patch(list, id, (r) => ({ ...r, status: "taken", taker: account, taskId }));
  });
}

// ── 데모를 써 본 사람 ──

export async function readTried(cardId: string): Promise<Set<string>> {
  return new Set((await kvGetJson<string[]>(triedKey(cardId))) ?? []);
}

export async function markTried(cardId: string, account: string): Promise<void> {
  const list = (await kvGetJson<string[]>(triedKey(cardId))) ?? [];
  if (list.includes(account)) return;
  await kvSetJson(triedKey(cardId), [...list, account].slice(-REQUEST_LIMITS.tried));
}
