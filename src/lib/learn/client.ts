import { postAction } from "@community/core/api.ts";
import type { Problem, ProblemInput, LearnClass, LearnOutline, Student, Unit } from "./rules";
import type { Attempt, ClassReport, ConceptRef, StudentReport, StudentSummary } from "./diagnose";
import type { Ratio, SheetItem } from "./compose";

/** 화면 → /api/learn(가게 관리자). 서버 동작 설명은 app/api/learn/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/learn", { action, ...body });

export type ImportReport = { added: number; errors: { line: number; error: string }[]; newUnits: string[]; newConcepts: string[] };

export const learnApi = {
  outline: () => call<LearnOutline>("outline"),
  addUnit: (name: string) => call<{ unit: Unit }>("unit.add", { name }),
  renameUnit: (id: string, name: string) => call<{ unit: Unit }>("unit.rename", { id, name }),
  moveUnit: (id: string, by: -1 | 1) => call<{ units: Unit[] }>("unit.move", { id, by }),
  removeUnit: (id: string) => call<{ ok: true }>("unit.remove", { id }),
  addConcept: (unit: string, name: string) => call<{ unit: Unit }>("concept.add", { unit, name }),
  renameConcept: (id: string, name: string) => call<{ unit: Unit }>("concept.rename", { id, name }),
  removeConcept: (id: string) => call<{ ok: true }>("concept.remove", { id }),
  problems: (concept: string) => call<{ problems: Problem[] }>("problems", { concept }),
  saveProblem: (problem: ProblemInput & { id?: string }) => call<{ problem: Problem }>("problem.save", { problem }),
  removeProblem: (id: string) => call<{ ok: true }>("problem.remove", { id }),
  importText: (text: string, dryRun: boolean) => call<ImportReport>("import", { text, dryRun }),
  addClass: (name: string) => call<{ class: LearnClass }>("class.add", { name }),
  removeClass: (id: string) => call<{ ok: true }>("class.remove", { id }),
  addStudents: (text: string, classId: string | null) => call<{ students: Student[] }>("students.add", { text, classId }),
  updateStudent: (id: string, patch: { name?: string; classId?: string | null }) => call<{ student: Student }>("student.update", { id, ...patch }),
  resetCode: (id: string) => call<{ student: Student }>("student.code", { id }),
  removeStudent: (id: string) => call<{ ok: true }>("student.remove", { id }),
  gradeSheet: (classId: string, concept: string, session: string) => call<GradeSheet>("grade.sheet", { classId, concept, session }),
  saveMarks: (session: string, marks: Mark[]) => call<{ saved: number; session: string }>("grade.save", { session, marks }),
  studentReport: (id: string) => call<StudentDetail>("report.student", { id }),
  classReport: (classId: string) => call<ClassDetail>("report.class", { classId }),
  classes: () => call<{ classes: ClassCard[]; concepts: ConceptRef[] }>("classes"),
  makeSheets: (input: { mode: "student" | "each" | "common"; student?: string; classId?: string; title: string; ratio: Ratio; count: number; now: string[] }) =>
    call<{ sheets: Sheet[] }>("sheet.make", input),
  sheets: (filter: { student?: string; classId?: string }) => call<{ sheets: Sheet[] }>("sheets", filter),
  getSheets: (by: { ids?: string[]; batch?: string }) => call<{ academy: string; sheets: SheetDetail[] }>("sheet.get", by),
  removeSheet: (id: string) => call<{ ok: true }>("sheet.remove", { id }),
};

export type Mark = { student: string; problem: string; correct: boolean | null };
export type GradeSheet = { session: string; students: Student[]; problems: Problem[]; marks: Record<string, Record<string, boolean>> };

export type ClassCard = { id: string; name: string; students: number; graded: number; avg: number | null; weakest: { concept: string; mastery: number } | null };
export type ClassDetail = { students: Student[]; concepts: ConceptRef[]; report: ClassReport; summaries: Record<string, StudentSummary> };
export type RecordRow = Attempt & { number: number; text: string };
export type StudentDetail = { student: Student; concepts: ConceptRef[]; report: StudentReport; records: RecordRow[] };

export type Sheet = { id: string; title: string; student: string | null; classId: string | null; batch: string; ratio: Ratio; now: string[]; items: SheetItem[]; short: number; at: number };
export type SheetDetail = Sheet & { studentName: string; problems: Record<string, Problem & { number: number }> };
