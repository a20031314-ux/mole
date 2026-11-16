import { test } from "node:test";
import assert from "node:assert/strict";
import { attendMessage, attendStats, cleanDay, dayLabel, isDay, prevMonth, seoulDay, shiftDay } from "./attend.ts";

// 2026-11-16 10:00 한국 시간(월요일)
const NOW = Date.UTC(2026, 10, 16, 1, 0);

test("날짜: 한국 날짜, 없는 날·내일 이후는 오늘로", () => {
  assert.equal(seoulDay(Date.UTC(2026, 10, 15, 15, 30)), "20261116", "UTC 15:30 = 한국 다음날 0:30");
  assert.equal(isDay("20260229"), false);
  assert.equal(isDay("20280229"), true);
  assert.equal(cleanDay("20261110", NOW), "20261110");
  assert.equal(cleanDay("20261117", NOW), "20261116", "내일은 미리 못 찍음");
  assert.equal(cleanDay("11/10", NOW), "20261116");
  assert.equal(shiftDay("20261201", -1), "20261130");
  assert.equal(prevMonth("202601"), "202512");
  assert.equal(dayLabel("20261116"), "11/16(월)");
});

test("출석률: 사유는 빼고, 지각은 출석으로", () => {
  assert.deepEqual(attendStats({}), { in: 0, late: 0, out: 0, excused: 0, rate: null });
  const stats = attendStats({ "20261102": "in", "20261104": "late", "20261106": "out", "20261109": "excused" }, { "20261111": "in" });
  assert.deepEqual(stats, { in: 2, late: 1, out: 1, excused: 1, rate: 75 });
  assert.equal(attendStats({ a: "excused" }).rate, null);
});

test("보호자 알림 문장: 사유는 보내지 않음", () => {
  assert.equal(attendMessage("민준", "in", NOW + 6 * 3600_000 + 5 * 60_000), "민준 학생이 출석했어요 · 16:05");
  assert.match(attendMessage("민준", "out", NOW)!, /오지 않았어요/);
  assert.equal(attendMessage("민준", "excused", NOW), null);
});
