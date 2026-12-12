"use client";

import type { PresenceStatus, SlotKind } from "@/lib/ideas/availability";

/** 시간표 칸 색(흑백 테마 토큰만): 업무 = 강조 흰색, 집중 = 글자색 반, 개인 = 흐린 회색. 바쁨은 빗금. */
export const KIND_CELL: Record<SlotKind, string> = {
  work: "bg-marigold/85",
  focus: "bg-ink/40",
  personal: "bg-muted/25",
};
export const BUSY_CELL = "bg-[repeating-linear-gradient(135deg,var(--muted)_0_2px,transparent_2px_6px)]";
export const KIND_LABEL: Record<SlotKind, string> = { work: "업무", focus: "집중", personal: "개인" };
export const STATUS_LABEL: Record<PresenceStatus, string> = { work: "업무 중", focus: "집중", personal: "개인 시간", busy: "일정 중", off: "자리 비움" };
const STATUS_DOT: Record<PresenceStatus, string> = {
  work: "bg-marigold",
  focus: "border border-ink bg-transparent",
  personal: "bg-muted/50",
  busy: BUSY_CELL + " border border-muted",
  off: "border border-line bg-transparent",
};

/** 화면 요일 순서: 월~일. */
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAME = ["일", "월", "화", "수", "목", "금", "토"];

export function StatusDot({ status }: { status: PresenceStatus }) {
  return <span aria-hidden className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[status]}`} />;
}

/** 이 브라우저의 시간대. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul";
  } catch {
    return "Asia/Seoul";
  }
}

const FALLBACK_TZ = ["Asia/Seoul", "Asia/Tokyo", "Asia/Shanghai", "Asia/Singapore", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];
export function timeZones(current: string): string[] {
  let all: string[] = FALLBACK_TZ;
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone");
    if (supported?.length) all = supported;
  } catch {
    /* 옛 브라우저 */
  }
  return all.includes(current) ? all : [current, ...all];
}

export const hhmm = (slot: number) => `${String(Math.floor(slot / 2)).padStart(2, "0")}:${slot % 2 ? "30" : "00"}`;

/** 절대 시각 → 이 브라우저 시각 글("12/14(월) 14:00"). */
export function whenLocal(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}(${DAY_NAME[d.getDay()]}) ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
