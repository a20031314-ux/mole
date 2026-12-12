/**
 * 프로젝트 방 비서 동작(naviActions.ts)의 말 읽기·고르기 — 화면·API 없이(테스트용으로 따로).
 */
import { squash } from "../navi/match.ts";

export type Slot = { start: number; end: number; missing: string[] };

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
export function slotLabel(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 추천 시각 중 고를 것 — 그날(dayOffset)만, 시각(clock)이 있으면 가까운 순. 이 브라우저 시간대로. */
export function pickSlots(slots: Slot[], now: number, dayOffset: number | null, clock: number | null, limit = 3): Slot[] {
  let list = slots;
  if (dayOffset !== null) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + dayOffset);
    const from = day.getTime();
    const to = new Date(from).setDate(day.getDate() + 1);
    list = list.filter((s) => s.start >= from && s.start < to);
  }
  if (clock !== null) {
    const minuteOf = (ms: number) => new Date(ms).getHours() * 60 + new Date(ms).getMinutes();
    list = [...list].sort((a, b) => Math.abs(minuteOf(a.start) - clock) - Math.abs(minuteOf(b.start) - clock) || a.start - b.start);
  }
  // 모두 되는 시각 먼저.
  return [...list].sort((a, b) => a.missing.length - b.missing.length).slice(0, limit);
}

/** 회의 제목 — ‘따옴표’ 안이나 "○○ 회의". 없으면 "회의". */
export function meetingTitle(text: string): string {
  const quoted = text.match(/["“'‘「]([^"”'’」]{1,40})["”'’」]/);
  if (quoted) return quoted[1].trim();
  const named = text.match(/([가-힣A-Za-z0-9]{2,12})\s*(회의|미팅|싱크|리뷰)/);
  if (named && !/(내일|오늘|모레|분|시간|시|랑|하고|와|과)$/.test(named[1])) return `${named[1]} ${named[2]}`;
  return "회의";
}

/** 말 → 블록 종류·이름. "보이스룸·통화·음성" → 통화 블록. */
export const BLOCK_WORDS: { kind: string; title: string; words: string[] }[] = [
  { kind: "voice", title: "보이스룸", words: ["보이스룸", "보이스", "음성", "통화", "voice", "call"] },
  { kind: "chat", title: "채팅", words: ["채팅", "대화방", "chat"] },
  { kind: "checklist", title: "체크리스트", words: ["체크리스트", "체크", "할 일", "todo"] },
  { kind: "notes", title: "메모", words: ["메모", "노트", "문서", "note"] },
];
export function blockOf(text: string): { kind: string; title: string } | null {
  const q = squash(text);
  return BLOCK_WORDS.find((b) => b.words.some((w) => q.includes(squash(w)))) ?? null;
}

