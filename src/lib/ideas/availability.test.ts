import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SLOTS_PER_DAY,
  WEEK_SLOTS,
  bookingIcs,
  cleanBooking,
  cleanCalendarUrl,
  cleanWeek,
  defaultWeek,
  emptyAvailability,
  emptyWeek,
  googleCalendarLink,
  holdUntil,
  paint,
  parseIcsBusy,
  runsOf,
  statusAt,
  suggestSlots,
  zonedToUtc,
  type Availability,
} from "./availability.ts";

// 2026-12-14 = 월요일. 서울 10:00 = UTC 01:00.
const seoul = (d: number, h: number, mi = 0) => Date.UTC(2026, 11, d, h - 9, mi);
const person = (week: string, tz = "Asia/Seoul", busy: Availability["busy"] = []): Availability => ({ ...emptyAvailability(tz, 0), week, busy });

test("시간표 글자: 336칸, w·f·p·.만", () => {
  assert.equal(WEEK_SLOTS, 336);
  assert.ok(cleanWeek(defaultWeek()).ok);
  assert.deepEqual(cleanWeek("w".repeat(10)), { ok: false, error: "BAD_WEEK" });
  assert.deepEqual(cleanWeek("x".repeat(WEEK_SLOTS)), { ok: false, error: "BAD_WEEK" });
  const week = paint(paint(emptyWeek(), 1, 18, 19, "focus"), 1, 20, 35, "work");
  assert.deepEqual(runsOf(week, 1), [
    { from: 18, to: 20, kind: "focus" },
    { from: 20, to: 36, kind: "work" },
  ]);
  assert.deepEqual(runsOf(defaultWeek(), 0), []);
});

test("시간대: 벽시계 ↔ 절대 시각(서울·뉴욕 서머타임)", () => {
  assert.equal(zonedToUtc(2026, 12, 14, 10, 0, "Asia/Seoul"), seoul(14, 10));
  assert.equal(zonedToUtc(2026, 7, 1, 9, 0, "America/New_York"), Date.UTC(2026, 6, 1, 13));
  assert.equal(zonedToUtc(2026, 12, 1, 9, 0, "America/New_York"), Date.UTC(2026, 11, 1, 14));
});

test("지금 상태: 캘린더 바쁨 > 칸, 비면 off", () => {
  const week = paint(paint(defaultWeek(), 1, 36, 43, "personal"), 1, 20, 21, "focus");
  const a = person(week, "Asia/Seoul", [{ start: seoul(14, 14), end: seoul(14, 15) }]);
  assert.equal(statusAt(a, seoul(14, 10, 15)), "focus");
  assert.equal(statusAt(a, seoul(14, 11)), "work");
  assert.equal(statusAt(a, seoul(14, 14, 30)), "busy");
  assert.equal(statusAt(a, seoul(14, 19)), "personal");
  assert.equal(statusAt(a, seoul(14, 23)), "off");
});

test("알림 미루기: 개인 → 다음 업무 칸, 집중 → 집중 끝, 그 밖 지금", () => {
  const week = paint(paint(defaultWeek(), 1, 36, 43, "personal"), 1, 20, 21, "focus");
  const a = person(week);
  assert.equal(holdUntil(a, seoul(14, 19, 10)), seoul(15, 10));
  assert.equal(holdUntil(a, seoul(14, 10, 5)), seoul(14, 11));
  assert.equal(holdUntil(a, seoul(14, 12)), null);
  assert.equal(holdUntil(a, seoul(14, 23)), null);
  assert.equal(holdUntil(null, seoul(14, 19)), null);
  // 업무 칸이 하나도 없으면 미루지 않는다.
  assert.equal(holdUntil(person(paint(emptyWeek(), 1, 36, 43, "personal")), seoul(14, 19)), null);
});

test("회의 추천: 모두 업무 칸인 시각, 하루 둘까지, 바쁨·이미 잡힌 회의는 피함, 시간대가 달라도", () => {
  const a = person(defaultWeek()); // 서울 평일 10~18
  // 도쿄도 같은 시간대 폭(서울과 같은 시각) — 오후 2시부터만 되게.
  const b = person(paint(defaultWeek(), 1, 20, 27, null), "Asia/Tokyo", [{ start: seoul(14, 15), end: seoul(14, 16) }]);
  const rows = suggestSlots({ people: [{ id: "a", avail: a }, { id: "b", avail: b }], from: seoul(14, 9), minutes: 60, days: 2, busy: [{ start: seoul(14, 16), end: seoul(14, 17) }] });
  assert.deepEqual(
    rows.map((r) => [new Date(r.start).toISOString(), r.missing.length]),
    [seoul(14, 14), seoul(14, 17), seoul(15, 10), seoul(15, 11)].map((t) => [new Date(t).toISOString(), 0]),
  );
  assert.ok(rows.every((r) => r.end - r.start === 3_600_000));
});

test("회의 추천: 모두 되는 시각이 없으면 빠지는 사람이 적은 시각, 시간표 없는 사람은 모름", () => {
  const a = person(paint(emptyWeek(), 1, 20, 23, "work"));
  const b = person(paint(emptyWeek(), 1, 30, 33, "work"));
  const rows = suggestSlots({ people: [{ id: "a", avail: a }, { id: "b", avail: b }, { id: "c", avail: null }], from: seoul(14, 0), minutes: 60, days: 1 });
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.missing.length === 1));
  assert.deepEqual(suggestSlots({ people: [{ id: "c", avail: null }], from: seoul(14, 0), minutes: 60 }), []);
});

test("예약: 멤버만, 30일 안, 15~240분", () => {
  const ctx = { members: ["a", "b"], now: seoul(14, 9) };
  const ok = cleanBooking({ title: "  주간  회의 ", start: seoul(14, 14), minutes: 30, attendees: ["a", "x", "a"] }, ctx);
  assert.deepEqual(ok, { ok: true, value: { title: "주간 회의", start: seoul(14, 14), end: seoul(14, 14, 30), attendees: ["a"], voiceBlock: null } });
  assert.deepEqual(cleanBooking({ start: seoul(14, 14), minutes: 5, attendees: ["a"] }, ctx), { ok: false, error: "BAD_SLOT_TIME" });
  assert.deepEqual(cleanBooking({ start: seoul(14, 14), minutes: 30, attendees: ["x"] }, ctx), { ok: false, error: "NO_ATTENDEES" });
  assert.deepEqual(cleanBooking({ start: seoul(14, 8), minutes: 30, attendees: ["a"] }, ctx), { ok: false, error: "BAD_SLOT_TIME" });
});

test("캘린더 초대: ics·구글 링크", () => {
  const b = { id: "bk1", title: "회의, 1차", start: seoul(14, 14), end: seoul(14, 15) };
  const ics = bookingIcs(b, { url: "https://x.app/?card=c", place: "mole 보이스룸", now: seoul(14, 9) });
  assert.match(ics, /DTSTART:20261214T050000Z/);
  assert.match(ics, /SUMMARY:회의\\, 1차/);
  assert.match(googleCalendarLink(b, "d"), /dates=20261214T050000Z%2F20261214T060000Z/);
});

test("캘린더 주소: 알려진 캘린더 서버의 https만", () => {
  assert.equal(cleanCalendarUrl("webcal://p12-caldav.icloud.com/published/2/abc").ok, true);
  assert.equal(cleanCalendarUrl("https://calendar.google.com/calendar/ical/x%40gmail.com/private-abc/basic.ics").ok, true);
  assert.deepEqual(cleanCalendarUrl("https://evil.example/basic.ics"), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanCalendarUrl("http://calendar.google.com/x.ics"), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanCalendarUrl(""), { ok: true, value: "" });
});

test("iCal → 바쁜 시간: UTC·TZID·반복(주간 BYDAY·COUNT)·EXDATE·종일·한가함 빼기", () => {
  const ics = [
    "BEGIN:VCALENDAR",
    "X-WR-TIMEZONE:Asia/Seoul",
    "BEGIN:VEVENT",
    "DTSTART:20261214T050000Z",
    "DTEND:20261214T060000Z",
    "SUMMARY:한 번",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;TZID=Asia/Seoul:20261215T090000",
    "DTEND;TZID=Asia/Seoul:20261215T093000",
    "RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=4",
    "EXDATE;TZID=Asia/Seoul:20261217T090000",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "END:VALARM",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20261216",
    "DTEND;VALUE=DATE:20261217",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "DTSTART:20261216T050000Z",
    "DTEND:20261216T060000Z",
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const busy = parseIcsBusy(ics, { from: seoul(14, 0), to: seoul(28, 0), tz: "UTC" });
  assert.deepEqual(
    busy.map((b) => new Date(b.start).toISOString()),
    [seoul(14, 14), seoul(15, 9), seoul(22, 9), seoul(24, 9)].map((t) => new Date(t).toISOString()),
  );
  assert.equal(statusAt(person(defaultWeek(), "Asia/Seoul", busy), seoul(22, 9, 10)), "busy");
  assert.equal(SLOTS_PER_DAY, 48);
});
