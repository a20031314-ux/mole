import { postAction } from "@community/core/api.ts";
import type { Availability, Booking, BusyBlock, PresenceStatus } from "./availability";

/** 앱 → /api/ideas/time(가용 시간 타임라인·회의 자동 계획). 동작 설명은 라우트 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/time", { action, ...body });

export type TeamMember = {
  id: string;
  name: string;
  me: boolean;
  tz: string | null;
  week: string | null;
  busy: BusyBlock[];
  calendar: boolean;
  status: PresenceStatus;
  holdUntil: number | null;
};
export type BookingView = Booking & { byName: string; attendeeNames: string[]; mine: boolean; canCancel: boolean };
export type TeamState = { members: TeamMember[]; bookings: BookingView[]; now: number };
export type SlotView = { start: number; end: number; missing: string[] };
export type Invite = { ics: string; google: string };

export const timeApi = {
  me: () => call<{ avail: Availability | null; status: PresenceStatus; now: number }>("me"),
  save: (tz: string, week: string) => call<{ avail: Availability }>("save", { tz, week }),
  calendar: (url: string) => call<{ avail: Availability }>("calendar", { url }),
  sync: () => call<{ avail: Availability | null }>("calendar.sync"),
  team: (id: string) => call<TeamState>("team", { id }),
  suggest: (id: string, attendees: string[], minutes: number, days = 7) => call<{ slots: SlotView[]; unknown: string[] }>("suggest", { id, attendees, minutes, days }),
  book: (id: string, input: { title: string; start: number; minutes: number; attendees: string[]; voiceBlock?: string }) => call<{ booking: BookingView } & Invite>("book", { id, ...input }),
  cancel: (id: string, bookingId: string) => call<{ ok: true }>("cancel", { id, bookingId }),
  ics: (id: string, bookingId: string) => call<Invite>("ics", { id, bookingId }),
};

/** .ics 파일 받기(브라우저) — 휴대폰은 캘린더 앱이 열린다. */
export function downloadIcs(ics: string, name: string): void {
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name.replace(/[\\/:*?"<>|]/g, "").slice(0, 40) || "meeting"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
