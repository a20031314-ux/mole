import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addConcept, addStudents, addUnit, makeSheets, readAttempts, resetCode, saveProblem, setSheetHints } from "./learnStore.ts";
import {
  LOGIN_PER_HOUR,
  makePractice,
  makeShare,
  openSheet,
  parentReport,
  playStep,
  PRACTICE_PER_DAY,
  removeShare,
  saveReveal,
  studentFromKey,
  studentHome,
  studentLogin,
} from "./learnPlay.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

async function setup(tenant: string) {
  return runWithTenant(tenant, async () => {
    const unit = ok(await addUnit("1단원"));
    const concept = ok(await addConcept(unit.id, "일차방정식")).concepts[0];
    for (let i = 0; i < 4; i++) {
      ok(await saveProblem({ unit: unit.id, concept: concept.id, text: `x + ${i} = ${i + 2}`, answer: "2", level: 2, hints: ["이항", "양변에서 빼기"], steps: ["x = 2"] }));
    }
    const [student] = ok(await addStudents("민지, A반", null));
    const [sheet] = ok(await makeSheets({ mode: "student", student: student.id, title: "11/15 숙제", count: 3 }));
    return { student, sheet };
  });
}

test("입장 코드 → 열쇠, 코드를 다시 만들면 옛 열쇠는 못 쓴다", async () => {
  const { student } = await setup("play-a");
  await runWithTenant("play-a", async () => {
    assert.deepEqual(await studentLogin("AAAAAA", "1.1.1.1"), { ok: false, error: "BAD_CODE" });
    const { key, name } = ok(await studentLogin(student.code.toLowerCase(), "1.1.1.1"));
    assert.equal(name, "민지");
    assert.equal((await studentFromKey(key))?.id, student.id);
    ok(await resetCode(student.id));
    assert.equal(await studentFromKey(key), null);
  });
  await runWithTenant("play-b", async () => assert.equal(await studentFromKey("x".repeat(32)), null));
});

test("입장 코드 시도는 한 시간에 정해진 수까지", async () => {
  await runWithTenant("play-limit", async () => {
    for (let i = 0; i < LOGIN_PER_HOUR; i++) await studentLogin("ZZZZZZ", "9.9.9.9", 1000);
    assert.deepEqual(await studentLogin("ZZZZZZ", "9.9.9.9", 1000), { ok: false, error: "TOO_MANY_TRIES" });
  });
});

test("풀기: 답은 다 푼 뒤에만, 힌트는 설정대로, 끝나면 채점 기록에 들어간다", async () => {
  const { student, sheet } = await setup("play-c");
  await runWithTenant("play-c", async () => {
    const opened = ok(await openSheet(student, sheet.id));
    assert.equal(opened.items.length, 3);
    const first = opened.items[0];
    assert.equal(first.answer, undefined);
    assert.equal(first.steps, undefined);
    assert.deepEqual(first.hints, []);
    assert.equal(first.canHint, true);

    const hinted = ok(await playStep(student, { sheet: sheet.id, problem: first.problem, hint: true }));
    assert.deepEqual(hinted.hints, ["이항"]);
    const wrong = ok(await playStep(student, { sheet: sheet.id, problem: first.problem, given: "3" }));
    assert.equal(wrong.done, false);
    assert.equal(wrong.triesLeft, 1);
    const right = ok(await playStep(student, { sheet: sheet.id, problem: first.problem, given: " 2 ", ms: 40_000 }));
    assert.equal(right.done, true);
    assert.equal(right.answer, "2");
    assert.deepEqual(right.steps, ["x = 2"]);
    assert.deepEqual(await playStep(student, { sheet: sheet.id, problem: first.problem, given: "2" }), { ok: false, error: "ALREADY_DONE" });

    const attempts = await readAttempts(student.id);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].session, "11/15 숙제");
    assert.equal(attempts[0].hint, 2);
    assert.equal(attempts[0].ms, 40_000);

    const home = await studentHome(student);
    assert.equal(home.className, "A반");
    assert.deepEqual(home.sheets.map((s) => [s.title, s.done, s.correct, s.total]), [["11/15 숙제", 1, 1, 3]]);

    // 강사 허용: 시험지에서 열어 줘야 힌트
    await saveReveal({ hints: "teacher", steps: "off" });
    const second = (ok(await openSheet(student, sheet.id))).items[1];
    assert.equal(second.canHint, false);
    assert.deepEqual(await playStep(student, { sheet: sheet.id, problem: second.problem, hint: true }), { ok: false, error: "HINT_LOCKED" });
    ok(await setSheetHints(sheet.id, true));
    assert.equal((ok(await openSheet(student, sheet.id))).items[1].canHint, true);
    const ended = ok(await playStep(student, { sheet: sheet.id, problem: second.problem, given: "2" }));
    assert.equal(ended.answer, "2");
    assert.equal(ended.steps, undefined);
  });
});

test("다른 학생 시험지는 못 연다, 연습은 하루 정해진 수까지", async () => {
  const { sheet } = await setup("play-d");
  await runWithTenant("play-d", async () => {
    const [other] = ok(await addStudents("준호", null));
    assert.deepEqual(await openSheet(other, sheet.id), { ok: false, error: "NOT_FOUND" });
    const now = Date.UTC(2026, 10, 15, 3);
    for (let i = 0; i < PRACTICE_PER_DAY; i++) ok(await makePractice(other, now));
    assert.deepEqual(await makePractice(other, now), { ok: false, error: "PRACTICE_LIMIT" });
    const home = await studentHome(other, now);
    assert.equal(home.practiceLeft, 0);
    assert.deepEqual(home.sheets.map((s) => s.title).sort(), ["연습 11/15", "연습 11/15-2", "연습 11/15-3"]);
  });
});

test("학부모 링크: 리포트만, 새로 만들거나 끊으면 옛 링크는 안 열린다", async () => {
  const { student, sheet } = await setup("play-e");
  await runWithTenant("play-e", async () => {
    const opened = ok(await openSheet(student, sheet.id));
    for (const item of opened.items) ok(await playStep(student, { sheet: sheet.id, problem: item.problem, given: "2" }));
    const first = ok(await makeShare(student.id));
    const report = await parentReport(first.key);
    assert.equal(report?.name, "민지");
    assert.deepEqual(report?.scores, [{ session: "11/15 숙제", right: 3, total: 3 }]);
    assert.ok(report?.report.sentence.includes("민지"));
    const second = ok(await makeShare(student.id));
    assert.equal(await parentReport(first.key), null);
    await removeShare(student.id);
    assert.equal(await parentReport(second.key), null);
  });
});

test("질문: 학생이 문제·해설 단계에 달고, 강사가 묶음째 수업에서 다룸·답장", async () => {
  const { student, sheet } = await setup("play-ask");
  await runWithTenant("play-ask", async () => {
    const { addAsk, askBoard, settleAsks } = await import("./learnPlay.ts");
    const opened = ok(await openSheet(student, sheet.id));
    const problem = opened.items[0].problem;
    assert.deepEqual(await addAsk(student, { sheet: sheet.id, problem, text: "  " }), { ok: false, error: "NO_TEXT" });
    const first = ok(await addAsk(student, { sheet: sheet.id, problem, step: 0, text: "왜 부호가 바뀌어요?" }));
    assert.equal(first.step, 0);
    assert.equal(ok(await addAsk(student, { sheet: sheet.id, problem, step: 9, text: "다시" })).step, null);
    const board = await askBoard("all");
    assert.equal(board.open, 2);
    assert.equal(board.groups[0].asks.length, 2);
    assert.equal(board.groups[0].names[student.id], "민지");
    assert.deepEqual(await settleAsks([first.id], "answered", ""), { ok: false, error: "NO_TEXT" });
    ok(await settleAsks(board.groups[0].asks.map((a) => a.id), "class", "11/18 수업에서 설명"));
    const item = ok(await openSheet(student, sheet.id)).items[0];
    assert.deepEqual(item.asks.map((a) => [a.status, a.reply]), [["class", "11/18 수업에서 설명"], ["class", "11/18 수업에서 설명"]]);
    assert.equal((await askBoard("all")).open, 0);
  });
});
