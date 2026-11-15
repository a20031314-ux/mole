import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import {
  addClass,
  addConcept,
  addStudents,
  addUnit,
  importProblems,
  learnOutline,
  listProblems,
  moveUnit,
  readStudents,
  removeClass,
  removeConcept,
  removeProblem,
  removeStudent,
  removeUnit,
  resetCode,
  saveProblem,
  studentByCode,
} from "./learnStore.ts";

// KV 접속 정보 없이 메모리로.
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

test("단원·개념 만들고, 문제가 있으면 지우지 않는다", async () => {
  await runWithTenant("aca-a", async () => {
    const unit = ok(await addUnit("2단원 일차함수"));
    assert.deepEqual(await addUnit(" 2단원  일차함수 "), { ok: false, error: "SAME_NAME" });
    const withConcept = ok(await addConcept(unit.id, "기울기"));
    const concept = withConcept.concepts[0];
    const problem = ok(await saveProblem({ unit: unit.id, concept: concept.id, text: "기울기?", answer: "2", level: 1 }));
    assert.deepEqual(await removeConcept(concept.id), { ok: false, error: "HAS_PROBLEMS" });
    assert.deepEqual(await removeUnit(unit.id), { ok: false, error: "HAS_PROBLEMS" });
    ok(await removeProblem(problem.id));
    ok(await removeConcept(concept.id));
    ok(await removeUnit(unit.id));
    assert.equal((await learnOutline()).units.length, 0);
  });
});

test("문제 고치기: 개념을 옮기면 목록·개수도 옮겨 간다", async () => {
  await runWithTenant("aca-b", async () => {
    const unit = ok(await addUnit("1단원"));
    ok(await addConcept(unit.id, "가"));
    const both = ok(await addConcept(unit.id, "나"));
    const [a, b] = both.concepts;
    const p = ok(await saveProblem({ unit: unit.id, concept: a.id, text: "문제", answer: "1" }));
    ok(await saveProblem({ id: p.id, unit: unit.id, concept: b.id, text: "문제 고침", answer: "1" }));
    assert.equal((await listProblems(a.id)).length, 0);
    assert.equal((await listProblems(b.id))[0].text, "문제 고침");
    const outline = await learnOutline();
    assert.equal(outline.problemCount, 1);
    assert.deepEqual(outline.units[0].counts, { [a.id]: 0, [b.id]: 1 });
    assert.deepEqual(await saveProblem({ unit: unit.id, concept: "000000000000", text: "x", answer: "1" }), { ok: false, error: "NO_CONCEPT" });
  });
});

test("단원 순서 옮기기", async () => {
  await runWithTenant("aca-move", async () => {
    const one = ok(await addUnit("1단원"));
    ok(await addUnit("2단원"));
    const moved = ok(await moveUnit(one.id, 1));
    assert.deepEqual(
      moved.map((u) => u.name),
      ["2단원", "1단원"],
    );
  });
});

test("가져오기: 미리 보기는 저장하지 않고, 넣으면 단원·개념을 만들고 오류 줄만 건너뛴다", async () => {
  await runWithTenant("aca-c", async () => {
    const text = "단원,개념,난이도,문제,정답\n2단원,기울기,기본,문제1,2\n2단원,기울기,심화,문제2,3\n2단원,y절편,,문제3,\n";
    const preview = ok(await importProblems(text, true));
    assert.equal(preview.added, 2);
    assert.deepEqual(preview.newConcepts, ["2단원 > 기울기"]);
    assert.equal((await learnOutline()).problemCount, 0);

    const report = ok(await importProblems(text, false));
    assert.equal(report.added, 2);
    assert.deepEqual(report.errors, [{ line: 4, error: "NO_ANSWER" }]);
    const outline = await learnOutline();
    assert.equal(outline.units.length, 1);
    assert.deepEqual(
      outline.units[0].concepts.map((c) => c.name),
      ["기울기"],
    );
    const list = await listProblems(outline.units[0].concepts[0].id);
    assert.deepEqual(
      list.map((p) => [p.text, p.level]),
      [
        ["문제2", 3],
        ["문제1", 1],
      ],
    );
    // 다시 가져오면 같은 단원·개념에 붙는다.
    ok(await importProblems("단원,개념,문제,정답\n 2단원 ,기울기,문제4,5", false));
    assert.equal((await learnOutline()).units[0].counts[outline.units[0].concepts[0].id], 3);
  });
  // 다른 가게에는 없다.
  assert.equal((await runWithTenant("aca-other", () => learnOutline())).problemCount, 0);
});

test("반·학생: 명단 붙여넣기, 없는 반은 만들고, 코드로 찾고, 코드 바꾸면 옛 코드는 못 쓴다", async () => {
  await runWithTenant("aca-d", async () => {
    const klass = ok(await addClass("중2-A"));
    const added = ok(await addStudents("학생1\n학생2, 중2-B\n", klass.id));
    assert.equal(added.length, 2);
    assert.equal(added[0].classId, klass.id);
    assert.notEqual(added[1].classId, klass.id);
    assert.equal(new Set(added.map((s) => s.code)).size, 2);
    assert.equal((await studentByCode(added[0].code))?.name, "학생1");

    const old = added[0].code;
    const changed = ok(await resetCode(added[0].id));
    assert.notEqual(changed.code, old);
    assert.equal(await studentByCode(old), null);
    assert.equal((await studentByCode(changed.code))?.id, added[0].id);

    ok(await removeClass(klass.id));
    assert.equal((await readStudents())[0].classId, null);
    ok(await removeStudent(added[1].id));
    assert.equal(await studentByCode(added[1].code), null);
    assert.equal((await learnOutline()).students.length, 1);
  });
});

test("채점: 같은 회차·같은 문제는 바꿔 쓰고, 비우면 지우고, 리포트에 반영된다", async () => {
  const { saveMarks, gradeSheet, studentReportFor, classReportFor, readAttempts } = await import("./learnStore.ts");
  await runWithTenant("aca-grade", async () => {
    const unit = ok(await addUnit("2단원"));
    const concept = ok(await addConcept(unit.id, "기울기")).concepts[0];
    const p1 = ok(await saveProblem({ unit: unit.id, concept: concept.id, text: "1", answer: "1" }, 1000));
    const p2 = ok(await saveProblem({ unit: unit.id, concept: concept.id, text: "2", answer: "2" }, 2000));
    const klass = ok(await addClass("중2-A"));
    const [kim, lee] = ok(await addStudents("김\n이", klass.id));

    const first = ok(
      await saveMarks("1회", [
        { student: kim.id, problem: p1.id, correct: false },
        { student: kim.id, problem: p2.id, correct: false },
        { student: lee.id, problem: p1.id, correct: true },
        { student: "nobody", problem: p1.id, correct: true },
      ]),
    );
    assert.equal(first.saved, 3);
    // 다시 채점: 바꿔 쓰기(두 번 세지 않음) + 한 칸 지우기.
    ok(
      await saveMarks("1회", [
        { student: kim.id, problem: p1.id, correct: true },
        { student: kim.id, problem: p2.id, correct: null },
      ]),
    );
    assert.equal((await readAttempts(kim.id)).length, 1);
    ok(await saveMarks("2회", [{ student: kim.id, problem: p2.id, correct: false }]));

    const sheet = await gradeSheet(klass.id, concept.id, "1회");
    assert.deepEqual(
      sheet.problems.map((p) => p.text),
      ["1", "2"],
    );
    assert.deepEqual(sheet.marks[kim.id], { [p1.id]: true });

    const report = ok(await studentReportFor(kim.id)).report;
    assert.deepEqual(report.sessions, ["1회", "2회"]);
    assert.equal(report.attempts, 2);
    const cls = await classReportFor(klass.id);
    assert.equal(cls.report.rows.length, 2);
    assert.ok(cls.report.avg[concept.id] > 0);

    // 학생을 지우면 기록도 지운다.
    ok(await removeStudent(kim.id));
    assert.equal((await readAttempts(kim.id)).length, 0);
  });
});

test("반 카드·학생 요약·채점 기록(문제 번호)", async () => {
  const { saveMarks, classOverview, classReportFor, studentReportFor } = await import("./learnStore.ts");
  await runWithTenant("aca-cards", async () => {
    const unit = ok(await addUnit("1단원"));
    const concept = ok(await addConcept(unit.id, "가")).concepts[0];
    const p1 = ok(await saveProblem({ unit: unit.id, concept: concept.id, text: "첫 문제", answer: "1" }, 1));
    const p2 = ok(await saveProblem({ unit: unit.id, concept: concept.id, text: "둘째 문제", answer: "2" }, 2));
    const klass = ok(await addClass("A반"));
    const [kim] = ok(await addStudents("김\n박", klass.id));
    ok(await addStudents("반없음", null));
    ok(await saveMarks("1회", [{ student: kim.id, problem: p1.id, correct: true }, { student: kim.id, problem: p2.id, correct: false }]));

    const { classes } = await classOverview();
    assert.deepEqual(
      classes.map((c) => [c.id === klass.id ? "A" : c.id, c.students, c.graded]),
      [
        ["A", 2, 1],
        ["none", 1, 0],
      ],
    );
    assert.equal(classes[0].weakest?.concept, concept.id);
    const detail = await classReportFor(klass.id);
    assert.equal(detail.summaries[kim.id].lastSession, "1회");
    const records = ok(await studentReportFor(kim.id)).records;
    assert.deepEqual(
      records.map((r) => [r.number, r.text, r.correct]).sort(),
      [
        [1, "첫 문제", true],
        [2, "둘째 문제", false],
      ],
    );
  });
});

test("시험지: 학생 한 명·반 학생마다·반 공통, 묶음, 읽기·지우기", async () => {
  const { saveMarks, makeSheets, readSheets, listSheets, batchIds, removeSheet } = await import("./learnStore.ts");
  await runWithTenant("aca-sheet", async () => {
    const unit = ok(await addUnit("2단원"));
    ok(await addConcept(unit.id, "기울기"));
    const both = ok(await addConcept(unit.id, "y절편"));
    const [slope, yint] = both.concepts;
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push(ok(await saveProblem({ unit: unit.id, concept: slope.id, text: `기울기${i}`, answer: "1", level: (i % 3) + 1 }, 100 + i)).id);
    for (let i = 0; i < 6; i++) ok(await saveProblem({ unit: unit.id, concept: yint.id, text: `y${i}`, answer: "1", level: (i % 3) + 1 }, 200 + i));
    const klass = ok(await addClass("A반"));
    const [kim, lee] = ok(await addStudents("김\n이", klass.id));
    ok(await saveMarks("1회", ids.slice(0, 3).map((problem) => ({ student: kim.id, problem, correct: false }))));

    const one = ok(await makeSheets({ mode: "student", student: kim.id, title: "맞춤 1", count: 6, now: [yint.id], seed: 1 }));
    assert.equal(one.length, 1);
    assert.equal(one[0].items.length, 6);
    assert.equal(one[0].title, "맞춤 1");
    // 틀린 기울기가 취약 몫으로 들어간다.
    assert.ok(one[0].items.some((i) => i.kind === "weak" && i.concept === slope.id));

    const each = ok(await makeSheets({ mode: "each", classId: klass.id, count: 5, seed: 2 }));
    assert.deepEqual(each.map((s) => s.student).sort(), [kim.id, lee.id].sort());
    assert.equal(new Set(each.map((s) => s.batch)).size, 1);
    assert.deepEqual((await batchIds(each[0].batch)).sort(), each.map((s) => s.id).sort());

    const common = ok(await makeSheets({ mode: "common", classId: klass.id, count: 5 }));
    assert.equal(common[0].student, null);

    const detail = await readSheets([one[0].id]);
    assert.equal(detail[0].studentName, "김");
    assert.equal(Object.keys(detail[0].problems).length, 6);
    assert.ok(detail[0].problems[detail[0].items[0].problem].number >= 1);

    assert.equal((await listSheets({ student: kim.id })).length, 2);
    assert.equal((await listSheets({ classId: klass.id })).length, 4);
    ok(await removeSheet(one[0].id));
    assert.equal((await listSheets({ student: kim.id })).length, 1);
    assert.deepEqual(await makeSheets({ mode: "each", classId: "000000000000" }), { ok: false, error: "NO_CLASS" });
  });
});
