import { NextRequest } from "next/server";
import { after } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { DEFAULT_TENANT, currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { flushHeldLater, notifyLater } from "@/lib/server/notify";
import { labelAgents } from "@/lib/server/agents";
import { cardMembers } from "@/lib/ideas/rules";
import { readCard } from "@/lib/server/ideasStore";
import { addMessage } from "@/lib/server/roomStore";
import { bookingIcs, googleCalendarLink, holdUntil, statusAt, suggestSlots, upcoming, zonedParts, type Availability, type Booking } from "@/lib/ideas/availability";
import {
  addBooking,
  bookedBusy,
  calendarStale,
  cancelBooking,
  holdMessage,
  listBookings,
  readAvailabilities,
  readAvailability,
  saveAvailability,
  setCalendar,
  syncCalendar,
} from "@/lib/server/availabilityStore";

export const dynamic = "force-dynamic";

/**
 * 가용 시간 타임라인·회의 자동 계획(`ideas` 모듈, 로그인 필요). 규칙 lib/ideas/availability.ts, 저장 lib/server/availabilityStore.ts.
 *
 * 내 시간표(프로필)
 *   me                              → { avail(캘린더 주소 포함 — 본인만), status, now }
 *   save { tz, week }               → { avail }   시간대(IANA)·336칸(30분, 일요일 0시부터 w 업무·f 집중·p 개인·. 비움)
 *   calendar { url }                → { avail }   캘린더 비공개 iCal 주소 넣기("" = 끊기) — 바로 한 번 가져옴(구글·아웃룩·iCloud만)
 *   calendar.sync                   → { avail }   다시 가져오기
 * 팀(카드 멤버만, id = 카드)
 *   team { id }                     → { members[{ id, name, tz, week, busy(앞으로 7일 — 시각만, 일정 이름 없음), status, holdUntil, me }], bookings, now }
 *   suggest { id, attendees, minutes, days? } → { slots[{ start, end, missing(이름) }] }   모두 업무 칸이고 바쁘지 않은 시각(이미 잡힌 회의도 피함)
 *   book { id, title, start, minutes, attendees, voiceBlock? } → { booking, ics, google }
 *                                   참석자에게 알림(개인 시간이면 미룸) + 시작 10분 전 알림 + 방 대화에 한 줄. voiceBlock = 공간 보이스룸 블록 id
 *   cancel { id, bookingId }        잡은 사람·카드 만든 사람 — 참석자에게 알림
 *   ics { id, bookingId }           → { ics, google }   캘린더 초대 파일 다시 받기
 * 캘린더 주소는 본인에게만 보이고, 다른 멤버에게는 바쁜 시각만 간다.
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const statusOf = (error: string) => (error === "NOT_FOUND" ? 404 : error === "NOT_ALLOWED" ? 403 : error === "TOO_MANY_BOOKINGS" ? 429 : error === "BOOKING_OVERLAP" ? 409 : 400);
const WEEK_DAYS = ["일", "월", "화", "수", "목", "금", "토"];

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"])));
}

/** 알림·대화에 쓸 시각 글: "12/14(월) 14:00" — 받는 사람 시간대로. */
function whenText(ms: number, tz: string): string {
  const p = zonedParts(ms, tz);
  return `${p.m}/${p.d}(${WEEK_DAYS[p.day]}) ${String(Math.floor(p.minute / 60)).padStart(2, "0")}:${String(p.minute % 60).padStart(2, "0")}`;
}

const ownView = (a: Availability | null) => a;

function bookingView(b: Booking, names: Map<string, string>, me: string, creator: string) {
  return {
    ...b,
    byName: names.get(b.by) ?? "알 수 없음",
    attendeeNames: b.attendees.map((a) => names.get(a) ?? "알 수 없음"),
    mine: b.attendees.includes(me),
    canCancel: b.by === me || creator === me,
  };
}

/** 오래된 캘린더는 응답 뒤에 다시 가져온다(다음에 열 때 반영). */
function syncStaleLater(rows: [string, Availability | null][], now: number) {
  const stale = rows.filter(([, a]) => calendarStale(a, now)).map(([id]) => id);
  if (stale.length === 0) return;
  const tenantId = currentTenant();
  after(() => runWithTenant(tenantId, async () => {
    for (const id of stale.slice(0, 8)) await syncCalendar(id, Date.now()).catch((error) => console.warn("[time] 캘린더 가져오기 실패", error));
  }));
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const me = auth.accountId;
  const now = Date.now();
  const action = str(body.action);
  flushHeldLater();

  if (action === "me") {
    const avail = await readAvailability(me);
    syncStaleLater([[me, avail]], now);
    return jsonWithCors(request, { avail: ownView(avail), status: avail ? statusAt(avail, now) : "off", now });
  }
  if (action === "save") {
    const result = await saveAvailability(me, { tz: body.tz, week: body.week }, now);
    return result.ok ? jsonWithCors(request, { avail: result.value }) : bad(request, result.error);
  }
  if (action === "calendar") {
    const result = await setCalendar(me, body.url, now);
    return result.ok ? jsonWithCors(request, { avail: result.value }) : bad(request, result.error);
  }
  if (action === "calendar.sync") {
    return jsonWithCors(request, { avail: await syncCalendar(me, now) });
  }

  // ── 팀(카드 멤버) ──
  const card = await readCard(str(body.id));
  if (!card) return bad(request, "NOT_FOUND", 404);
  const members = cardMembers(card);
  if (!members.includes(me)) return bad(request, "NOT_MEMBER", 403);
  const [avails, bookings] = await Promise.all([readAvailabilities(members), listBookings(card.id)]);

  if (action === "team") {
    syncStaleLater([...avails.entries()], now);
    const names = await namesOf([...members, ...bookings.map((b) => b.by)]);
    const horizon = now + 7 * 86_400_000;
    return jsonWithCors(request, {
      members: members.map((id) => {
        const a = avails.get(id) ?? null;
        return {
          id,
          name: names.get(id) ?? "알 수 없음",
          me: id === me,
          tz: a?.tz ?? null,
          week: a?.week ?? null,
          busy: a ? a.busy.filter((b) => b.end > now && b.start < horizon).map((b) => ({ start: b.start, end: b.end })) : [],
          calendar: Boolean(a?.calendarUrl),
          status: a ? statusAt(a, now) : "off",
          holdUntil: holdUntil(a, now),
        };
      }),
      bookings: upcoming(bookings, now).map((b) => bookingView(b, names, me, card.creator)),
      now,
    });
  }

  if (action === "suggest") {
    const attendees = (Array.isArray(body.attendees) ? body.attendees : []).filter((a): a is string => typeof a === "string" && members.includes(a));
    if (attendees.length === 0) return bad(request, "NO_ATTENDEES");
    const days = Math.max(1, Math.min(14, Number(body.days) || 7));
    const people = attendees.map((id) => {
      const a = avails.get(id) ?? null;
      return { id, avail: a ? { ...a, busy: [...a.busy, ...bookedBusy(bookings, id)] } : null };
    });
    const slots = suggestSlots({ people, from: now, minutes: Number(body.minutes) || 30, days });
    const names = await namesOf(attendees);
    return jsonWithCors(request, {
      slots: slots.map((s) => ({ start: s.start, end: s.end, missing: s.missing.map((id) => names.get(id) ?? "알 수 없음") })),
      unknown: attendees.filter((id) => !avails.get(id)).map((id) => names.get(id) ?? "알 수 없음"),
    });
  }

  const origin = request.nextUrl.origin;
  const tenantId = currentTenant();
  const roomUrl = `${origin}/?${tenantId === DEFAULT_TENANT ? "" : `t=${encodeURIComponent(tenantId)}&`}card=${card.id}`;
  const invite = (b: Booking) => ({
    ics: bookingIcs(b, { url: roomUrl, place: `${card.title} 회의실`, now, domain: request.nextUrl.hostname }),
    google: googleCalendarLink(b, `${card.title} 회의실 · ${roomUrl}`),
  });

  if (action === "book") {
    const result = await addBooking(card.id, me, body, members, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const b = result.value;
    const tzOf = (id: string) => avails.get(id)?.tz ?? "Asia/Seoul";
    const minutes = Math.round((b.end - b.start) / 60_000);
    await addMessage(card.id, me, `📅 ${b.title} · ${whenText(b.start, tzOf(me))} · ${minutes}분`, now);
    // 잡혔다는 알림(개인 시간이면 미뤄짐) — 사람마다 자기 시간대로.
    for (const id of b.attendees) {
      if (id === me) continue;
      notifyLater([id], { body: `📅 ${card.title} · ${b.title} · ${whenText(b.start, tzOf(id))}`, tag: `ideas-sched-${b.id}`, url: roomUrl.replace(origin, "") });
    }
    // 시작 10분 전 알림은 시각이 뜻이라 미루지 않는다.
    const remindAt = Math.max(now, b.start - 10 * 60_000);
    for (const id of b.attendees) await holdMessage(id, remindAt, { title: card.title, body: `곧 시작 · ${b.title} · ${whenText(b.start, tzOf(id))}`, url: roomUrl.replace(origin, ""), tag: `ideas-sched-${b.id}` }, { cardId: card.id, id: b.id });
    const names = await namesOf([...b.attendees, me]);
    return jsonWithCors(request, { booking: bookingView(b, names, me, card.creator), ...invite(b) });
  }

  if (action === "cancel") {
    const result = await cancelBooking(card.id, str(body.bookingId), me, card.creator === me);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const b = result.value;
    for (const id of b.attendees) {
      if (id === me) continue;
      notifyLater([id], { body: `취소 · ${card.title} · ${b.title} · ${whenText(b.start, avails.get(id)?.tz ?? "Asia/Seoul")}`, tag: `ideas-sched-${b.id}`, url: roomUrl.replace(origin, "") }, undefined, { hold: false });
    }
    return jsonWithCors(request, { ok: true });
  }

  if (action === "ics") {
    const b = bookings.find((x) => x.id === str(body.bookingId) && !x.canceled);
    if (!b) return bad(request, "NOT_FOUND", 404);
    return jsonWithCors(request, invite(b));
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
