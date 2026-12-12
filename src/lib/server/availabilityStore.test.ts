import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { defaultWeek } from "../ideas/availability.ts";
import { addBooking, cancelBooking, holdMessage, readAvailability, saveAvailability, setCalendar, takeDueHeld } from "./availabilityStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 14, 1); // 서울 월 10:00

test("시간표 저장: 시간대·칸 검사, 가게마다 따로", async () => {
  await runWithTenant("t-avail", async () => {
    assert.deepEqual(await saveAvailability("a", { tz: "Mars/Base", week: defaultWeek() }, NOW), { ok: false, error: "BAD_TZ" });
    assert.deepEqual(await saveAvailability("a", { tz: "Asia/Seoul", week: "w" }, NOW), { ok: false, error: "BAD_WEEK" });
    assert.ok((await saveAvailability("a", { tz: "Asia/Seoul", week: defaultWeek() }, NOW)).ok);
    assert.equal((await readAvailability("a"))?.week, defaultWeek());
  });
  await runWithTenant("t-other", async () => assert.equal(await readAvailability("a"), null));
});

test("캘린더: 알려진 주소만, 넣으면 바로 가져와 바쁜 시간, 실패는 이유", async () => {
  await runWithTenant("t-avail", async () => {
    assert.deepEqual(await setCalendar("a", "https://evil.example/x.ics", NOW), { ok: false, error: "BAD_URL" });
    const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261214T050000Z\r\nDTEND:20261214T060000Z\r\nEND:VEVENT\r\nEND:VCALENDAR";
    const ok = await setCalendar("a", "https://calendar.google.com/calendar/ical/x/private-y/basic.ics", NOW, async () => ics);
    assert.ok(ok.ok);
    assert.deepEqual(ok.value.busy, [{ start: Date.UTC(2026, 11, 14, 5), end: Date.UTC(2026, 11, 14, 6) }]);
    assert.equal(ok.value.week, defaultWeek()); // 시간표는 그대로
    const failed = await setCalendar("a", "https://calendar.google.com/calendar/ical/x/private-z/basic.ics", NOW, async () => {
      throw new Error("x");
    });
    assert.ok(failed.ok && failed.value.syncError === "FETCH_FAILED" && failed.value.busy.length === 0);
    const off = await setCalendar("a", "", NOW);
    assert.ok(off.ok && off.value.calendarUrl === "");
  });
});

test("예약: 같은 사람 겹치면 막고, 취소는 잡은 사람·만든 사람, 취소된 회의 알림은 버림", async () => {
  await runWithTenant("t-avail", async () => {
    const start = NOW + 4 * 3_600_000;
    const first = await addBooking("c1", "a", { title: "킥오프", start, minutes: 60, attendees: ["a", "b"] }, ["a", "b", "c"], NOW);
    assert.ok(first.ok);
    assert.deepEqual(await addBooking("c1", "c", { start: start + 30 * 60_000, minutes: 30, attendees: ["b", "c"] }, ["a", "b", "c"], NOW), { ok: false, error: "BOOKING_OVERLAP" });
    assert.ok((await addBooking("c1", "c", { start: start + 30 * 60_000, minutes: 30, attendees: ["c"] }, ["a", "b", "c"], NOW)).ok);
    await holdMessage("b", start - 600_000, { title: "t", body: "곧 시작" }, { cardId: "c1", id: first.value.id });
    await holdMessage("b", NOW + 1000, { title: "t", body: "미룬 알림" });
    assert.deepEqual(await cancelBooking("c1", first.value.id, "c", false), { ok: false, error: "NOT_ALLOWED" });
    assert.ok((await cancelBooking("c1", first.value.id, "c", true)).ok);
    assert.deepEqual(await takeDueHeld(NOW), []);
    const due = await takeDueHeld(start);
    assert.deepEqual(due.map((d) => d.message.body), ["미룬 알림"]);
    assert.deepEqual(await takeDueHeld(start), []);
  });
});
