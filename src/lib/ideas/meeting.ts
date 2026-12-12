/**
 * 공개회의실(`ideas` 모듈) — 만드는 사람들이 회의하고, 누구나 보면서 채팅·건의를 남긴다. 순수 함수만.
 *
 * - 음성·영상은 만들지 않는다: 외부 방송 주소(유튜브 라이브·디스코드 등)를 붙인다. 유튜브는 화면 안에 끼운다.
 * - 진행자 = 카드 멤버. 회의 열기·끝내기, 글 숨기기, 사람 막기(이 회의에서만), 글 → 요청, 데모 띄우기.
 * - 도배 막기: 한 사람 3초에 한 글, 건의는 회의당 5개.
 * - 끝나면 요약(진행자가 고치거나 AI 초안)과 만든 요청이 기록으로 남는다.
 */

import type { Clean } from "./room.ts";

export type MeetingKind = "chat" | "suggest";
export type MeetingMessage = {
  id: string;
  author: string;
  text: string;
  at: number;
  kind: MeetingKind;
  hidden: boolean;
  /** 이 글로 만든 요청. */
  requestId: string | null;
};

/** AI(또는 진행자)가 채팅·건의에서 묶은 요청 초안. 진행자가 확인해야 요청이 된다. */
export type MeetingDraft = { id: string; text: string; from: string[] };

export type Meeting = {
  id: string;
  title: string;
  /** 방송 주소(https). "" = 없음(채팅만). */
  streamUrl: string;
  host: string;
  startedAt: number;
  endedAt: number | null;
  /** 지금 띄운 데모: "self" 또는 https. "" = 없음. */
  demoUrl: string;
  muted: string[];
  messages: MeetingMessage[];
  drafts: MeetingDraft[];
  /** 이 회의에서 만든 요청 id. */
  requests: string[];
  summary: string;
};

/** 끝난 회의 기록 한 줄(목록용). */
export type MeetingRecord = {
  id: string;
  title: string;
  startedAt: number;
  endedAt: number;
  summary: string;
  requests: number;
  messages: number;
  /** 참여한 계정(진행자 + 글을 쓴 사람) — 프로필 이력에 회의 참여로 센다. 예전 기록에는 없음. */
  people?: string[];
};

export const MEETING_LIMITS = { title: 60, message: 300, messages: 2000, gapMs: 3000, suggests: 5, summary: 2000, drafts: 20, records: 30 } as const;

const squash = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function cleanMeetingTitle(value: unknown): Clean<string> {
  const title = squash(value, MEETING_LIMITS.title);
  return title ? { ok: true, value: title } : { ok: false, error: "EMPTY_TEXT" };
}

/** 방송 주소: https만. "" = 없음. */
export function cleanStreamUrl(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { ok: true, value: "" };
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? { ok: true, value: url.toString() } : { ok: false, error: "BAD_URL" };
  } catch {
    return { ok: false, error: "BAD_URL" };
  }
}

/** 유튜브 주소 → 끼워 넣을 주소(youtube-nocookie). 유튜브가 아니면 "". */
export function youtubeEmbed(streamUrl: string): string {
  let url: URL;
  try {
    url = new URL(streamUrl);
  } catch {
    return "";
  }
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id = "";
  if (host === "youtu.be") id = url.pathname.slice(1);
  else if (host === "youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v") ?? "";
    else {
      const m = /^\/(?:live|embed|shorts)\/([^/]+)/.exec(url.pathname);
      id = m?.[1] ?? "";
    }
  }
  return /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1` : "";
}

export function newMeeting(input: { id: string; title: string; streamUrl: string; host: string; now: number }): Meeting {
  return { id: input.id, title: input.title, streamUrl: input.streamUrl, host: input.host, startedAt: input.now, endedAt: null, demoUrl: "", muted: [], messages: [], drafts: [], requests: [], summary: "" };
}

export const isLive = (m: Meeting | null): m is Meeting => Boolean(m && m.endedAt === null);

/** 글 남기기 검사 + 더하기. 진행자는 간격·건의 수 제한을 받지 않는다. */
export function postMessage(
  meeting: Meeting,
  input: { id: string; author: string; text: unknown; kind: unknown; now: number; host: boolean },
): Clean<{ meeting: Meeting; message: MeetingMessage }> {
  if (!isLive(meeting)) return { ok: false, error: "MEET_ENDED" };
  if (meeting.muted.includes(input.author)) return { ok: false, error: "MEET_MUTED" };
  const text = squash(input.text, MEETING_LIMITS.message);
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  const kind: MeetingKind = input.kind === "suggest" ? "suggest" : "chat";
  const mine = meeting.messages.filter((m) => m.author === input.author);
  if (!input.host) {
    const last = mine.at(-1);
    if (last && input.now - last.at < MEETING_LIMITS.gapMs) return { ok: false, error: "MEET_SLOW" };
    if (kind === "suggest" && mine.filter((m) => m.kind === "suggest").length >= MEETING_LIMITS.suggests) return { ok: false, error: "MEET_SUGGESTS" };
  }
  const message: MeetingMessage = { id: input.id, author: input.author, text, at: input.now, kind, hidden: false, requestId: null };
  return { ok: true, value: { meeting: { ...meeting, messages: [...meeting.messages, message].slice(-MEETING_LIMITS.messages) }, message } };
}

export function recordOf(meeting: Meeting): MeetingRecord {
  return {
    id: meeting.id,
    title: meeting.title,
    startedAt: meeting.startedAt,
    endedAt: meeting.endedAt ?? meeting.startedAt,
    summary: meeting.summary,
    requests: meeting.requests.length,
    messages: meeting.messages.filter((m) => !m.hidden).length,
    people: [...new Set([meeting.host, ...meeting.messages.map((m) => m.author)])],
  };
}

/** AI에 넘길 회의 글(숨긴 글·이미 요청이 된 글 빼고, 최근 200개). 사람 이름 대신 번호. */
export function transcriptOf(meeting: Meeting, onlyOpen: boolean): { lines: string; ids: string[] } {
  const shown = meeting.messages.filter((m) => !m.hidden && (!onlyOpen || !m.requestId)).slice(-200);
  const people = new Map<string, number>();
  const lines = shown.map((m, i) => {
    if (!people.has(m.author)) people.set(m.author, people.size + 1);
    return `[${i}] ${m.kind === "suggest" ? "건의" : "채팅"} · 사람${people.get(m.author)}: ${m.text}`;
  });
  return { lines: lines.join("\n"), ids: shown.map((m) => m.id) };
}

export function draftPrompt(title: string, transcript: string): string {
  return [
    `프로젝트 공개회의 "${title}"의 채팅과 건의입니다. 앱·서비스를 이렇게 바꿔 달라는 의견을 찾아, 비슷한 것끼리 묶어 요청 초안으로 만드세요.`,
    "규칙: 잡담·인사·질문만 있는 글은 빼세요. 요청 하나는 한국어 한두 문장, 무엇을 어떻게 바꾸자는지. 최대 8개.",
    '답은 JSON만: {"drafts":[{"text":"요청 글","from":[글 번호,...]}]}',
    "",
    transcript,
  ].join("\n");
}

/** AI 답 → 초안(글 번호를 메시지 id로). 모양이 틀리면 빈 목록. */
export function parseDrafts(reply: string, ids: string[], newId: () => string): MeetingDraft[] {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  if (!json) return [];
  let body: unknown;
  try {
    body = JSON.parse(json);
  } catch {
    return [];
  }
  const drafts = (body as { drafts?: unknown })?.drafts;
  if (!Array.isArray(drafts)) return [];
  return drafts.slice(0, 8).flatMap((d) => {
    const r = d as { text?: unknown; from?: unknown };
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 500) : "";
    const from = (Array.isArray(r.from) ? r.from : []).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < ids.length).map((n) => ids[n]);
    return text ? [{ id: newId(), text, from: [...new Set(from)] }] : [];
  });
}

export function summaryPrompt(title: string, transcript: string, requests: string[]): string {
  return [
    `프로젝트 공개회의 "${title}"의 기록입니다. 나중에 온 사람이 읽을 회의 요약을 한국어로 쓰세요.`,
    "형식: 세 부분, 각 줄은 '- '로 시작. '결정' / '남은 일' / '나온 요청'. 없는 부분은 '- 없음'. 사람 이름은 쓰지 말고, 전체 600자 안.",
    "",
    "회의 중 만든 요청:",
    ...(requests.length > 0 ? requests.map((r) => `- ${r}`) : ["- 없음"]),
    "",
    "채팅:",
    transcript,
  ].join("\n");
}
