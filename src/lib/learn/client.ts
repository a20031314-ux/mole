import { postAction } from "@community/core/api.ts";
import type { Problem, ProblemInput, LearnClass, LearnOutline, Student, Unit } from "./rules";
import type { Attempt, ClassReport, ConceptRef, StudentReport, StudentSummary } from "./diagnose";
import type { Ratio, SheetItem } from "./compose";
import type { RevealSettings } from "./solve";
import type { AskGroup, AskStatus } from "./ask";
import type { SnapRead, SnapStatus, SnapView } from "./snap";
import type { Book, BookPart, BookSummary, Note, Reason, Result } from "./book";
import type { WordBook, WordBookSummary, WordEntry, WordType } from "./words";
import { clientTenant, withTenantQuery } from "@community/core/tenantClient.ts";
import type { StudentAttendance } from "../record/client";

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
  sheetHints: (id: string, open: boolean) => call<{ sheet: Sheet }>("sheet.hints", { id, open }),
  reveal: () => call<{ settings: RevealSettings }>("reveal"),
  saveReveal: (settings: RevealSettings) => call<{ settings: RevealSettings }>("reveal.save", { settings }),
  share: (student: string) => call<{ share: Share | null }>("share.get", { student }),
  makeShare: (student: string) => call<{ share: Share }>("share.make", { student }),
  removeShare: (student: string) => call<{ share: null }>("share.remove", { student }),
  asks: (classId: string) => call<AskBoard>("asks", { classId }),
  settleAsks: (ids: string[], status: AskStatus, reply: string) => call<{ changed: number }>("asks.settle", { ids, status, reply }),
  snaps: (classId: string) => call<SnapBoard>("snaps", { classId }),
  settleSnap: (id: string, status: SnapStatus, reply: string, ink?: string) => call<{ ok: true }>("snaps.settle", { id, status, reply, ink }),
  ai: () => call<{ enabled: boolean }>("ai"),
  readSketch: (image: string) => call<{ graph: string; dropped: number }>("graph.read", { image }),
  readPhoto: (image: string) => call<{ read: SnapRead & { conceptId: string } }>("photo.read", { image }),
  books: () => call<{ books: Book[] }>("books"),
  saveBook: (book: Omit<Book, "id" | "at" | "parts"> & { id?: string; parts: (Omit<BookPart, "id"> & { id?: string })[] }) => call<{ book: Book }>("book.save", { book }),
  removeBook: (id: string) => call<{ ok: true }>("book.remove", { id }),
  bookBoard: (id: string, classId: string) => call<BookBoard>("book.board", { id, classId }),
  readAnswers: (parts: Pick<BookPart, "id" | "name" | "from" | "to">[], image: string) => call<{ read: AnswerRead }>("book.answers", { parts, image }),
  wordBooks: () => call<{ books: WordBookSummary[] }>("words"),
  wordBook: (id: string) => call<{ book: WordBook }>("word.get", { id }),
  previewWords: (text: string) => call<WordPreview>("word.preview", { text }),
  saveWordBook: (book: WordBookInput) => call<{ book: WordBook }>("word.save", { book }),
  removeWordBook: (id: string) => call<{ ok: true }>("word.remove", { id }),
  wordTest: (input: WordTestRequest) => call<{ sheets: Sheet[]; skipped: number }>("word.test", input),
};

export type WordPreview = { units: { name: string; words: WordEntry[] }[]; errors: { line: number; text: string }[] };
export type WordBookInput = { id?: string; title: string; classIds: string[]; units: { id?: string; name: string; words: { w: string; m: string }[] }[] };
export type WordTestRequest = { book: string; units: string[]; types: WordType[]; count: number; classId: string; mode: "common" | "each" | "wrong"; title?: string };
export type BookBoard = { book: Book; rows: { student: string; name: string; summary: BookSummary; review: string[]; count: number; reasons: { reason: Reason; count: number }[] }[]; missed: { key: string; label: string; count: number }[]; reasons: { reason: Reason; count: number }[] };
export type AnswerRead = { answers: Record<string, string>; newParts: { name: string; from: number; to: number; answers: Record<number, string> }[]; count: number };
export type BookCard = { id: string; title: string; summary: BookSummary };
export type BookView = {
  id: string;
  title: string;
  parts: { id: string; name: string; from: number; to: number }[];
  keyed: string[];
  round: number;
  targets: string[];
  now: Record<string, { r: Result; a?: string }>;
  before: Record<string, Result>;
  star: string[];
  review: string[];
  answers: Record<string, string>;
  notes: Record<string, Omit<Note, "at">>;
  reasons: { reason: Reason; count: number }[];
  summary: BookSummary;
};
export type { Book, BookPart, BookSummary };
export type BookStepInput = { op: "mark" | "clear" | "star" | "round" | "note"; item?: string; given?: string; result?: Result; on?: boolean; text?: string; reason?: Reason | ""; ink?: string };

export type SnapBoardItem = SnapView & { student: string; studentName: string; steps: string[]; answer: string; level: 1 | 2 | 3; conceptId: string };
export type SnapBoard = { items: SnapBoardItem[]; counts: { concept: string; count: number }[]; open: number };
export type { SnapView, SnapStatus };

export type Share = { key: string; at: number };
export type AskBoard = { groups: (AskGroup & { number: number; text: string; steps: string[]; names: Record<string, string> })[]; open: number };
export type MyAsk = { id: string; step: number | null; text: string; status: AskStatus; reply: string; at: number };

/** 학생 화면 주소(가게 붙여서) — 관리자가 학생에게 나눠 준다. */
export const studentPageUrl = () => `${window.location.origin}${withTenantQuery("/learn")}`;
/** 학부모 리포트 주소. */
export const parentPageUrl = (key: string) => `${window.location.origin}${withTenantQuery(`/learn/report?k=${encodeURIComponent(key)}`)}`;

// ── 학생(입장 코드) ─────────────────────────

const STORE = () => `learn-key:${clientTenant() ?? "main"}`;
/** 학생 열쇠: 이 기기 브라우저에만(막힌 환경이면 그 화면 동안만). */
export const studentKey = {
  read(): string | null {
    try {
      return window.localStorage.getItem(STORE());
    } catch {
      return null;
    }
  },
  write(key: string | null) {
    try {
      if (key) window.localStorage.setItem(STORE(), key);
      else window.localStorage.removeItem(STORE());
    } catch {
      /* 저장 못 하는 브라우저: 새로 열면 코드를 다시 넣는다 */
    }
  },
};

const play = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/learn/student", { action, ...body });

export type HomeSheet = { id: string; title: string; at: number; total: number; done: number; correct: number; mine: boolean };
export type StudentHome = { academy: string; name: string; className: string; sheets: HomeSheet[]; practiceLeft: number; attendOpen?: boolean; notices?: { id: string; text: string; at: number }[] };
export type ItemView = {
  problem: string;
  number: number;
  level: number;
  text: string;
  graph?: string;
  choices: string[];
  hintsTotal: number;
  hints: string[];
  canHint: boolean;
  tries: number;
  triesLeft: number;
  given: string[];
  done: boolean;
  correct: boolean;
  answer?: string;
  steps?: string[];
  asks: MyAsk[];
};
export type PlaySheet = { id: string; title: string; mask: boolean; items: ItemView[] };

export const studentApi = {
  academy: () => play<{ academy: string }>("academy"),
  login: (code: string) => play<{ key: string; name: string }>("login", { code }),
  logout: (key: string) => play<{ ok: true }>("logout", { key }),
  home: (key: string) => play<StudentHome>("home", { key }),
  sheet: (key: string, id: string) => play<PlaySheet>("sheet", { key, id }),
  hint: (key: string, sheet: string, problem: string) => play<{ item: ItemView }>("hint", { key, sheet, problem }),
  answer: (key: string, sheet: string, problem: string, given: string, ms: number) => play<{ item: ItemView }>("answer", { key, sheet, problem, given, ms }),
  practice: (key: string) => play<{ id: string }>("practice", { key }),
  ask: (key: string, sheet: string, problem: string, step: number | null, text: string) => play<{ ask: MyAsk }>("ask", { key, sheet, problem, step, text }),
  snaps: (key: string) => play<{ snaps: SnapView[]; left: number; enabled: boolean }>("snaps", { key }),
  addSnap: (key: string, image: string) => play<{ snap: SnapView }>("snap.add", { key, image }),
  snap: (key: string, id: string) => play<{ snap: SnapView }>("snap", { key, id }),
  snapHint: (key: string, id: string) => play<{ snap: SnapView }>("snap.hint", { key, id }),
  snapAsk: (key: string, id: string, text: string, ink?: string) => play<{ snap: SnapView }>("snap.ask", { key, id, text, ink }),
  books: (key: string) => play<{ books: BookCard[] }>("books", { key }),
  book: (key: string, id: string) => play<{ book: BookView }>("book", { key, id }),
  bookStep: (key: string, book: string, step: BookStepInput) =>
    play<{ book: BookView }>("book.step", { key, book, ...step }),
  attendState: (key: string) => play<{ open: boolean }>("attend.state", { key }),
  attend: (key: string, code: string) => play<{ status: "in" | "late"; already: boolean }>("attend", { key, code }),
};

export type ParentView = {
  attendance: StudentAttendance;
  academy: string;
  name: string;
  className: string;
  concepts: ConceptRef[];
  report: StudentReport;
  scores: { session: string; right: number; total: number }[];
};
export const shareApi = { report: (key: string) => postAction<ParentView>("/api/learn/share", { action: "report", key }) };

export type Mark = { student: string; problem: string; correct: boolean | null };
export type GradeSheet = { session: string; students: Student[]; problems: Problem[]; marks: Record<string, Record<string, boolean>> };

export type ClassCard = { id: string; name: string; students: number; graded: number; avg: number | null; weakest: { concept: string; mastery: number } | null; asks: number };
export type ClassDetail = { students: Student[]; concepts: ConceptRef[]; report: ClassReport; summaries: Record<string, StudentSummary> };
export type RecordRow = Attempt & { number: number; text: string };
export type StudentDetail = { student: Student; concepts: ConceptRef[]; report: StudentReport; records: RecordRow[] };

export type Sheet = { id: string; title: string; student: string | null; classId: string | null; batch: string; ratio: Ratio; now: string[]; items: SheetItem[]; short: number; at: number; hintsOpen?: boolean };
export type SheetDetail = Sheet & { studentName: string; problems: Record<string, Problem & { number: number }> };
