import { test } from "node:test";
import assert from "node:assert/strict";
import { agreeCounter, answerClaim, answerOffer, bidValue, finishJob, makeClaim, pickBid, placeBid, type MoleJob } from "./mole.ts";
import { cleanGrant, cleanMonth, cleanPolicy, contributionScore, perUnitCredits, defaultPolicy, eventsOf, holdingsOf, moleLabel, settle, sumUnits, withholding, type MolePolicy, type Settlement } from "./mole.ts";

const on: MolePolicy = { ...defaultPolicy(), on: true, share: 20 };
const timeline = [
  { id: "1", kind: "merge", text: "로그인", account: "a", at: 10 },
  { id: "2", kind: "task", text: "시간표", account: "b", at: 20 },
  { id: "3", kind: "decision", text: "학교 메일만", account: "a", at: 30 },
  { id: "4", kind: "note", text: "메모", account: "a", at: 35 },
  { id: "5", kind: "merge", text: "모르는 사람", account: null, at: 40 },
];
const meetings = [{ id: "m1", title: "1차 회의", endedAt: 50, people: ["a", "b", "b"] }];

test("기록에서 mole 줄: 규칙 값만큼, 0이면 빼고, 회의 참여는 한 사람 한 번", () => {
  const events = eventsOf(on.rates, timeline, meetings, [{ id: "g1", to: "b", units: 5, reason: "디자인 시안", by: "a", at: 60 }]);
  assert.deepEqual(sumUnits(events), { a: 3 + 1 + 1, b: 1 + 1 + 5 });
  assert.equal(events[0].kind, "grant");
  const noDecision = eventsOf({ ...on.rates, decision: 0, meeting: 0 }, timeline, meetings, []);
  assert.deepEqual(sumUnits(noDecision), { a: 3, b: 1 });
});

test("정산: 매출 × 몫 ÷ 전체 mole, 끝전 버림, 크레딧은 10원에 1", () => {
  const events = eventsOf(on.rates, timeline, meetings, []);
  const made = settle({ month: "2026-11", revenue: 100_000, policy: on, settlements: [], events, closedUntil: 55, by: "a", now: 100 });
  assert.ok(made.ok);
  const s = made.value;
  assert.ok(s.pool <= 20_000 && s.pool >= 20_000 - s.rows.length);
  assert.equal(s.totalUnits, 7);
  const a = s.rows.find((r) => r.account === "a")!;
  assert.equal(a.units, 5);
  assert.equal(a.won, Math.floor((20_000 * 5) / 7));
  assert.equal(a.credits, Math.floor(a.won / 10));
  assert.ok(s.rows.reduce((n, r) => n + r.won, 0) <= s.pool);
});

test("다음 정산은 지난 누적 + 닫은 뒤 받은 것만", () => {
  const first = settle({ month: "2026-11", revenue: 10_000, policy: on, settlements: [], events: eventsOf(on.rates, timeline, [], []), closedUntil: 45, by: "a", now: 100 });
  assert.ok(first.ok);
  const settlements: Settlement[] = [first.value];
  // 타임라인 앞부분이 잘려 나가도 누적은 정산 기록에 남는다.
  const later = [{ id: "9", kind: "task", text: "새 일", account: "b", at: 200 }];
  const events = eventsOf(on.rates, later, [], []);
  assert.deepEqual(holdingsOf(settlements, events), { a: 4, b: 2 });
  const second = settle({ month: "2026-12", revenue: 6_000, policy: on, settlements, events, closedUntil: 300, by: "a", now: 300 });
  assert.ok(second.ok);
  assert.equal(second.value.totalUnits, 6);
  assert.equal(second.value.rows.find((r) => r.account === "b")!.earned, 1);
  assert.equal(settle({ month: "2026-12", revenue: 1, policy: on, settlements: [second.value, ...settlements], events, closedUntil: 400, by: "a", now: 400 }).ok, false);
  assert.equal(settle({ month: "2026-10", revenue: 1, policy: on, settlements, events, closedUntil: 400, by: "a", now: 400 }).ok, false);
});

test("꺼져 있거나 mole이 없으면 정산 안 됨", () => {
  assert.deepEqual(settle({ month: "2026-11", revenue: 1, policy: defaultPolicy(), settlements: [], events: [], closedUntil: 1, by: "a", now: 1 }), { ok: false, error: "MOLE_OFF" });
  assert.deepEqual(settle({ month: "2026-11", revenue: 1, policy: on, settlements: [], events: [], closedUntil: 1, by: "a", now: 1 }), { ok: false, error: "NO_MOLE" });
});

test("현금 지급: 서버가 허락해야, 원천징수 3.3%(10원 미만 버림)", () => {
  assert.deepEqual(cleanPolicy({ payout: "cash" }, on, false, 1), { ok: false, error: "CASH_OFF" });
  const cash = cleanPolicy({ payout: "cash" }, on, true, 1);
  assert.ok(cash.ok && cash.value.payout === "cash");
  assert.equal(withholding(100_000), 3_300);
  assert.equal(withholding(12_345), 370 + 30);
  const s = settle({ month: "2026-11", revenue: 1_000_000, policy: { ...on, payout: "cash" }, settlements: [], events: eventsOf(on.rates, timeline, [], []), closedUntil: 99, by: "a", now: 1 });
  assert.ok(s.ok);
  for (const r of s.value.rows) assert.equal(r.net, r.won - r.tax);
});

test("정책·직접 주기·달 검사", () => {
  assert.deepEqual(cleanPolicy({ share: 60 }, on, false, 1), { ok: false, error: "BAD_MOLE_SHARE" });
  assert.deepEqual(cleanPolicy({ rates: { merge: -1 } }, on, false, 1), { ok: false, error: "BAD_RATE" });
  const ok = cleanPolicy({ share: "15", rates: { task: 2 } }, on, false, 1);
  assert.ok(ok.ok && ok.value.share === 15 && ok.value.rates.task === 2 && ok.value.rates.merge === 3);
  assert.deepEqual(cleanGrant({ to: "x", units: 1, reason: "r" }, ["a"]), { ok: false, error: "NOT_TEAM_MEMBER" });
  assert.deepEqual(cleanGrant({ to: "a", units: 0, reason: "r" }, ["a"]), { ok: false, error: "BAD_UNITS" });
  assert.deepEqual(cleanGrant({ to: "a", units: 2, reason: "  " }, ["a"]), { ok: false, error: "EMPTY_TEXT" });
  assert.equal(cleanMonth("2026-13"), null);
  assert.equal(cleanMonth("2026-12"), "2026-12");
  assert.equal(moleLabel(1234), "🐾 1,234 mole");
});

test("몫을 내려도 이미 받은 mole은 받을 때 % — 새 mole만 낮은 %", () => {
  const before = [{ id: "1", kind: "task", text: "a", account: "a", at: 10 }];
  const first = settle({ month: "2026-10", revenue: 0, policy: on, settlements: [], events: eventsOf(on.rates, before, [], []), closedUntil: 20, by: "a", now: 20 });
  assert.ok(first.ok);
  const lowered = { ...on, share: 10 };
  const events = eventsOf(on.rates, [...before, { id: "2", kind: "task", text: "b", account: "b", at: 30 }], [], []);
  const s = settle({ month: "2026-11", revenue: 100_000, policy: lowered, settlements: [first.value], events, closedUntil: 40, by: "a", now: 40 });
  assert.ok(s.ok);
  const a = s.value.rows.find((r) => r.account === "a")!;
  const b = s.value.rows.find((r) => r.account === "b")!;
  assert.equal(a.won, 10_000); // 100,000 × 20% × 1/2
  assert.equal(b.won, 5_000); // 100,000 × 10% × 1/2
  assert.deepEqual(a.byShare, { 20: 1 });
  // 다시 올리면 높은 쪽
  const raised = settle({ month: "2026-12", revenue: 100_000, policy: { ...on, share: 30 }, settlements: [s.value, first.value], events, closedUntil: 50, by: "a", now: 50 });
  assert.ok(raised.ok);
  assert.ok(raised.value.rows.every((r) => r.won === 15_000));
});

test("1 mole 값 크레딧 환산·기여 점수", () => {
  assert.equal(perUnitCredits(25_000), 2_500);
  assert.equal(perUnitCredits(333.33), 33.3);
  assert.equal(contributionScore({ merges: 2, tasks: 3, decisions: 1, meetings: 1, screens: 0, demos: 1, ideas: 2 }), 6 + 3 + 1 + 1 + 2 + 2);
});

test("기여 조건: 무상은 바로 0, 요청은 수락해야 확정(확정 시각에 쌓임), 역제안은 기여자가 받아야", () => {
  const tl = [{ id: "1", kind: "merge", text: "로그인", account: "a", at: 10 }];
  const free = makeClaim({ ref: "t:1", account: "a", ask: 0, eventAt: 10, closed: 0, current: undefined, now: 20 });
  assert.ok(free.ok && free.value.status === "accepted");
  assert.equal(eventsOf(on.rates, tl, [], [], [free.value])[0].units, 0);
  const asked = makeClaim({ ref: "t:1", account: "a", ask: 8, eventAt: 10, closed: 0, current: undefined, now: 20 });
  assert.ok(asked.ok);
  assert.equal(eventsOf(on.rates, tl, [], [], [asked.value])[0].units, 0);
  const yes = answerClaim(asked.value, "accept", undefined, 50);
  assert.ok(yes.ok);
  const ev = eventsOf(on.rates, tl, [], [], [yes.value])[0];
  assert.equal(ev.units, 8);
  assert.equal(ev.at, 50);
  const countered = answerClaim(asked.value, "counter", 5, 30);
  assert.ok(countered.ok && countered.value.status === "countered");
  const agreed = agreeCounter(countered.value, true, 40);
  assert.ok(agreed.ok && eventsOf(on.rates, tl, [], [], [agreed.value])[0].units === 5);
  // 닫힌 기여·확정된 조건은 못 바꿈
  assert.deepEqual(makeClaim({ ref: "t:1", account: "a", ask: 3, eventAt: 10, closed: 10, current: undefined, now: 60 }), { ok: false, error: "CLAIM_CLOSED" });
  assert.deepEqual(makeClaim({ ref: "t:1", account: "a", ask: 3, eventAt: 10, closed: 0, current: yes.value, now: 60 }), { ok: false, error: "CLAIM_DONE" });
});

test("업무 입찰: 지원 → 고르기(같은 값이면 맡김, 다르면 역제안) → 끝냄에 mole, 값 대비 평판 순", () => {
  let job: MoleJob = { id: "j1", title: "로그인 화면", due: "", by: "own", at: 1, status: "open", bids: [] };
  assert.deepEqual(placeBid(job, "own", { ask: 3 }, 2), { ok: false, error: "SELF" });
  const b1 = placeBid(job, "x", { ask: 8, note: "Figma" }, 2);
  assert.ok(b1.ok);
  const b2 = placeBid(b1.value, "y", { ask: 0 }, 3);
  assert.ok(b2.ok);
  job = b2.value;
  const offered = pickBid(job, "x", 5);
  assert.ok(offered.ok && offered.value.status === "offered");
  const back = answerOffer(offered.value, "x", false);
  assert.ok(back.ok && back.value.status === "open" && back.value.bids.length === 1);
  const picked = pickBid(job, "x", undefined);
  assert.ok(picked.ok && picked.value.status === "assigned");
  const done = finishJob(picked.value, 4, 100);
  assert.ok(done.ok);
  const ev = eventsOf(on.rates, [], [], [], [], [done.value]);
  assert.deepEqual([ev[0].kind, ev[0].account, ev[0].units, ev[0].at], ["job", "x", 8, 100]);
  // 같은 평판이면 싼 쪽, 평판이 좋으면 비싸도 앞설 수 있음
  const fresh = { picked: 0, done: 0, ratingSum: 0, rated: 0 };
  assert.ok(bidValue(2, fresh, 0) > bidValue(8, fresh, 0));
  assert.ok(bidValue(6, { picked: 4, done: 4, ratingSum: 20, rated: 4 }, 100) > bidValue(3, { picked: 4, done: 1, ratingSum: 8, rated: 4 }, 0));
});
