import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addStudents, readStudents } from "./learnStore.ts";
import { checkInWithCode, codeOpenFor, codeView, currentCode, readCodeSession, rotatingCode, startCode, stopCode, CODE_TRIES } from "./attendCode.ts";
import { attendSheet } from "./recordStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

test("30초 번호: 같은 창이면 같고, 다음 창이면 바뀜(대개)", () => {
  const t = 1_800_000_000_000;
  assert.match(rotatingCode("seed", t), /^\d{4}$/);
  assert.equal(rotatingCode("seed", t), rotatingCode("seed", t - (t % 30_000) + 29_999));
  const many = new Set(Array.from({ length: 20 }, (_, i) => rotatingCode("seed", t + i * 30_000)));
  assert.ok(many.size > 15);
});

test("수업 출결 번호: 시작 → 학생 입력 → 출석·지각 → 다른 반·틀린 번호·마감", () =>
  runWithTenant("acode-a", async () => {
    const NOW = Date.UTC(2026, 10, 16, 6, 0); // 11/16 15:00 한국
    ok(await addStudents("민준, 수학A\n서연, 수학A\n지호, 수학A\n하은, 수학B", null));
    const [minjun, seoyeon, jiho, haeun] = await readStudents();
    const classA = minjun.classId!;

    assert.deepEqual(await checkInWithCode(minjun, "0000", NOW), { ok: false, error: "ATTEND_CLOSED" });
    assert.equal(await codeOpenFor(classA, NOW), false);

    ok(await startCode(classA, { minutes: 10, lateAfter: 5, rotate: false }, NOW));
    const session = (await readCodeSession(classA))!;
    assert.equal(await codeOpenFor(classA, NOW + 1000), true);
    assert.equal(await codeOpenFor(haeun.classId, NOW + 1000), false, "다른 반은 안 열림");
    const code = currentCode(session, NOW);

    // 출석, 다시 넣어도 그대로
    assert.deepEqual(ok(await checkInWithCode(minjun, code, NOW + 60_000)).status, "in");
    assert.equal(ok(await checkInWithCode(minjun, code, NOW + 70_000)).already, true);
    // 5분 뒤는 지각
    assert.equal(ok(await checkInWithCode(seoyeon, code, NOW + 6 * 60_000)).status, "late");
    // 다른 반 학생은 번호를 알아도 안 됨
    assert.deepEqual(await checkInWithCode(haeun, code, NOW + 60_000), { ok: false, error: "ATTEND_CLOSED" });
    // 틀린 번호 5번이면 막힘
    const wrong = code === "1111" ? "2222" : "1111";
    for (let i = 1; i < CODE_TRIES; i++) assert.deepEqual(await checkInWithCode(jiho, wrong, NOW + 60_000), { ok: false, error: "WRONG_ATTEND_CODE" });
    assert.deepEqual(await checkInWithCode(jiho, wrong, NOW + 60_000), { ok: false, error: "TOO_MANY_TRIES" });
    assert.deepEqual(await checkInWithCode(jiho, code, NOW + 60_000), { ok: false, error: "TOO_MANY_TRIES" }, "맞는 번호도 이제 안 됨");

    const view = (await codeView(classA, NOW + 7 * 60_000))!;
    assert.equal(view.open, true);
    assert.equal(view.code, code);
    assert.deepEqual(
      view.checkins.map((c) => [c.name, c.status]),
      [
        ["민준", "in"],
        ["서연", "late"],
      ],
    );
    assert.equal(view.total, 3);
    assert.deepEqual(
      view.missing.map((m) => m.name),
      ["지호"],
    );
    // 출석부에 그대로
    const sheet = await attendSheet(classA, "20261116", NOW);
    assert.deepEqual(sheet.marks, { [minjun.id]: "in", [seoyeon.id]: "late" });

    ok(await stopCode(classA, NOW + 8 * 60_000));
    assert.equal((await codeView(classA, NOW + 8 * 60_000 + 1))!.open, false);
    assert.deepEqual(await checkInWithCode(jiho, code, NOW + 9 * 60_000), { ok: false, error: "ATTEND_CLOSED" });
  }));

test("30초마다 바뀌는 번호: 지금 번호와 바로 앞 번호만 받음", () =>
  runWithTenant("acode-b", async () => {
    const NOW = Date.UTC(2026, 10, 16, 6, 0, 10);
    ok(await addStudents("가, 반1\n나, 반1\n다, 반1", null));
    const [ga, na, da] = await readStudents();
    ok(await startCode(ga.classId, { minutes: 10, rotate: true }, NOW));
    const session = (await readCodeSession(ga.classId!))!;
    assert.equal(ok(await checkInWithCode(ga, rotatingCode(session.seed, NOW), NOW)).status, "in");
    assert.equal(ok(await checkInWithCode(na, rotatingCode(session.seed, NOW), NOW + 30_000)).status, "in", "바로 앞 번호도 받음");
    const old = rotatingCode(session.seed, NOW);
    const later = NOW + 90_000;
    if (old !== rotatingCode(session.seed, later) && old !== rotatingCode(session.seed, later - 30_000)) {
      assert.deepEqual(await checkInWithCode(da, old, later), { ok: false, error: "WRONG_ATTEND_CODE" }, "1분 지난 번호는 안 됨");
    }
  }));

test("학원 학부모 링크: 이번 달 출석이 보이고, 링크를 새로 만들면 보호자 알림 구독도 끊김", () =>
  runWithTenant("acode-c", async () => {
    const { makeShare, parentReport, studentOfLearnShare } = await import("./learnPlay.ts");
    const { saveSubscription, readSubscriptions } = await import("@community/core/server/pushStore.ts");
    const { parentPushId, saveAttendance } = await import("./recordStore.ts");
    ok(await addStudents("민준, 수학A", null));
    const [minjun] = await readStudents();
    const share = ok(await makeShare(minjun.id));
    assert.equal(await studentOfLearnShare(share.key), minjun.id);
    ok(await saveAttendance("", [{ student: minjun.id, status: "in" }]));
    assert.equal((await parentReport(share.key))?.attendance.stats.rate, 100);
    await saveSubscription(parentPushId(minjun.id), { endpoint: "https://fcm.googleapis.com/fcm/send/p", p256dh: "B".repeat(87), auth: "A".repeat(22) });
    ok(await makeShare(minjun.id));
    assert.equal(await studentOfLearnShare(share.key), null);
    assert.equal((await readSubscriptions(parentPushId(minjun.id))).length, 0);
  }));
