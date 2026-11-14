import { randomBytes } from "node:crypto";
import {
  kvDelete,
  kvGetJson,
  kvGetJsonMany,
  kvHashGetAll,
  kvHashIncrMany,
  kvSetJson,
  kvSetJsonIfAbsent,
  kvZAdd,
  kvZRem,
  kvZRevRange,
} from "@community/core/server/kv.ts";
import {
  LEARN_LIMITS,
  checkProblem,
  cleanLine,
  makeCode,
  nameKey,
  parseRoster,
  planImport,
  type ImportError,
  type LearnClass,
  type LearnOutline,
  type Problem,
  type Student,
  type Unit,
} from "../learn/rules.ts";
import { classReport, cleanSession, studentReport, summarize, type Attempt, type ClassReport, type ConceptRef, type StudentReport, type StudentSummary } from "../learn/diagnose.ts";

/**
 * 학습(학원) 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "learn").
 *
 *   learn:v1:units          Unit[] (단원 → 개념, 순서 그대로)
 *   learn:v1:q:<문제>       Problem
 *   learn:v1:c:<개념>       그 개념 문제 목록(점수 = 넣은 시각)
 *   learn:v1:counts         개념별 문제 수(해시)
 *   learn:v1:classes        LearnClass[]
 *   learn:v1:students       Student[]
 *   learn:v1:code:<코드>    학생 아이디(입장 코드 → 학생)
 *   learn:v1:a:<학생>       Attempt[] 풀이 기록(시각 순, 최근 3,000개)
 *
 * 명단·단원은 한 덩어리 JSON(작고, 관리자만 고친다). 문제는 한 줄씩.
 */

const UNITS = "learn:v1:units";
const COUNTS = "learn:v1:counts";
const CLASSES = "learn:v1:classes";
const STUDENTS = "learn:v1:students";
const problemKey = (id: string) => `learn:v1:q:${id}`;
const conceptList = (id: string) => `learn:v1:c:${id}`;
const codeKey = (code: string) => `learn:v1:code:${code}`;
const attemptsKey = (student: string) => `learn:v1:a:${student}`;
const ATTEMPTS_KEEP = 3000;

const newId = () => randomBytes(6).toString("hex");
const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{12}$/.test(value);

export type LearnResult<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });

// ── 단원·개념 ─────────────────────────

export async function readUnits(): Promise<Unit[]> {
  return (await kvGetJson<Unit[]>(UNITS)) ?? [];
}

const writeUnits = (units: Unit[]) => kvSetJson(UNITS, units);

export async function conceptCounts(): Promise<Record<string, number>> {
  return kvHashGetAll(COUNTS);
}

export async function addUnit(name: unknown): Promise<LearnResult<Unit>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const units = await readUnits();
  if (units.length >= LEARN_LIMITS.units) return fail("TOO_MANY");
  if (units.some((unit) => nameKey(unit.name) === nameKey(clean))) return fail("SAME_NAME");
  const unit: Unit = { id: newId(), name: clean, concepts: [] };
  await writeUnits([...units, unit]);
  return done(unit);
}

export async function renameUnit(id: unknown, name: unknown): Promise<LearnResult<Unit>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const units = await readUnits();
  const unit = units.find((u) => u.id === id);
  if (!unit) return fail("NOT_FOUND");
  if (units.some((u) => u.id !== unit.id && nameKey(u.name) === nameKey(clean))) return fail("SAME_NAME");
  unit.name = clean;
  await writeUnits(units);
  return done(unit);
}

/** 단원 순서 옮기기(위 -1 / 아래 +1). */
export async function moveUnit(id: unknown, by: unknown): Promise<LearnResult<Unit[]>> {
  const units = await readUnits();
  const from = units.findIndex((u) => u.id === id);
  if (from < 0) return fail("NOT_FOUND");
  const to = from + (by === -1 ? -1 : 1);
  if (to < 0 || to >= units.length) return done(units);
  const [unit] = units.splice(from, 1);
  units.splice(to, 0, unit);
  await writeUnits(units);
  return done(units);
}

/** 문제가 남은 단원·개념은 지우지 않는다(실수로 문제를 잃지 않게). */
export async function removeUnit(id: unknown): Promise<LearnResult<true>> {
  const units = await readUnits();
  const unit = units.find((u) => u.id === id);
  if (!unit) return fail("NOT_FOUND");
  const counts = await conceptCounts();
  if (unit.concepts.some((c) => (counts[c.id] ?? 0) > 0)) return fail("HAS_PROBLEMS");
  await writeUnits(units.filter((u) => u.id !== unit.id));
  return done(true);
}

export async function addConcept(unitId: unknown, name: unknown): Promise<LearnResult<Unit>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const units = await readUnits();
  const unit = units.find((u) => u.id === unitId);
  if (!unit) return fail("NOT_FOUND");
  if (unit.concepts.length >= LEARN_LIMITS.conceptsPerUnit) return fail("TOO_MANY");
  if (unit.concepts.some((c) => nameKey(c.name) === nameKey(clean))) return fail("SAME_NAME");
  unit.concepts.push({ id: newId(), name: clean });
  await writeUnits(units);
  return done(unit);
}

export async function renameConcept(conceptId: unknown, name: unknown): Promise<LearnResult<Unit>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const units = await readUnits();
  const unit = units.find((u) => u.concepts.some((c) => c.id === conceptId));
  const concept = unit?.concepts.find((c) => c.id === conceptId);
  if (!unit || !concept) return fail("NOT_FOUND");
  if (unit.concepts.some((c) => c.id !== concept.id && nameKey(c.name) === nameKey(clean))) return fail("SAME_NAME");
  concept.name = clean;
  await writeUnits(units);
  return done(unit);
}

export async function removeConcept(conceptId: unknown): Promise<LearnResult<true>> {
  const units = await readUnits();
  const unit = units.find((u) => u.concepts.some((c) => c.id === conceptId));
  if (!unit) return fail("NOT_FOUND");
  if (((await conceptCounts())[conceptId as string] ?? 0) > 0) return fail("HAS_PROBLEMS");
  unit.concepts = unit.concepts.filter((c) => c.id !== conceptId);
  await writeUnits(units);
  return done(true);
}

/** 이름으로 단원·개념 찾기, 없으면 만든다(가져오기용). units를 고쳐 두고 저장은 부른 쪽이. */
function ensureConcept(units: Unit[], unitName: string, conceptName: string): { unit: Unit; conceptId: string } {
  let unit = units.find((u) => nameKey(u.name) === nameKey(unitName));
  if (!unit) {
    unit = { id: newId(), name: unitName, concepts: [] };
    units.push(unit);
  }
  let concept = unit.concepts.find((c) => nameKey(c.name) === nameKey(conceptName));
  if (!concept) {
    concept = { id: newId(), name: conceptName };
    unit.concepts.push(concept);
  }
  return { unit, conceptId: concept.id };
}

// ── 문제 ─────────────────────────

export async function readProblem(id: unknown): Promise<Problem | null> {
  return isId(id) ? kvGetJson<Problem>(problemKey(id)) : null;
}

/** 그 개념 문제(새것부터). */
export async function listProblems(conceptId: unknown, limit = 200): Promise<Problem[]> {
  if (!isId(conceptId)) return [];
  const rows = await kvZRevRange(conceptList(conceptId), 0, limit - 1);
  const problems = await kvGetJsonMany<Problem>(rows.map((row) => problemKey(row.member)));
  return problems.filter((p): p is Problem => p !== null);
}

async function totalProblems(): Promise<number> {
  return Object.values(await conceptCounts()).reduce((sum, n) => sum + Math.max(0, n), 0);
}

/** 새로 넣거나(id 없음) 고치기. 개념을 옮기면 목록·개수도 옮긴다. */
export async function saveProblem(input: Record<string, unknown>, now = Date.now()): Promise<LearnResult<Problem>> {
  const units = await readUnits();
  const unit = units.find((u) => u.id === input.unit);
  if (!unit || !unit.concepts.some((c) => c.id === input.concept)) return fail("NO_CONCEPT");
  const checked = checkProblem(input);
  if (!checked.ok) return fail(checked.error);
  const before = input.id === undefined ? null : await readProblem(input.id);
  if (input.id !== undefined && !before) return fail("NOT_FOUND");
  if (!before && (await totalProblems()) >= LEARN_LIMITS.problems) return fail("TOO_MANY");
  const problem: Problem = {
    ...checked.problem,
    id: before?.id ?? newId(),
    unit: unit.id,
    concept: input.concept as string,
    at: before?.at ?? now,
  };
  await kvSetJson(problemKey(problem.id), problem);
  if (!before || before.concept !== problem.concept) {
    if (before) {
      await kvZRem(conceptList(before.concept), before.id);
      await kvHashIncrMany(COUNTS, { [before.concept]: -1 });
    }
    await kvZAdd(conceptList(problem.concept), problem.at, problem.id);
    await kvHashIncrMany(COUNTS, { [problem.concept]: 1 });
  }
  return done(problem);
}

export async function removeProblem(id: unknown): Promise<LearnResult<true>> {
  const problem = await readProblem(id);
  if (!problem) return fail("NOT_FOUND");
  await kvZRem(conceptList(problem.concept), problem.id);
  await kvHashIncrMany(COUNTS, { [problem.concept]: -1 });
  await kvDelete([problemKey(problem.id)]);
  return done(true);
}

// ── 가져오기(붙여넣기·CSV) ─────────────────────────

export type ImportReport = { added: number; errors: ImportError[]; newUnits: string[]; newConcepts: string[] };

/** dryRun이면 미리 보기만. 오류 줄은 건너뛰고 나머지는 넣는다(어느 줄이 빠졌는지 돌려준다). */
export async function importProblems(text: unknown, dryRun: boolean, now = Date.now()): Promise<LearnResult<ImportReport>> {
  if (typeof text !== "string" || !text.trim()) return fail("NO_TEXT");
  if (text.length > 2_000_000) return fail("TOO_BIG");
  const units = await readUnits();
  const plan = planImport(text, units);
  const report: ImportReport = { added: 0, errors: plan.errors, newUnits: plan.newUnits, newConcepts: plan.newConcepts };
  if (dryRun || plan.rows.length === 0) return done({ ...report, added: dryRun ? plan.rows.length : 0 });
  const room = LEARN_LIMITS.problems - (await totalProblems());
  if (room < plan.rows.length) return fail("TOO_MANY");
  if (units.length + plan.newUnits.length > LEARN_LIMITS.units) return fail("TOO_MANY_UNITS");

  const placed = plan.rows.map((row) => ({ row, ...ensureConcept(units, row.unit, row.concept) }));
  await writeUnits(units);
  const counts: Record<string, number> = {};
  for (const [index, { row, unit, conceptId }] of placed.entries()) {
    // 같은 시각이면 목록 순서가 섞이니 줄 순서대로 1ms씩.
    const problem: Problem = { ...row.problem, id: newId(), unit: unit.id, concept: conceptId, at: now + index };
    await kvSetJson(problemKey(problem.id), problem);
    await kvZAdd(conceptList(conceptId), problem.at, problem.id);
    counts[conceptId] = (counts[conceptId] ?? 0) + 1;
  }
  await kvHashIncrMany(COUNTS, counts);
  return done({ ...report, added: placed.length });
}

// ── 반·학생 ─────────────────────────

export async function readClasses(): Promise<LearnClass[]> {
  return (await kvGetJson<LearnClass[]>(CLASSES)) ?? [];
}

export async function readStudents(): Promise<Student[]> {
  return (await kvGetJson<Student[]>(STUDENTS)) ?? [];
}

export async function addClass(name: unknown): Promise<LearnResult<LearnClass>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const classes = await readClasses();
  if (classes.length >= LEARN_LIMITS.classes) return fail("TOO_MANY");
  if (classes.some((c) => nameKey(c.name) === nameKey(clean))) return fail("SAME_NAME");
  const next: LearnClass = { id: newId(), name: clean };
  await kvSetJson(CLASSES, [...classes, next]);
  return done(next);
}

/** 반을 지우면 그 반 학생은 반 없음으로. */
export async function removeClass(id: unknown): Promise<LearnResult<true>> {
  const classes = await readClasses();
  if (!classes.some((c) => c.id === id)) return fail("NOT_FOUND");
  await kvSetJson(
    CLASSES,
    classes.filter((c) => c.id !== id),
  );
  const students = await readStudents();
  await kvSetJson(
    STUDENTS,
    students.map((s) => (s.classId === id ? { ...s, classId: null } : s)),
  );
  return done(true);
}

/** 겹치지 않는 코드를 잡는다(SET NX). */
async function claimCode(studentId: string): Promise<string> {
  for (let tries = 0; tries < 20; tries++) {
    const code = makeCode((n) => randomBytes(n));
    if (await kvSetJsonIfAbsent(codeKey(code), studentId)) return code;
  }
  throw new Error("learn: no free code");
}

/**
 * 명단 붙여넣기(줄마다 "이름" 또는 "이름, 반"). 반 칸이 비면 classId(고른 반).
 * 없는 반 이름은 새 반으로 만든다.
 */
export async function addStudents(text: unknown, classId: unknown, now = Date.now()): Promise<LearnResult<Student[]>> {
  if (typeof text !== "string") return fail("NO_TEXT");
  const rows = parseRoster(text);
  if (rows.length === 0) return fail("NO_TEXT");
  const students = await readStudents();
  if (students.length + rows.length > LEARN_LIMITS.students) return fail("TOO_MANY");
  const classes = await readClasses();
  const fallback = classes.some((c) => c.id === classId) ? (classId as string) : null;
  let classesChanged = false;
  const added: Student[] = [];
  for (const [index, row] of rows.entries()) {
    let target = fallback;
    if (row.className) {
      let found = classes.find((c) => nameKey(c.name) === nameKey(row.className));
      if (!found) {
        if (classes.length >= LEARN_LIMITS.classes) return fail("TOO_MANY_CLASSES");
        found = { id: newId(), name: row.className };
        classes.push(found);
        classesChanged = true;
      }
      target = found.id;
    }
    const id = newId();
    added.push({ id, name: row.name, classId: target, code: await claimCode(id), at: now + index });
  }
  if (classesChanged) await kvSetJson(CLASSES, classes);
  await kvSetJson(STUDENTS, [...students, ...added]);
  return done(added);
}

export async function updateStudent(id: unknown, patch: { name?: unknown; classId?: unknown }): Promise<LearnResult<Student>> {
  const students = await readStudents();
  const student = students.find((s) => s.id === id);
  if (!student) return fail("NOT_FOUND");
  if (patch.name !== undefined) {
    const name = cleanLine(patch.name, LEARN_LIMITS.name);
    if (!name) return fail("NO_NAME");
    student.name = name;
  }
  if (patch.classId !== undefined) {
    if (patch.classId === null) student.classId = null;
    else if ((await readClasses()).some((c) => c.id === patch.classId)) student.classId = patch.classId as string;
    else return fail("NO_CLASS");
  }
  await kvSetJson(STUDENTS, students);
  return done(student);
}

/** 코드 다시 만들기(잃어버렸거나 남이 알게 됐을 때). 옛 코드는 바로 못 쓴다. */
export async function resetCode(id: unknown): Promise<LearnResult<Student>> {
  const students = await readStudents();
  const student = students.find((s) => s.id === id);
  if (!student) return fail("NOT_FOUND");
  await kvDelete([codeKey(student.code)]);
  student.code = await claimCode(student.id);
  await kvSetJson(STUDENTS, students);
  return done(student);
}

export async function removeStudent(id: unknown): Promise<LearnResult<true>> {
  const students = await readStudents();
  const student = students.find((s) => s.id === id);
  if (!student) return fail("NOT_FOUND");
  await kvDelete([codeKey(student.code), attemptsKey(student.id)]);
  await kvSetJson(
    STUDENTS,
    students.filter((s) => s.id !== student.id),
  );
  return done(true);
}

/** 입장 코드 → 학생(M5 학생 화면에서 쓴다). */
export async function studentByCode(code: string): Promise<Student | null> {
  const id = await kvGetJson<string>(codeKey(code));
  if (!id) return null;
  return (await readStudents()).find((s) => s.id === id && s.code === code) ?? null;
}

// ── 관리자 첫 화면 ─────────────────────────

export async function learnOutline(): Promise<LearnOutline> {
  const [units, counts, classes, students] = await Promise.all([readUnits(), conceptCounts(), readClasses(), readStudents()]);
  return {
    units: units.map((unit) => ({ ...unit, counts: Object.fromEntries(unit.concepts.map((c) => [c.id, Math.max(0, counts[c.id] ?? 0)])) })),
    classes,
    students,
    problemCount: Object.values(counts).reduce((sum, n) => sum + Math.max(0, n), 0),
  };
}

// ── 풀이 기록·진단(M2) ─────────────────────────

export async function readAttempts(student: string): Promise<Attempt[]> {
  return (await kvGetJson<Attempt[]>(attemptsKey(student))) ?? [];
}

/** 학원 안 모든 개념(단원 이름 붙여서, 단원 순서대로). */
export async function conceptRefs(): Promise<ConceptRef[]> {
  return (await readUnits()).flatMap((unit) => unit.concepts.map((c) => ({ id: c.id, name: c.name, unit: unit.name })));
}

type Mark = { student: string; problem: string; correct: boolean | null; hint?: number; ms?: number };

/**
 * 채점 넣기: 같은 회차·같은 문제는 새 값으로 바꾼다(다시 채점해도 두 번 세지 않게). correct가 null이면 그 칸을 지운다.
 * 학생·문제가 없으면 그 칸은 건너뛴다.
 */
export async function saveMarks(sessionInput: unknown, marks: unknown, now = Date.now()): Promise<LearnResult<{ saved: number; session: string }>> {
  if (!Array.isArray(marks) || marks.length === 0) return fail("NO_MARKS");
  if (marks.length > 5000) return fail("TOO_MANY");
  const session = cleanSession(sessionInput, now);
  const students = new Set((await readStudents()).map((s) => s.id));
  const problemIds = [...new Set(marks.map((m: Mark) => m?.problem).filter(isId))];
  const problems = new Map((await kvGetJsonMany<Problem>(problemIds.map(problemKey))).filter((p): p is Problem => p !== null).map((p) => [p.id, p]));
  const byStudent = new Map<string, Mark[]>();
  for (const raw of marks as Mark[]) {
    if (!raw || !students.has(raw.student) || !problems.has(raw.problem)) continue;
    if (raw.correct !== true && raw.correct !== false && raw.correct !== null) continue;
    const list = byStudent.get(raw.student) ?? [];
    list.push(raw);
    byStudent.set(raw.student, list);
  }
  let saved = 0;
  for (const [student, list] of byStudent) {
    const touched = new Set(list.map((m) => m.problem));
    const kept = (await readAttempts(student)).filter((a) => !(a.session === session && touched.has(a.problem)));
    list.forEach((m, index) => {
      if (m.correct === null) return;
      const problem = problems.get(m.problem)!;
      kept.push({
        problem: problem.id,
        concept: problem.concept,
        correct: m.correct,
        hint: Number.isInteger(m.hint) ? Math.max(0, Math.min(5, m.hint as number)) : 0,
        ms: typeof m.ms === "number" && m.ms > 0 ? Math.min(Math.round(m.ms), 3_600_000) : 0,
        session,
        at: now + index,
      });
      saved++;
    });
    kept.sort((a, b) => a.at - b.at);
    await kvSetJson(attemptsKey(student), kept.slice(-ATTEMPTS_KEEP));
  }
  return done({ saved, session });
}

/** 채점표: 반(또는 전체·반 없음) 학생 × 그 개념 문제, 그 회차에 이미 넣은 칸. 문제는 넣은 순서(1번부터). */
export async function gradeSheet(classId: unknown, conceptId: unknown, sessionInput: unknown, now = Date.now()) {
  const session = cleanSession(sessionInput, now);
  const students = (await readStudents()).filter((s) => classId === "all" || (classId === "none" ? s.classId === null : s.classId === classId));
  const problems = (await listProblems(conceptId, 500)).reverse();
  const ids = new Set(problems.map((p) => p.id));
  const marks: Record<string, Record<string, boolean>> = {};
  for (const student of students) {
    for (const a of await readAttempts(student.id)) {
      if (a.session === session && ids.has(a.problem)) (marks[student.id] ??= {})[a.problem] = a.correct;
    }
  }
  return { session, students, problems, marks };
}

async function classmates(classId: string | null | "all"): Promise<Student[]> {
  const students = await readStudents();
  return classId === "all" ? students : students.filter((s) => s.classId === classId);
}

export async function classReportFor(
  classId: unknown,
): Promise<{ students: Student[]; concepts: ConceptRef[]; report: ClassReport; summaries: Record<string, StudentSummary> }> {
  const target = classId === "all" ? "all" : classId === "none" ? null : typeof classId === "string" ? classId : "all";
  const students = await classmates(target);
  const byStudent = await Promise.all(students.map(async (s) => ({ student: s.id, attempts: await readAttempts(s.id) })));
  return {
    students,
    concepts: await conceptRefs(),
    report: classReport(byStudent),
    summaries: Object.fromEntries(byStudent.map((b) => [b.student, summarize(b.attempts)])),
  };
}

export type ClassCard = {
  /** 반 id, 반 없는 학생 묶음은 "none". */
  id: string;
  name: string;
  students: number;
  /** 채점 기록이 있는 학생 수. */
  graded: number;
  avg: number | null;
  weakest: { concept: string; mastery: number } | null;
};

/** 반 목록 카드: 학생 수, 반 평균 숙달도, 반에서 가장 낮은 개념(반 평균 기준). */
export async function classOverview(): Promise<{ classes: ClassCard[]; concepts: ConceptRef[] }> {
  const [classes, students, concepts] = await Promise.all([readClasses(), readStudents(), conceptRefs()]);
  const attempts = new Map(await Promise.all(students.map(async (s) => [s.id, await readAttempts(s.id)] as const)));
  const card = (id: string, name: string, members: Student[]): ClassCard => {
    const report = classReport(members.map((m) => ({ student: m.id, attempts: attempts.get(m.id) ?? [] })));
    const graded = report.rows.filter((r) => r.attempts > 0);
    const avgs = graded.map((r) => Object.values(r.now)).map((v) => v.reduce((a, b) => a + b, 0) / v.length);
    const low = Object.entries(report.avg).sort((a, b) => a[1] - b[1])[0];
    return {
      id,
      name,
      students: members.length,
      graded: graded.length,
      avg: avgs.length ? Math.round(avgs.reduce((a, b) => a + b, 0) / avgs.length) : null,
      weakest: low ? { concept: low[0], mastery: low[1] } : null,
    };
  };
  const cards = classes.map((c) => card(c.id, c.name, students.filter((s) => s.classId === c.id)));
  const loose = students.filter((s) => s.classId === null);
  if (loose.length) cards.push(card("none", "", loose));
  return { classes: cards, concepts };
}

export type RecordRow = Attempt & { number: number; text: string };

/** 학생 채점 기록(새 회차부터): 문제 번호(그 개념에서 넣은 순서)·본문 붙여서. */
async function recordsOf(attempts: Attempt[]): Promise<RecordRow[]> {
  const concepts = [...new Set(attempts.map((a) => a.concept))];
  const numbers = new Map<string, { number: number; text: string }>();
  for (const concept of concepts) {
    const list = (await listProblems(concept, 500)).reverse();
    list.forEach((p, i) => numbers.set(p.id, { number: i + 1, text: p.text }));
  }
  return attempts
    .filter((a) => numbers.has(a.problem))
    .map((a) => ({ ...a, ...numbers.get(a.problem)! }))
    .sort((a, b) => b.at - a.at);
}

export async function studentReportFor(
  id: unknown,
): Promise<LearnResult<{ student: Student; concepts: ConceptRef[]; report: StudentReport; records: RecordRow[] }>> {
  const student = (await readStudents()).find((s) => s.id === id);
  if (!student) return fail("NOT_FOUND");
  const mates = await classmates(student.classId ?? "all");
  const byStudent = await Promise.all(mates.map(async (s) => ({ student: s.id, attempts: await readAttempts(s.id) })));
  const avg = classReport(byStudent).avg;
  const concepts = await conceptRefs();
  const mine = byStudent.find((b) => b.student === student.id)?.attempts ?? (await readAttempts(student.id));
  return done({ student, concepts, report: studentReport(student.name, concepts, mine, avg), records: await recordsOf(mine.slice(-500)) });
}
