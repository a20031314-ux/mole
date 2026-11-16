import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addStudents, readStudents } from "./learnStore.ts";
import { readSubscriptions, saveSubscription } from "@community/core/server/pushStore.ts";
import {
  attendSheet,
  entrySheet,
  makeRecordShare,
  parentPushId,
  recordClass,
  recordClasses,
  recordParentReport,
  recordStudent,
  removeEvent,
  removeStudentRecords,
  saveAttendance,
  saveEntries,
  saveEvent,
  saveStandard,
  setNote,
  setTarget,
  studentOfShare,
} from "./recordStore.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

test("기록: 종목 → 명단 → 회차 입력 → 반·학생 보기 → 목표 점수 → 학부모 링크", () =>
  runWithTenant("rec-a", async () => {
    const jump = ok(await saveEvent({ name: "제자리멀리뛰기", unit: "cm", better: "up" }));
    const run = ok(await saveEvent({ name: "10m 왕복", unit: "초", better: "down", digits: 2 }));
    assert.deepEqual(await saveEvent({ name: "제자리멀리뛰기" }), { ok: false, error: "SAME_NAME" });

    ok(await addStudents("민준, 입시A\n서연, 입시A", null));
    const [minjun, seoyeon] = await readStudents();

    // 숫자가 아니면 하나도 저장하지 않는다.
    assert.deepEqual(await saveEntries("1차", [{ student: minjun.id, event: jump.id, value: "멀리" }]), { ok: false, error: "BAD_VALUE" });
    ok(await saveEntries("1차", [
      { student: minjun.id, event: jump.id, value: "230" },
      { student: minjun.id, event: run.id, value: "10.1" },
      { student: seoyeon.id, event: jump.id, value: "210" },
    ], 1000));
    ok(await saveEntries("2차", [
      { student: minjun.id, event: jump.id, value: "245" },
      { student: minjun.id, event: run.id, value: "9.72" },
    ], 2000));
    // 같은 회차는 바꿔 쓰고, 빈칸은 지운다.
    ok(await saveEntries("1차", [{ student: seoyeon.id, event: jump.id, value: "212" }], 3000));
    const sheet = await entrySheet(minjun.classId, "1차");
    assert.deepEqual(sheet.sessions, ["1차", "2차"]);
    assert.equal(sheet.values[seoyeon.id][jump.id], 212);

    const cards = await recordClasses();
    assert.equal(cards.classes[0].measured, 2);
    assert.equal(cards.classes[0].averages[jump.id], 229); // (245 + 212) / 2, 종목 소수 자리로 반올림

    const standard = ok(await saveStandard({ name: "가상 체육대학", rows: { [jump.id]: "260 10\n240 8\n220 6", [run.id]: "9.5 10\n9.8 8\n10.2 6" } }));
    ok(await setTarget(minjun.id, standard.id));
    const klass = await recordClass(minjun.classId);
    const card = klass.cards.find((c) => c.id === minjun.id)!;
    assert.deepEqual(card.score, { standard: standard.id, total: 16, max: 20 });
    assert.equal(card.top?.event, jump.id);

    ok(await setNote(minjun.id, "왕복 스타트 반응이 좋아졌어요"));
    const detail = ok(await recordStudent(minjun.id));
    assert.deepEqual(detail.summaries.find((s) => s.event === run.id)?.series, [10.1, 9.72]);
    assert.match(detail.sentence, /가상 체육대학 기준 16\/20점/);

    const share = ok(await makeRecordShare(minjun.id));
    const parent = await recordParentReport(share.key);
    assert.equal(parent?.name, "민준");
    assert.equal(parent?.standardName, "가상 체육대학");
    assert.equal(parent?.note?.text, "왕복 스타트 반응이 좋아졌어요");
    assert.equal("standards" in (parent ?? {}), false);

    // 종목을 지우면 기준표에서도 빠진다.
    ok(await removeEvent(run.id));
    assert.equal(ok(await recordStudent(minjun.id)).score?.max, 10);

    await removeStudentRecords(minjun.id);
    assert.equal(await recordParentReport(share.key), null);
  }));

test("기록: 가게마다 따로", () =>
  runWithTenant("rec-b", async () => {
    assert.deepEqual((await recordClasses()).events, []);
  }));

test("출석부: 반 × 날짜, 바뀐 학생만, 이번 달 출석률, 링크를 바꾸면 보호자 알림 구독도 끊김", () =>
  runWithTenant("rec-att", async () => {
    const NOW = Date.UTC(2026, 10, 16, 7, 0); // 11/16 16:00 한국
    ok(await addStudents("민준, 유소년A\n서연, 유소년A\n지호, 유소년B", null));
    const students = await readStudents();
    const [minjun, seoyeon] = students;
    const classA = minjun.classId;

    const empty = await attendSheet(classA, "", NOW);
    assert.equal(empty.day, "20261116");
    assert.deepEqual(
      empty.students.map((s) => s.name),
      ["민준", "서연"],
    );
    assert.deepEqual(empty.marks, {});

    assert.deepEqual(await saveAttendance("", [{ student: minjun.id, status: "왔음" }], NOW), { ok: false, error: "BAD_STATUS" });
    const first = ok(
      await saveAttendance(
        "",
        [
          { student: minjun.id, status: "in" },
          { student: seoyeon.id, status: "out" },
        ],
        NOW,
      ),
    );
    assert.equal(first.saved, 2);
    assert.deepEqual(
      first.changed.map((c) => [c.name, c.status]),
      [
        ["민준", "in"],
        ["서연", "out"],
      ],
    );
    // 같은 상태를 다시 보내면 바뀐 것 없음, 서연만 지각으로
    const again = ok(
      await saveAttendance(
        "20261116",
        [
          { student: minjun.id, status: "in" },
          { student: seoyeon.id, status: "late" },
        ],
        NOW,
      ),
    );
    assert.deepEqual(
      again.changed.map((c) => c.name),
      ["서연"],
    );
    // 지난 날짜 · 지난달
    ok(await saveAttendance("20261113", [{ student: minjun.id, status: "out" }], NOW));
    ok(await saveAttendance("20261030", [{ student: minjun.id, status: "in" }], NOW));
    // 내일은 오늘로
    assert.equal(ok(await saveAttendance("20261117", [{ student: seoyeon.id, status: null }], NOW)).day, "20261116");

    const sheet = await attendSheet(classA, "20261116", NOW);
    assert.deepEqual(sheet.marks, { [minjun.id]: "in" });
    assert.equal(sheet.month[minjun.id].rate, 50);

    const detail = ok(await recordStudent(minjun.id, NOW));
    assert.equal(detail.attendance.month, "202611");
    assert.equal(detail.attendance.stats.rate, 50);
    assert.equal(detail.attendance.prev.stats.rate, 100);
    assert.equal(detail.attendance.days["20261113"], "out");

    // 학부모 링크 → 보호자 기기 구독 → 새 링크면 끊김
    const share = ok(await makeRecordShare(minjun.id, NOW));
    assert.equal(await studentOfShare(share.key), minjun.id);
    assert.equal((await recordParentReport(share.key))?.attendance.stats.rate, 50);
    const device = { endpoint: "https://fcm.googleapis.com/fcm/send/parent1", p256dh: "B".repeat(87), auth: "A".repeat(22) };
    await saveSubscription(parentPushId(minjun.id), device, NOW);
    assert.equal((await readSubscriptions(parentPushId(minjun.id))).length, 1);
    const renewed = ok(await makeRecordShare(minjun.id, NOW));
    assert.equal(await studentOfShare(share.key), null, "옛 링크 끊김");
    assert.equal(await studentOfShare(renewed.key), minjun.id);
    assert.equal((await readSubscriptions(parentPushId(minjun.id))).length, 0, "옛 링크로 켠 알림도 끊김");

    // 학생을 지우면 출석부도
    await removeStudentRecords(minjun.id);
    assert.equal(ok(await recordStudent(minjun.id, NOW)).attendance.prev.stats.rate, null);
  }));
