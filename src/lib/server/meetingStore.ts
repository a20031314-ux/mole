import { randomBytes } from "node:crypto";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import type { Clean } from "../ideas/room.ts";
import {
  MEETING_LIMITS,
  cleanMeetingTitle,
  cleanStreamUrl,
  isLive,
  newMeeting,
  postMessage,
  recordOf,
  type Meeting,
  type MeetingDraft,
  type MeetingMessage,
  type MeetingRecord,
} from "../ideas/meeting.ts";
import { cleanDemoUrl } from "../ideas/room.ts";

/**
 * 공개회의실 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *
 *   ideas:v1:meet:<카드>   지금(또는 마지막) 회의 — 글 최근 2000개
 *   ideas:v1:meets:<카드>  끝난 회의 기록[](최근 30, 요약·만든 요청 수·글 수)
 *
 * 읽고 → 고치고 → 쓰기라 같은 순간 두 글이 겹치면 하나가 빠질 수 있다(방 대화와 같음). 사람이 많아지면 목록 자료형(LPUSH)이나 실시간 서비스로 옮긴다.
 */

const meetKey = (cardId: string) => `ideas:v1:meet:${cardId}`;
const recordsKey = (cardId: string) => `ideas:v1:meets:${cardId}`;
const newId = () => randomBytes(8).toString("hex");

export async function readMeeting(cardId: string): Promise<Meeting | null> {
  return kvGetJson<Meeting>(meetKey(cardId));
}

export async function listMeetingRecords(cardId: string): Promise<MeetingRecord[]> {
  return (await kvGetJson<MeetingRecord[]>(recordsKey(cardId))) ?? [];
}

async function update(cardId: string, change: (m: Meeting) => Clean<Meeting>): Promise<Clean<Meeting>> {
  const meeting = await readMeeting(cardId);
  if (!isLive(meeting)) return { ok: false, error: "MEET_ENDED" };
  const result = change(meeting);
  if (result.ok) await kvSetJson(meetKey(cardId), result.value);
  return result;
}

export async function openMeeting(cardId: string, host: string, input: { title: unknown; streamUrl: unknown }, now = Date.now()): Promise<Clean<Meeting>> {
  if (isLive(await readMeeting(cardId))) return { ok: false, error: "MEET_LIVE" };
  const title = cleanMeetingTitle(input.title);
  if (!title.ok) return title;
  const stream = cleanStreamUrl(input.streamUrl);
  if (!stream.ok) return stream;
  const meeting = newMeeting({ id: newId(), title: title.value, streamUrl: stream.value, host, now });
  await kvSetJson(meetKey(cardId), meeting);
  return { ok: true, value: meeting };
}

export async function sayInMeeting(cardId: string, author: string, input: { text: unknown; kind: unknown }, host: boolean, now = Date.now()): Promise<Clean<MeetingMessage>> {
  const out: { message?: MeetingMessage } = {};
  const result = await update(cardId, (m) => {
    const posted = postMessage(m, { id: newId(), author, text: input.text, kind: input.kind, now, host });
    if (!posted.ok) return posted;
    out.message = posted.value.message;
    return { ok: true, value: posted.value.meeting };
  });
  if (!result.ok) return result;
  return out.message ? { ok: true, value: out.message } : { ok: false, error: "MEET_ENDED" };
}

export function hideMeetingMessage(cardId: string, msgId: string, hidden: boolean) {
  return update(cardId, (m) =>
    m.messages.some((x) => x.id === msgId) ? { ok: true, value: { ...m, messages: m.messages.map((x) => (x.id === msgId ? { ...x, hidden } : x)) } } : { ok: false, error: "NOT_FOUND" },
  );
}

/** 이 회의에서만 막기. 막으면 그 사람 글도 숨긴다. */
export function muteInMeeting(cardId: string, account: string, on: boolean) {
  return update(cardId, (m) => ({
    ok: true,
    value: {
      ...m,
      muted: on ? [...new Set([...m.muted, account])] : m.muted.filter((a) => a !== account),
      messages: on ? m.messages.map((x) => (x.author === account ? { ...x, hidden: true } : x)) : m.messages,
    },
  }));
}

export function setMeetingDemo(cardId: string, url: unknown) {
  return update(cardId, (m) => {
    const demo = cleanDemoUrl(url);
    return demo.ok ? { ok: true, value: { ...m, demoUrl: demo.value } } : demo;
  });
}

/** 글(들) → 요청을 만들었다고 적기. */
export function linkRequest(cardId: string, requestId: string, msgIds: string[]) {
  return update(cardId, (m) => ({
    ok: true,
    value: {
      ...m,
      requests: [...new Set([...m.requests, requestId])],
      messages: m.messages.map((x) => (msgIds.includes(x.id) ? { ...x, requestId } : x)),
    },
  }));
}

export function setDrafts(cardId: string, drafts: MeetingDraft[]) {
  return update(cardId, (m) => ({ ok: true, value: { ...m, drafts: drafts.slice(0, MEETING_LIMITS.drafts) } }));
}

export function dropDraft(cardId: string, draftId: string) {
  return update(cardId, (m) => ({ ok: true, value: { ...m, drafts: m.drafts.filter((d) => d.id !== draftId) } }));
}

/** 끝내기: 요약을 적고 기록 목록 맨 앞에. */
export async function closeMeeting(cardId: string, summary: string, now = Date.now()): Promise<Clean<Meeting>> {
  const result = await update(cardId, (m) => ({ ok: true, value: { ...m, endedAt: now, drafts: [], summary: summary.trim().slice(0, MEETING_LIMITS.summary) } }));
  if (!result.ok) return result;
  const records = (await listMeetingRecords(cardId)).filter((r) => r.id !== result.value.id);
  await kvSetJson(recordsKey(cardId), [recordOf(result.value), ...records].slice(0, MEETING_LIMITS.records));
  return result;
}

/** 끝난 회의 요약 고치기(기록 목록도 같이). */
export async function saveMeetingSummary(cardId: string, meetingId: string, summary: unknown): Promise<Clean<MeetingRecord[]>> {
  const text = typeof summary === "string" ? summary.trim().slice(0, MEETING_LIMITS.summary) : "";
  const records = await listMeetingRecords(cardId);
  if (!records.some((r) => r.id === meetingId)) return { ok: false, error: "NOT_FOUND" };
  const next = records.map((r) => (r.id === meetingId ? { ...r, summary: text } : r));
  await kvSetJson(recordsKey(cardId), next);
  const current = await readMeeting(cardId);
  if (current?.id === meetingId) await kvSetJson(meetKey(cardId), { ...current, summary: text });
  return { ok: true, value: next };
}
