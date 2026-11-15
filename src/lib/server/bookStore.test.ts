import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { book, cancel, checkin, dayBoard, deskKey, issuePass, markAttended, myBook, readPasses, readVisits, removeSlot, rotateDeskKey, saveProduct, saveSettings, saveSlot, sessionCards } from "./bookStore.ts";
import { cleanProduct, cleanSlot, dayStart, passFrom, sessionId, sessionOf, sessionsBetween, usablePass, weekdayOf, ymdOf, type PassProduct, type Slot } from "../book/rules.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const A = "lb_" + "a".repeat(24);
const B = "lb_" + "b".repeat(24);
const C = "lb_" + "c".repeat(24);
const OWNER = "lb_" + "o".repeat(24);
const H = 3600_000;

// 2026-11-16(월) 09:00 한국 시간
const MON_9 = dayStart("20261116") + 9 * H;

const TEN: PassProduct = cleanProduct({ id: "ten", name: "10회권", kind: "count", count: 10, days: 90, price: 300000 }, "x")!;
const TWO: PassProduct = cleanProduct({ id: "two", name: "2회권", kind: "count", count: 2, days: 30 }, "x")!;
const MONTH: PassProduct = cleanProduct({ id: "month", name: "1개월", kind: "period", days: 30, price: 90000 }, "x")!;
// 월·수 19:00 정원 2
const PT: Slot = cleanSlot({ id: "evening", title: "저녁 그룹 PT", weekdays: [1, 3], start: "19:00", minutes: 50, capacity: 2, staff: "김코치" }, "x")!;

test("규칙: 날짜·요일·회차·이용권 고르기", () => {
  assert.equal(ymdOf(MON_9), "20261116");
  assert.equal(weekdayOf("20261116"), 1);
  assert.equal(ymdOf(dayStart("20261116") - 1), "20261115", "자정 직전은 전날");
  const s = sessionOf(sessionId("evening", "20261116"), [PT])!;
  assert.equal(s.at, dayStart("20261116") + 19 * H);
  assert.equal(sessionOf(sessionId("evening", "20261117"), [PT]), null, "화요일엔 수업 없음");
  assert.deepEqual(sessionsBetween([PT], "20261116", 7).map((x) => x.ymd), ["20261116", "20261118"]);
  const count = passFrom(TEN, "20261101", "p1", OWNER, 0);
  const period = passFrom(MONTH, "20261110", "p2", OWNER, 0);
  assert.equal(period.end, dayStart("20261210") - 1, "30일 = 12/9 끝까지");
  assert.equal(usablePass([count, period], MON_9)?.id, "p2", "끝이 가까운 것부터");
  assert.equal(usablePass([{ ...count, left: 0 }], MON_9), null);
  assert.equal(cleanSlot({ title: "x", weekdays: [], start: "19:00", minutes: 50, capacity: 2 }, "a"), null, "요일 없으면 안 됨");
  assert.equal(cleanProduct({ name: "x", kind: "count", days: 30 }, "a"), null, "횟수 없으면 안 됨");
});

test("예약: 1회 차감 → 정원 차면 대기 → 마감 전 취소는 돌려주고 대기자 자동 예약", async () => {
  await runWithTenant("gym-a", async () => {
    await saveSlot(PT);
    await saveProduct(TEN);
    await saveProduct(TWO);
    await issuePass(A, TEN, "20261116", OWNER, "", MON_9);
    await issuePass(B, TWO, "20261116", OWNER, "", MON_9);
    await issuePass(C, TEN, "20261116", OWNER, "", MON_9);
    const id = sessionId("evening", "20261116");

    assert.deepEqual(await book(OWNER, id, MON_9), { ok: false, error: "NO_PASS" });
    const a = await book(A, id, MON_9);
    assert.ok(a.ok && a.status === "booked");
    assert.equal((await readPasses(A))[0].left, 9);
    assert.ok((await book(B, id, MON_9)).ok);
    const c = await book(C, id, MON_9);
    assert.ok(c.ok && c.status === "waiting", "정원 2 → 세 번째는 대기");
    assert.equal((await readPasses(C))[0].left, 10, "대기는 차감 안 함");
    assert.deepEqual(await book(A, id, MON_9), { ok: true, status: "booked", pass: null }, "다시 눌러도 한 번");

    const cards = await sessionCards(C, MON_9);
    const card = cards.sessions.find((x) => x.id === id)!;
    assert.equal(card.booked, 2);
    assert.equal(card.waiting, 1);
    assert.equal(card.mine, "waiting");

    // 19시 수업, 9시 취소 → 3시간 전 마감보다 앞 → 돌려줌, C가 자동 예약
    const out = await cancel(A, id, { now: MON_9 });
    assert.deepEqual(out, { ok: true, refunded: true, promoted: [C] });
    assert.equal((await readPasses(A))[0].left, 10);
    assert.equal((await readPasses(C))[0].left, 9, "대기에서 올라가며 차감");

    // 17시 취소 → 마감 지남 → 안 돌려줌
    const late = await cancel(B, id, { now: dayStart("20261116") + 17 * H });
    assert.deepEqual(late, { ok: true, refunded: false, promoted: [] });
    assert.equal((await readPasses(B))[0].left, 1);

    // 시작한 수업은 회원이 예약·취소 못 함
    assert.deepEqual(await book(A, id, dayStart("20261116") + 19.5 * H), { ok: false, error: "BOOK_CLOSED" });
    assert.deepEqual(await cancel(C, id, { now: dayStart("20261116") + 19.5 * H }), { ok: false, error: "BOOK_CLOSED" });
  });
});

test("동시에 마지막 자리를 눌러도 정원을 넘지 않음", async () => {
  await runWithTenant("gym-b", async () => {
    await saveSlot({ ...PT, capacity: 1 });
    await saveSettings({ waitlist: false });
    const people = Array.from({ length: 6 }, (_, i) => "lb_" + String(i).repeat(24));
    for (const p of people) await issuePass(p, TEN, "20261116", OWNER, "", MON_9);
    const id = sessionId("evening", "20261116");
    const results = await Promise.all(people.map((p) => book(p, id, MON_9)));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal(results.filter((r) => !r.ok && r.error === "SESSION_FULL").length, 5);
    const board = await dayBoard("20261116");
    assert.equal(board[0].state.booked.length, 1);
  });
});

test("열린 날짜 밖은 예약 안 됨, 예약 있는 시간표는 못 지움", async () => {
  await runWithTenant("gym-c", async () => {
    await saveSlot(PT);
    await saveSettings({ openDays: 2 });
    await issuePass(A, TEN, "20261116", OWNER, "", MON_9);
    assert.deepEqual(await book(A, sessionId("evening", "20261118"), MON_9), { ok: false, error: "BOOK_CLOSED" }, "수요일은 열린 2일 밖");
    assert.ok((await book(A, sessionId("evening", "20261116"), MON_9)).ok);
    assert.deepEqual(await removeSlot("evening", MON_9), { ok: false, error: "HAS_BOOKINGS" });
  });
});

test("QR 출석: 예약 회차면 그 회차, 없으면 자유 이용 1회, 하루 한 번, 옛 키는 안 됨", async () => {
  await runWithTenant("gym-d", async () => {
    await saveSlot(PT);
    await issuePass(A, TEN, "20261116", OWNER, "", MON_9);
    await issuePass(B, MONTH, "20261116", OWNER, "", MON_9);
    const id = sessionId("evening", "20261116");
    await book(A, id, MON_9);
    const key = await deskKey();
    assert.equal(await deskKey(), key, "키는 그대로");

    const at = dayStart("20261116") + 18.5 * H;
    const a = await checkin(A, key, at);
    assert.ok(a.ok && !a.already && a.session?.id === id);
    assert.equal((await readPasses(A))[0].left, 9, "예약 때 이미 1회 — 출석으로 또 안 씀");
    const again = await checkin(A, key, at + 60_000);
    assert.ok(again.ok && again.already);

    const b = await checkin(B, key, at);
    assert.ok(b.ok && b.session === null && b.pass?.kind === "period", "기간권 자유 이용");
    assert.deepEqual(await checkin(C, key, at), { ok: false, error: "NO_PASS" });

    const fresh = await rotateDeskKey();
    assert.notEqual(fresh, key);
    assert.deepEqual(await checkin(C, key, at), { ok: false, error: "BAD_KEY" });

    const board = await dayBoard("20261116");
    assert.ok(board[0].state.booked[0].attended);
    const visits = await readVisits("202611");
    assert.equal(visits.length, 2);
    assert.equal(visits[0].account, B, "새것부터");
  });
});

test("관리자 출석 표시와 관리자 취소(늘 돌려줌)", async () => {
  await runWithTenant("gym-e", async () => {
    await saveSlot(PT);
    await issuePass(A, TEN, "20261116", OWNER, "", MON_9);
    const id = sessionId("evening", "20261116");
    await book(A, id, MON_9);
    assert.ok(await markAttended(id, A, true, dayStart("20261116") + 19 * H));
    assert.equal(await markAttended(id, B, true), false, "예약 안 한 사람");
    const late = await cancel(A, id, { byStaff: true, now: dayStart("20261116") + 20 * H });
    assert.ok(late.ok && late.refunded);
    const mine = await myBook(A, MON_9);
    assert.equal(mine.passes[0].left, 10);
  });
});
