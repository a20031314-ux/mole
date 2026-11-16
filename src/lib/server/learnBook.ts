import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import {
  BOOK_LIMITS,
  cleanProgress,
  clearItem,
  emptyProgress,
  groupLabels,
  itemLabel,
  itemsOf,
  markItem,
  missedOf,
  placeAnswers,
  reasonCounts,
  setNote,
  reviewOf,
  startRound,
  summaryOf,
  targetsOf,
  toggleStar,
  type Book,
  type BookPart,
  type BookSummary,
  type Note,
  type Reason,
  type Progress,
  type Result,
} from "../learn/book.ts";
import { cleanInk } from "../learn/ink.ts";
import { cleanLine, type Student } from "../learn/rules.ts";
import { readImage, SNAP_LIMITS } from "../learn/snap.ts";
import { aiReady, readAnswerPhoto } from "./learnAi.ts";
import { conceptRefs, putOutsideAttempt, readClasses, readStudents, type LearnResult } from "./learnStore.ts";

/**
 * 📘 교재 회독 저장 — 가게마다 따로(learn 접두사). 교재 내용(문제 글·그림)은 저장하지 않는다. 번호·정답표만.
 *
 *   learn:v1:books               Book[](이름·쓰는 반·묶음 번호 범위·개념·정답표)
 *   learn:v1:bp:<교재>:<학생>    Progress(회독마다 번호별 맞음·틀림·넣은 답, ★)
 *
 * 묶음에 개념을 이어 두면 채점이 풀이 기록(learn:v1:a:<학생>)에도 들어가 진단·리포트에 반영된다
 * (문제 아이디 `bk:<교재>:<묶음>:<번호>`, 회차 "<교재> n회독").
 * 정답 사진 읽기는 사진 질문과 같은 가게 하루 한도(learn:v1:snapday:all:<날>)를 같이 쓴다.
 */

const BOOKS = "learn:v1:books";
const progressKey = (book: string, student: string) => `learn:v1:bp:${book}:${student}`;
const DAY = 86_400;
const dayOf = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{8,12}$/.test(v);
const newId = (bytes: number) => randomBytes(bytes).toString("hex");

export async function readBooks(): Promise<Book[]> {
  return (await kvGetJson<Book[]>(BOOKS)) ?? [];
}

async function readProgress(book: string, student: string): Promise<Progress> {
  return cleanProgress(await kvGetJson<Progress>(progressKey(book, student)));
}

/** 관리자: 교재 저장(id 있으면 고치기). 묶음 번호가 겹쳐도 된다(단원마다 1번부터인 교재). */
export async function saveBook(input: unknown, now = Date.now()): Promise<LearnResult<Book>> {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const title = cleanLine(raw.title, BOOK_LIMITS.title);
  if (!title) return fail("NO_TITLE");
  const books = await readBooks();
  const old = isId(raw.id) ? books.find((b) => b.id === raw.id) : undefined;
  if (raw.id !== undefined && raw.id !== null && raw.id !== "" && !old) return fail("NOT_FOUND");
  if (!old && books.length >= BOOK_LIMITS.books) return fail("TOO_MANY");
  const classIds = new Set((await readClasses()).map((c) => c.id));
  const concepts = new Set((await conceptRefs()).map((c) => c.id));
  const partsIn = Array.isArray(raw.parts) ? raw.parts.slice(0, BOOK_LIMITS.parts) : [];
  const parts: BookPart[] = [];
  const used = new Set<string>();
  let total = 0;
  for (const p of partsIn) {
    if (!p || typeof p !== "object") continue;
    const part = p as Record<string, unknown>;
    const name = cleanLine(part.name, BOOK_LIMITS.partName);
    const from = Number(part.from);
    const to = Number(part.to);
    if (!name || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > BOOK_LIMITS.number || to - from + 1 > BOOK_LIMITS.perPart) return fail("BAD_PART");
    total += to - from + 1;
    let id = typeof part.id === "string" && /^[a-f0-9]{8}$/.test(part.id) && !used.has(part.id) ? part.id : newId(4);
    while (used.has(id)) id = newId(4);
    used.add(id);
    parts.push({ id, name, from, to, concept: typeof part.concept === "string" && concepts.has(part.concept) ? part.concept : "" });
  }
  if (total > BOOK_LIMITS.total) return fail("TOO_MANY");
  const keys = new Set(itemsOf({ parts }));
  const answers: Record<string, string> = {};
  if (raw.answers && typeof raw.answers === "object") {
    for (const [k, v] of Object.entries(raw.answers as Record<string, unknown>)) {
      const a = typeof v === "string" ? v.trim().slice(0, BOOK_LIMITS.answer) : "";
      if (keys.has(k) && a) answers[k] = a;
    }
  }
  const book: Book = {
    id: old?.id ?? newId(6),
    title,
    classIds: (Array.isArray(raw.classIds) ? raw.classIds : []).filter((c): c is string => typeof c === "string" && classIds.has(c)),
    parts,
    answers,
    at: old?.at ?? now,
  };
  await kvSetJson(BOOKS, old ? books.map((b) => (b.id === book.id ? book : b)) : [...books, book]);
  return done(book);
}

/** 관리자: 교재 지우기 — 학생 회독 기록도. 진단에 들어간 풀이 기록은 남는다(지난 채점처럼). */
export async function removeBook(id: unknown): Promise<LearnResult<true>> {
  const books = await readBooks();
  const book = books.find((b) => b.id === id);
  if (!book) return fail("NOT_FOUND");
  const students = await readStudents();
  if (students.length) await kvDelete(students.map((s) => progressKey(book.id, s.id)));
  await kvSetJson(
    BOOKS,
    books.filter((b) => b.id !== book.id),
  );
  return done(true);
}

/** 관리자: 빠른 정답 쪽 사진 → 묶음에 맞춘 정답(저장 안 함, 화면에서 확인 뒤 저장). 묶음은 화면에서 고치는 중인 것. */
export async function readAnswerKey(
  partsInput: unknown,
  imageInput: unknown,
  now = Date.now(),
): Promise<LearnResult<ReturnType<typeof placeAnswers>>> {
  if (!aiReady()) return fail("AI_NOT_SET");
  const image = readImage(imageInput);
  if (!image) return fail("BAD_IMAGE");
  const parts = (Array.isArray(partsInput) ? partsInput : [])
    .slice(0, BOOK_LIMITS.parts)
    .map((p) => (p && typeof p === "object" ? (p as Record<string, unknown>) : {}))
    .filter((p) => typeof p.id === "string" && typeof p.name === "string" && Number.isInteger(p.from) && Number.isInteger(p.to))
    .map((p) => ({ id: p.id as string, name: (p.name as string).slice(0, BOOK_LIMITS.partName), from: p.from as number, to: p.to as number }));
  if ((await kvIncrBy(`learn:v1:snapday:all:${dayOf(now)}`, 1, 2 * DAY)) > SNAP_LIMITS.perTenantDay) return fail("SNAP_LIMIT");
  const read = await readAnswerPhoto(image, parts);
  if (!read.ok) return fail(read.error);
  return done(placeAnswers(parts, read.value));
}

export type BookRow = { student: string; name: string; summary: BookSummary; review: string[]; count: number; reasons: { reason: Reason; count: number }[] };
export type BookBoard = { book: Book; rows: BookRow[]; missed: { key: string; label: string; count: number }[]; reasons: { reason: Reason; count: number }[] };

/** 관리자: 반(또는 "all"·"none")의 그 교재 회독 — 학생마다 회독·진행·다시 볼 목록, 많이 틀린 번호. */
export async function bookBoard(bookId: unknown, classId: unknown): Promise<LearnResult<BookBoard>> {
  const book = (await readBooks()).find((b) => b.id === bookId);
  if (!book) return fail("NOT_FOUND");
  const students = (await readStudents()).filter((s) => (classId === "all" ? true : classId === "none" ? s.classId === null : s.classId === classId));
  const raws = await kvGetJsonMany<Progress>(students.map((s) => progressKey(book.id, s.id)));
  const progresses = raws.map((r) => (r ? cleanProgress(r) : null));
  const rows = students.map((s, i) => {
    const p = progresses[i] ?? emptyProgress();
    return { student: s.id, name: s.name, summary: summaryOf(book, p), review: groupLabels(book, reviewOf(book, p)), count: reviewOf(book, p).length, reasons: reasonCounts([p]) };
  });
  const missed = missedOf(
    book,
    progresses.filter((p): p is Progress => p !== null),
  )
    .slice(0, 30)
    .map((m) => ({ ...m, label: itemLabel(book, m.key) }));
  return done({ book, rows, missed, reasons: reasonCounts(progresses.filter((p): p is Progress => p !== null)) });
}

// ── 학생 ─────────────────────────

export type BookCard = { id: string; title: string; summary: BookSummary };

/** 학생: 내 반이 쓰는 교재. */
export async function myBooks(student: Student): Promise<BookCard[]> {
  if (!student.classId) return [];
  const books = (await readBooks()).filter((b) => b.classIds.includes(student.classId!));
  const raws = await kvGetJsonMany<Progress>(books.map((b) => progressKey(b.id, student.id)));
  return books.map((b, i) => ({ id: b.id, title: b.title, summary: summaryOf(b, cleanProgress(raws[i])) }));
}

/** 학생에게 보이는 교재: 정답은 이미 푼 번호만. */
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
  /** 번호 메모(오답노트) — 메모·틀린 이유·손풀이 필기. */
  notes: Record<string, Omit<Note, "at">>;
  reasons: { reason: Reason; count: number }[];
  summary: BookSummary;
};

function viewOf(book: Book, p: Progress): BookView {
  const now = p.rounds[p.rounds.length - 1] ?? {};
  const before: Record<string, Result> = {};
  p.rounds.slice(0, -1).forEach((r) => Object.entries(r).forEach(([k, c]) => (before[k] = c.r)));
  const tried = new Set(p.rounds.flatMap((r) => Object.keys(r)));
  return {
    id: book.id,
    title: book.title,
    parts: book.parts.map(({ id, name, from, to }) => ({ id, name, from, to })),
    keyed: Object.keys(book.answers),
    round: p.rounds.length,
    targets: targetsOf(book, p),
    now: Object.fromEntries(Object.entries(now).map(([k, c]) => [k, c.a ? { r: c.r, a: c.a } : { r: c.r }])),
    before,
    star: p.star,
    review: reviewOf(book, p),
    answers: Object.fromEntries(Object.entries(book.answers).filter(([k]) => tried.has(k))),
    notes: Object.fromEntries(Object.entries(p.notes ?? {}).map(([k, n]) => [k, { text: n.text, reason: n.reason, ink: n.ink }])),
    reasons: reasonCounts([p]),
    summary: summaryOf(book, p),
  };
}

async function mine(student: Student, id: unknown): Promise<Book | null> {
  if (!student.classId) return null;
  return (await readBooks()).find((b) => b.id === id && b.classIds.includes(student.classId!)) ?? null;
}

export async function openBook(student: Student, id: unknown): Promise<LearnResult<BookView>> {
  const book = await mine(student, id);
  if (!book) return fail("NOT_FOUND");
  return done(viewOf(book, await readProgress(book.id, student.id)));
}

const sessionOf = (book: Book, round: number) => `${book.title} ${round}회독`.slice(0, 60);

/**
 * 학생: 번호 하나 — mark(정답표면 given, 아니면 result o·x) · clear(이번 회독에서 지움) · star(on) · note(text·reason·ink, 오답노트) · round(다음 회독).
 * 개념이 이어진 묶음이면 풀이 기록에도(진단).
 */
export async function bookStep(
  student: Student,
  input: { book: unknown; op: unknown; key?: unknown; given?: unknown; result?: unknown; on?: unknown; text?: unknown; reason?: unknown; ink?: unknown },
  now = Date.now(),
): Promise<LearnResult<BookView>> {
  const book = await mine(student, input.book);
  if (!book) return fail("NOT_FOUND");
  let p = await readProgress(book.id, student.id);
  const key = typeof input.key === "string" ? input.key : "";
  const part = book.parts.find((x) => x.id === key.split(":")[0]);
  const session = sessionOf(book, p.rounds.length);
  switch (input.op) {
    case "mark": {
      const r = markItem(book, p, key, { given: input.given, result: input.result }, now);
      if (!r.ok) return fail(r.error);
      p = r.progress;
      if (part?.concept) await putOutsideAttempt(student.id, `bk:${book.id}:${key}`, session, { concept: part.concept, correct: r.cell.r === "o", hint: 0, ms: 0, at: now });
      break;
    }
    case "clear":
      if (!itemsOf(book).includes(key)) return fail("NOT_FOUND");
      p = clearItem(p, key);
      if (part?.concept) await putOutsideAttempt(student.id, `bk:${book.id}:${key}`, session, null);
      break;
    case "star":
      if (!itemsOf(book).includes(key)) return fail("NOT_FOUND");
      p = toggleStar(p, key, input.on === true);
      break;
    case "note": {
      const ink = input.ink === undefined ? undefined : cleanInk(input.ink);
      if (ink === null) return fail("INK_TOO_BIG");
      const r = setNote(book, p, key, { text: input.text, reason: input.reason, ink }, now);
      if (!r.ok) return fail(r.error);
      p = r.progress;
      break;
    }
    case "round": {
      const next = startRound(book, p);
      if (!next) return fail("TOO_MANY");
      p = next;
      break;
    }
    default:
      return fail("BAD_STEP");
  }
  await kvSetJson(progressKey(book.id, student.id), p);
  return done(viewOf(book, p));
}

/** 학생을 지우면 그 학생 교재 기록도. */
export async function removeBookProgressOf(studentId: string): Promise<void> {
  const books = await readBooks();
  if (books.length) await kvDelete(books.map((b) => progressKey(b.id, studentId)));
}
