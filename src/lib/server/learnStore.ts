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
import { compose, cleanRatio, COUNT_MAX, COUNT_MIN, type PoolProblem, type Ratio, type SheetItem } from "../learn/compose.ts";
import { classReport, cleanSession, masteryByConcept, studentReport, summarize, type Attempt, type ClassReport, type ConceptRef, type StudentReport, type StudentSummary } from "../learn/diagnose.ts";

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
 *   learn:v1:sheets         시험지 목록(점수 = 만든 시각, 최근 2,000개)
 *   learn:v1:sheet:<시험지> Sheet(학생별 또는 반 공통, 문항 = 문제 + 몫 + 고른 이유)
 *   (학생 풀기·학부모 링크 키는 learnPlay.ts)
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

/** 새 아이디(학습 저장소와 같은 모양) — 📗 단어장 등 다른 학습 저장소가 쓴다. */
export const learnId = () => newId();

/**
 * 다른 학습 기능(📗 단어장)이 쓰는 단원 하나: 아이디로 찾아 이름이 다르면 고치고, 없으면 같은 이름 단원 → 새로 만들기.
 * 개념도 같은 식(아이디 → 이름 → 새로). 개념 아이디는 names 순서대로.
 */
export async function ensureBankUnit(
  unitId: string | null,
  name: string,
  concepts: { id: string | null; name: string }[],
): Promise<LearnResult<{ unit: string; concepts: string[] }>> {
  const clean = cleanLine(name, LEARN_LIMITS.name);
  if (!clean) return fail("NO_NAME");
  const units = await readUnits();
  let unit = unitId ? units.find((u) => u.id === unitId) : undefined;
  if (unit && nameKey(unit.name) !== nameKey(clean)) {
    if (units.some((u) => u.id !== unit!.id && nameKey(u.name) === nameKey(clean))) return fail("SAME_NAME");
    unit.name = clean;
  }
  unit ??= units.find((u) => nameKey(u.name) === nameKey(clean));
  if (!unit) {
    if (units.length >= LEARN_LIMITS.units) return fail("TOO_MANY");
    unit = { id: newId(), name: clean, concepts: [] };
    units.push(unit);
  }
  const ids: string[] = [];
  for (const want of concepts) {
    const conceptName = cleanLine(want.name, LEARN_LIMITS.name) || "1";
    let concept = want.id ? unit.concepts.find((c) => c.id === want.id) : undefined;
    if (concept && nameKey(concept.name) !== nameKey(conceptName) && !unit.concepts.some((c) => c.id !== concept!.id && nameKey(c.name) === nameKey(conceptName))) concept.name = conceptName;
    concept ??= unit.concepts.find((c) => nameKey(c.name) === nameKey(conceptName));
    if (!concept) {
      if (unit.concepts.length >= LEARN_LIMITS.conceptsPerUnit) return fail("TOO_MANY");
      concept = { id: newId(), name: conceptName };
      unit.concepts.push(concept);
    }
    ids.push(concept.id);
  }
  await writeUnits(units);
  return done({ unit: unit.id, concepts: ids });
}

/** 문제가 없는 개념은 빼고, 개념이 하나도 안 남으면 단원도 지운다(📗 단어장을 줄이거나 지울 때). */
export async function pruneBankUnit(unitId: string, keep: string[] = []): Promise<void> {
  const units = await readUnits();
  const unit = units.find((u) => u.id === unitId);
  if (!unit) return;
  const counts = await conceptCounts();
  unit.concepts = unit.concepts.filter((c) => keep.includes(c.id) || (counts[c.id] ?? 0) > 0);
  await writeUnits(unit.concepts.length ? units : units.filter((u) => u.id !== unitId));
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
  const share = await kvGetJson<{ key: string }>(`learn:v1:shareOf:${student.id}`);
  // 그 학생 질문도 지운다(학생 개인 기록).
  const asks = await kvGetJson<{ student: string }[]>("learn:v1:asks");
  if (asks?.some((x) => x.student === student.id)) await kvSetJson("learn:v1:asks", asks.filter((x) => x.student !== student.id));
  await kvDelete([codeKey(student.code), attemptsKey(student.id), `learn:v1:shareOf:${student.id}`, ...(share ? [`learn:v1:share:${share.key}`] : [])]);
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

/**
 * 문제은행 밖 풀이 한 칸(📘 교재 회독 등) 넣기·지우기 — 같은 문제·회차는 바꿔 쓴다. attempt가 null이면 그 칸만 지운다.
 * 문제 아이디는 문제은행과 겹치지 않게 접두사(`bk:`)를 붙여 온다. 채점 기록 표(recordsOf)에는 안 나오고 숙달도·리포트에만 들어간다.
 */
export async function putOutsideAttempt(student: string, problem: string, session: string, attempt: Omit<Attempt, "problem" | "session"> | null): Promise<void> {
  const kept = (await readAttempts(student)).filter((a) => !(a.problem === problem && a.session === session));
  if (attempt) kept.push({ ...attempt, problem, session });
  kept.sort((a, b) => a.at - b.at);
  await kvSetJson(attemptsKey(student), kept.slice(-ATTEMPTS_KEEP));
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
  /** 처리 안 한 학생 질문 수(learnPlay.ts). */
  asks: number;
};

/** 반 목록 카드: 학생 수, 반 평균 숙달도, 반에서 가장 낮은 개념(반 평균 기준). */
export async function classOverview(): Promise<{ classes: ClassCard[]; concepts: ConceptRef[] }> {
  const [classes, students, concepts] = await Promise.all([readClasses(), readStudents(), conceptRefs()]);
  const attempts = new Map(await Promise.all(students.map(async (s) => [s.id, await readAttempts(s.id)] as const)));
  const openAsks = ((await kvGetJson<{ student: string; status: string }[]>("learn:v1:asks")) ?? []).filter((a) => a.status === "open");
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
      asks: openAsks.filter((a) => members.some((m) => m.id === a.student)).length,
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

// ── 시험지(M3) ─────────────────────────

const SHEETS = "learn:v1:sheets";
const sheetKey = (id: string) => `learn:v1:sheet:${id}`;
const SHEETS_KEEP = 2000;
const RECENT_MS = 14 * 86_400_000;

export type Sheet = {
  id: string;
  /** 시험지 이름 = 채점 회차 이름(이 시험지를 채점하면 이 회차로 들어간다). */
  title: string;
  /** 학생별이면 학생, 반 공통이면 null. */
  student: string | null;
  classId: string | null;
  /** 한 번에 만든 묶음(반 전체 학생별 → 같은 batch). */
  batch: string;
  ratio: Ratio;
  now: string[];
  items: SheetItem[];
  short: number;
  at: number;
  /** 공개 설정이 "강사 허용"일 때 이 시험지에서 힌트를 열 수 있나. */
  hintsOpen?: boolean;
};

/** 시험지 + 문제 내용(인쇄·풀기·채점 화면용). */
export type SheetDetail = Sheet & {
  studentName: string;
  problems: Record<string, Problem & { number: number }>;
};

/** 문제은행 전부(개념별 넣은 순서 번호 붙여서). */
async function allProblems(): Promise<Map<string, Problem & { number: number }>> {
  const out = new Map<string, Problem & { number: number }>();
  for (const c of await conceptRefs()) {
    (await listProblems(c.id, 500)).reverse().forEach((p, i) => out.set(p.id, { ...p, number: i + 1 }));
  }
  return out;
}

function lastSeenOf(attempts: Attempt[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of attempts) out[a.concept] = Math.max(out[a.concept] ?? 0, a.at);
  return out;
}

export type MakeSheetsInput = {
  /** "student" 한 명 / "each" 반 학생마다 / "common" 반 공통 한 장. */
  mode?: unknown;
  student?: unknown;
  classId?: unknown;
  title?: unknown;
  ratio?: unknown;
  count?: unknown;
  now?: unknown;
  seed?: unknown;
};

export async function makeSheets(input: MakeSheetsInput, now = Date.now()): Promise<LearnResult<Sheet[]>> {
  const mode = input.mode === "each" || input.mode === "common" ? input.mode : "student";
  const students = await readStudents();
  const classes = await readClasses();
  let targets: Student[] = [];
  let classId: string | null = null;
  if (mode === "student") {
    const one = students.find((s) => s.id === input.student);
    if (!one) return fail("NOT_FOUND");
    targets = [one];
    classId = one.classId;
  } else {
    classId = input.classId === "none" ? null : classes.some((c) => c.id === input.classId) ? (input.classId as string) : null;
    if (input.classId !== "none" && classId === null) return fail("NO_CLASS");
    targets = students.filter((s) => s.classId === classId);
    if (targets.length === 0) return fail("NO_STUDENTS");
  }
  const problems = await allProblems();
  if (problems.size === 0) return fail("NO_PROBLEMS");
  const pool: PoolProblem[] = [...problems.values()].map((p) => ({ id: p.id, concept: p.concept, level: p.level }));
  const conceptIds = new Set(pool.map((p) => p.concept));
  const nowConcepts = (Array.isArray(input.now) ? input.now : []).filter((c): c is string => typeof c === "string" && conceptIds.has(c)).slice(0, 10);
  const ratio = cleanRatio(input.ratio);
  const count = Math.max(COUNT_MIN, Math.min(COUNT_MAX, Math.round(Number(input.count) || 10)));
  const title = cleanSession(input.title, now);
  const baseSeed = Number.isInteger(input.seed) ? (input.seed as number) : now % 2_147_483_647;
  const batch = newId();
  const attemptsOf = new Map(await Promise.all(targets.map(async (s) => [s.id, await readAttempts(s.id)] as const)));

  const build = (student: string | null, attempts: Attempt[], seed: number, mastery: Record<string, number>, lastSeen: Record<string, number>): Sheet => {
    const recent = new Set(attempts.filter((a) => now - a.at < RECENT_MS).map((a) => a.problem));
    const result = compose({ count, ratio, mastery, lastSeen, now: nowConcepts, pool, recent, seed, at: now });
    return { id: newId(), title, student, classId, batch, ratio, now: nowConcepts, items: result.items, short: result.short, at: now };
  };

  let sheets: Sheet[];
  if (mode === "common") {
    // 반 공통: 반 평균 숙달도, 개념별 가장 최근에 본 시각, 최근 문제는 반 전체 기준.
    const all = targets.flatMap((s) => attemptsOf.get(s.id) ?? []);
    const avg = classReport(targets.map((s) => ({ student: s.id, attempts: attemptsOf.get(s.id) ?? [] }))).avg;
    sheets = [build(null, all, baseSeed, avg, lastSeenOf(all))];
  } else {
    sheets = targets.map((s, i) => {
      const attempts = attemptsOf.get(s.id) ?? [];
      return build(s.id, attempts, baseSeed + i * 7919, masteryByConcept(attempts), lastSeenOf(attempts));
    });
  }
  for (const sheet of sheets) {
    await kvSetJson(sheetKey(sheet.id), sheet);
    await kvZAdd(SHEETS, sheet.at, sheet.id);
  }
  await trimSheets();
  return done(sheets);
}

/** 다른 기능이 고른 문항으로 만든 시험지 저장(📗 단어 시험) — 자동 조합 시험지와 같은 곳·같은 모양. */
export async function putSheets(sheets: Sheet[]): Promise<void> {
  for (const sheet of sheets) {
    await kvSetJson(sheetKey(sheet.id), sheet);
    await kvZAdd(SHEETS, sheet.at, sheet.id);
  }
  await trimSheets();
}

async function trimSheets() {
  const extra = await kvZRevRange(SHEETS, SHEETS_KEEP, SHEETS_KEEP + 200);
  if (extra.length === 0) return;
  await kvDelete(extra.map((row) => sheetKey(row.member)));
  for (const row of extra) await kvZRem(SHEETS, row.member);
}

/** 시험지 목록(새것부터). student나 classId로 거른다. */
export async function listSheets(filter: { student?: unknown; classId?: unknown }, limit = 30): Promise<Sheet[]> {
  const rows = await kvZRevRange(SHEETS, 0, 400);
  const sheets = (await kvGetJsonMany<Sheet>(rows.map((r) => sheetKey(r.member)))).filter((s): s is Sheet => s !== null);
  return sheets
    .filter((s) => (filter.student ? s.student === filter.student : true))
    .filter((s) => (filter.classId ? (filter.classId === "none" ? s.classId === null : s.classId === filter.classId) : true))
    .slice(0, limit);
}

/** 시험지 여러 장(인쇄·채점용) — 문제 내용·학생 이름 붙여서. 없는 것은 뺀다. */
export async function readSheets(ids: unknown): Promise<SheetDetail[]> {
  const list = (Array.isArray(ids) ? ids : []).filter(isId).slice(0, 200);
  const sheets = (await kvGetJsonMany<Sheet>(list.map(sheetKey))).filter((s): s is Sheet => s !== null);
  if (sheets.length === 0) return [];
  const problems = await allProblems();
  const names = new Map((await readStudents()).map((s) => [s.id, s.name]));
  return sheets.map((sheet) => ({
    ...sheet,
    items: sheet.items.filter((item) => problems.has(item.problem)),
    studentName: sheet.student ? (names.get(sheet.student) ?? "") : "",
    problems: Object.fromEntries(sheet.items.filter((i) => problems.has(i.problem)).map((i) => [i.problem, problems.get(i.problem)!])),
  }));
}

/** 묶음(batch) 하나의 시험지 아이디들(반 전체 인쇄). */
export async function batchIds(batch: unknown): Promise<string[]> {
  if (!isId(batch)) return [];
  return (await listSheets({}, 400)).filter((s) => s.batch === batch).map((s) => s.id).reverse();
}

export async function readSheet(id: unknown): Promise<Sheet | null> {
  return isId(id) ? kvGetJson<Sheet>(sheetKey(id)) : null;
}

/** 강사 허용: 이 시험지에서 학생이 힌트를 열 수 있게(또는 닫게). */
export async function setSheetHints(id: unknown, open: unknown): Promise<LearnResult<Sheet>> {
  const sheet = await readSheet(id);
  if (!sheet) return fail("NOT_FOUND");
  sheet.hintsOpen = open === true;
  await kvSetJson(sheetKey(sheet.id), sheet);
  return done(sheet);
}

export async function removeSheet(id: unknown): Promise<LearnResult<true>> {
  if (!isId(id) || !(await kvGetJson<Sheet>(sheetKey(id)))) return fail("NOT_FOUND");
  await kvDelete([sheetKey(id)]);
  await kvZRem(SHEETS, id);
  return done(true);
}
