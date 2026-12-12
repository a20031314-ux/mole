import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRem, kvZRevRange } from "@community/core/server/kv.ts";
import type { PushMessage } from "@community/core/server/pushStore.ts";
import {
  AVAIL_LIMITS,
  cleanBooking,
  cleanCalendarUrl,
  cleanWeek,
  emptyAvailability,
  mergeBusy,
  parseIcsBusy,
  validTimeZone,
  type Availability,
  type Booking,
  type Clean,
} from "../ideas/availability.ts";

/**
 * 가용 시간 타임라인 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *
 *   ideas:v1:avail:<계정>        시간표(시간대·336칸)·캘린더 주소·가져온 바쁜 시간
 *   ideas:v1:sched:<카드>        회의 예약[](최근 50 — 제목·시각·참석자·회의실 블록·취소)
 *   ideas:v1:held                미룬 알림(정렬 집합, 점수 = 보낼 시각, 멤버 = 알림 id)
 *   ideas:v1:heldmsg:<id>        미룬 알림 한 개 { account, message } (8일)
 *   ideas:v1:heldlock:<id>       보내는 중 표시(두 요청이 같은 알림을 두 번 보내지 않게, 10분)
 */

const availKey = (account: string) => `ideas:v1:avail:${account}`;
const schedKey = (cardId: string) => `ideas:v1:sched:${cardId}`;
const HELD = "ideas:v1:held";
const heldMsgKey = (id: string) => `ideas:v1:heldmsg:${id}`;
const heldLockKey = (id: string) => `ideas:v1:heldlock:${id}`;
const newId = () => randomBytes(8).toString("hex");
const DAY = 86_400_000;

export async function readAvailability(account: string): Promise<Availability | null> {
  const a = await kvGetJson<Availability>(availKey(account));
  return a ? { ...emptyAvailability(a.tz, a.at), ...a } : null;
}

export async function readAvailabilities(accounts: string[]): Promise<Map<string, Availability | null>> {
  if (accounts.length === 0) return new Map();
  const rows = await kvGetJsonMany<Availability>(accounts.map(availKey));
  return new Map(accounts.map((id, i) => [id, rows[i] ? { ...emptyAvailability(rows[i]!.tz, rows[i]!.at), ...rows[i]! } : null]));
}

export async function saveAvailability(account: string, input: { tz: unknown; week: unknown }, now: number): Promise<Clean<Availability>> {
  if (!validTimeZone(input.tz)) return { ok: false, error: "BAD_TZ" };
  const week = cleanWeek(input.week);
  if (!week.ok) return week;
  const old = (await readAvailability(account)) ?? emptyAvailability(input.tz, now);
  const next: Availability = { ...old, tz: input.tz, week: week.value, at: now };
  await kvSetJson(availKey(account), next);
  return { ok: true, value: next };
}

export async function forgetAvailability(account: string): Promise<void> {
  await kvDelete([availKey(account)]);
}

// ── 캘린더 가져오기 ──────────────────────────────────────────────────

/** 서버가 캘린더 주소를 읽는다(5초, 2MB). 테스트는 fetcher를 바꿔 끼운다. */
export type CalendarFetcher = (url: string) => Promise<string>;
export const fetchCalendar: CalendarFetcher = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error", headers: { accept: "text/calendar" } });
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  const text = await res.text();
  if (!text.includes("BEGIN:VCALENDAR")) throw new Error("NOT_ICS");
  return text.slice(0, 2_000_000);
};

/** 30분 넘게 지났으면 다시 가져올 때. */
export const calendarStale = (a: Availability | null, now: number) => Boolean(a?.calendarUrl && (!a.syncedAt || now - a.syncedAt > 30 * 60_000));

export async function syncCalendar(account: string, now: number, fetcher: CalendarFetcher = fetchCalendar): Promise<Availability | null> {
  const a = await readAvailability(account);
  if (!a?.calendarUrl) return a;
  let next: Availability;
  try {
    const text = await fetcher(a.calendarUrl);
    const busy = parseIcsBusy(text, { from: now - DAY, to: now + AVAIL_LIMITS.busyDays * DAY, tz: a.tz });
    next = { ...a, busy, syncedAt: now, syncError: "" };
  } catch (error) {
    next = { ...a, syncedAt: now, syncError: error instanceof Error && error.message === "NOT_ICS" ? "NOT_ICS" : "FETCH_FAILED" };
  }
  // 가져오는 동안 사람이 시간표를 고쳤을 수 있다 — 바쁜 시간 칸만 덮는다.
  const latest = (await readAvailability(account)) ?? a;
  if (latest.calendarUrl !== a.calendarUrl) return latest;
  const merged = { ...latest, busy: next.busy, syncedAt: next.syncedAt, syncError: next.syncError };
  await kvSetJson(availKey(account), merged);
  return merged;
}

/** 캘린더 주소 넣기·끊기(끊으면 가져온 바쁜 시간도 지움). 넣으면 바로 한 번 가져온다. */
export async function setCalendar(account: string, url: unknown, now: number, fetcher: CalendarFetcher = fetchCalendar): Promise<Clean<Availability>> {
  const clean = cleanCalendarUrl(url);
  if (!clean.ok) return clean;
  const old = (await readAvailability(account)) ?? emptyAvailability("Asia/Seoul", now);
  const next: Availability = { ...old, calendarUrl: clean.value, busy: [], syncedAt: null, syncError: "", at: now };
  await kvSetJson(availKey(account), next);
  if (!clean.value) return { ok: true, value: next };
  return { ok: true, value: (await syncCalendar(account, now, fetcher)) ?? next };
}

// ── 회의 예약 ────────────────────────────────────────────────────────

export async function listBookings(cardId: string): Promise<Booking[]> {
  return (await kvGetJson<Booking[]>(schedKey(cardId))) ?? [];
}

export async function addBooking(cardId: string, by: string, input: Record<string, unknown>, members: string[], now: number): Promise<Clean<Booking>> {
  const clean = cleanBooking(input, { members, now });
  if (!clean.ok) return clean;
  const list = await listBookings(cardId);
  const live = list.filter((b) => !b.canceled && b.end > now);
  if (live.length >= 20) return { ok: false, error: "TOO_MANY_BOOKINGS" };
  if (live.some((b) => b.start < clean.value.end && clean.value.start < b.end && b.attendees.some((a) => clean.value.attendees.includes(a)))) return { ok: false, error: "BOOKING_OVERLAP" };
  const booking: Booking = { id: newId(), ...clean.value, by, at: now, canceled: false };
  // 끝난 지 30일 지난 것은 버리고 최근 50개.
  const kept = [...list.filter((b) => b.end > now - 30 * DAY), booking].slice(-50);
  await kvSetJson(schedKey(cardId), kept);
  return { ok: true, value: booking };
}

/** 취소: 잡은 사람이나 카드 만든 사람. */
export async function cancelBooking(cardId: string, bookingId: string, me: string, isCreator: boolean): Promise<Clean<Booking>> {
  const list = await listBookings(cardId);
  const target = list.find((b) => b.id === bookingId);
  if (!target || target.canceled) return { ok: false, error: "NOT_FOUND" };
  if (target.by !== me && !isCreator) return { ok: false, error: "NOT_ALLOWED" };
  const next = { ...target, canceled: true };
  await kvSetJson(schedKey(cardId), list.map((b) => (b.id === bookingId ? next : b)));
  return { ok: true, value: next };
}

// ── 미룬 알림 ────────────────────────────────────────────────────────

/** booking = 회의 시작 알림이면 그 예약 — 보낼 때 취소됐으면 버린다. */
export type HeldMessage = { account: string; message: PushMessage; booking?: { cardId: string; id: string } };

export async function holdMessage(account: string, deliverAt: number, message: PushMessage, booking?: HeldMessage["booking"]): Promise<void> {
  const id = newId();
  await kvSetJson(heldMsgKey(id), { account, message, ...(booking ? { booking } : {}) } satisfies HeldMessage, 8 * 86400);
  await kvZAdd(HELD, deliverAt, id);
}

/** 보낼 때가 된 미룬 알림을 꺼낸다(꺼낸 것은 목록에서 빠짐). 한 번에 100개까지. */
export async function takeDueHeld(now: number): Promise<HeldMessage[]> {
  const rows = await kvZRevRange(HELD, 0, -1);
  const due = rows.filter((r) => r.score <= now).slice(-100);
  const out: HeldMessage[] = [];
  for (const row of due) {
    if (!(await kvSetJsonIfAbsent(heldLockKey(row.member), 1, 600))) continue;
    const msg = await kvGetJson<HeldMessage>(heldMsgKey(row.member));
    await kvZRem(HELD, row.member);
    await kvDelete([heldMsgKey(row.member)]);
    if (!msg) continue;
    if (msg.booking) {
      const b = (await listBookings(msg.booking.cardId)).find((x) => x.id === msg.booking!.id);
      if (!b || b.canceled) continue;
    }
    out.push(msg);
  }
  return out;
}

/** 바쁜 시간 합치기(캘린더 + 이 방에서 이미 잡힌 회의) — 추천에 넘길 때. */
export function bookedBusy(bookings: Booking[], account: string): { start: number; end: number }[] {
  return mergeBusy(bookings.filter((b) => !b.canceled && b.attendees.includes(account)).map((b) => ({ start: b.start, end: b.end })));
}
