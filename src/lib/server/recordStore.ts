import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson } from "@community/core/server/kv.ts";
import { cleanSession } from "../learn/diagnose.ts";
import type { LearnClass, Student } from "../learn/rules.ts";
import {
  RECORD_LIMITS,
  checkEvent,
  classAverages,
  cleanText,
  goalValue,
  parseRows,
  parseValue,
  recordSentence,
  roundTo,
  scoreCard,
  sessionsOf,
  summarizeEvents,
  topChange,
  type EventSummary,
  type Mark,
  type RecordEvent,
  type ScoreCard,
  type Standard,
  type StudentRecordCard,
} from "../record/rules.ts";
import { readClasses, readStudents } from "./learnStore.ts";

/**
 * 기록(측정) 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "record"). 반·학생 명단은 학습 모듈 것(learn:v1:classes·students)을 같이 쓴다.
 *
 *   record:v1:events          RecordEvent[] (종목, 순서 그대로)
 *   record:v1:standards       Standard[] (기준표: 종목별 "값 → 점수" 줄)
 *   record:v1:m:<학생>        Mark[] (종목·회차·값, 시각 순, 최근 3,000개)
 *   record:v1:targets         { 학생: 기준표 } 목표
 *   record:v1:notes           { 학생: { text, at } } 코치 한 줄(학부모 리포트에 보임)
 *   record:v1:share:<열쇠> / record:v1:shareOf:<학생>   학부모 리포트 링크(180일, 새로 만들면 옛 링크 끊김)
 */

const EVENTS = "record:v1:events";
const STANDARDS = "record:v1:standards";
const TARGETS = "record:v1:targets";
const NOTES = "record:v1:notes";
const marksKey = (student: string) => `record:v1:m:${student}`;
const shareKey = (key: string) => `record:v1:share:${key}`;
const shareOf = (student: string) => `record:v1:shareOf:${student}`;
const SHARE_TTL = 180 * 86_400;

const newId = () => randomBytes(6).toString("hex");
const newKey = () => randomBytes(24).toString("base64url");
const isKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);

export type RecordResult<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });

// ── 종목 ─────────────────────────

export async function readEvents(): Promise<RecordEvent[]> {
  return (await kvGetJson<RecordEvent[]>(EVENTS)) ?? [];
}

/** id가 있으면 고치기, 없으면 더하기. */
export async function saveEvent(input: Record<string, unknown>): Promise<RecordResult<RecordEvent>> {
  const checked = checkEvent(input);
  if (!checked.ok) return checked;
  const events = await readEvents();
  if (typeof input.id === "string") {
    const index = events.findIndex((e) => e.id === input.id);
    if (index < 0) return fail("NOT_FOUND");
    if (events.some((e, i) => i !== index && e.name === checked.value.name)) return fail("SAME_NAME");
    events[index] = { id: events[index].id, ...checked.value };
    await kvSetJson(EVENTS, events);
    return done(events[index]);
  }
  if (events.length >= RECORD_LIMITS.events) return fail("TOO_MANY");
  if (events.some((e) => e.name === checked.value.name)) return fail("SAME_NAME");
  const event = { id: newId(), ...checked.value };
  await kvSetJson(EVENTS, [...events, event]);
  return done(event);
}

export async function moveEvent(id: unknown, by: unknown): Promise<RecordResult<RecordEvent[]>> {
  const events = await readEvents();
  const index = events.findIndex((e) => e.id === id);
  const to = index + (by === -1 ? -1 : 1);
  if (index < 0) return fail("NOT_FOUND");
  if (to < 0 || to >= events.length) return done(events);
  [events[index], events[to]] = [events[to], events[index]];
  await kvSetJson(EVENTS, events);
  return done(events);
}

/** 종목을 지워도 기록은 남는다(화면에서 빠질 뿐) — 실수로 지웠다 같은 이름으로 다시 만들어도 옛 기록은 새 id라 안 붙는다. */
export async function removeEvent(id: unknown): Promise<RecordResult<true>> {
  const events = await readEvents();
  if (!events.some((e) => e.id === id)) return fail("NOT_FOUND");
  await kvSetJson(
    EVENTS,
    events.filter((e) => e.id !== id),
  );
  const standards = await readStandards();
  await kvSetJson(
    STANDARDS,
    standards.map((s) => ({ ...s, rows: Object.fromEntries(Object.entries(s.rows).filter(([event]) => event !== id)) })),
  );
  return done(true);
}

// ── 기준표 ─────────────────────────

export async function readStandards(): Promise<Standard[]> {
  return (await kvGetJson<Standard[]>(STANDARDS)) ?? [];
}

/** { id?, name, rows: { 종목: "값 점수\n…" } } — 줄 글을 읽어 좋은 쪽부터 정렬해 둔다. 빈 종목은 뺀다. */
export async function saveStandard(input: Record<string, unknown>): Promise<RecordResult<Standard>> {
  const name = cleanText(input.name, RECORD_LIMITS.name);
  if (!name) return fail("NO_NAME");
  const events = await readEvents();
  const rawRows = input.rows && typeof input.rows === "object" ? (input.rows as Record<string, unknown>) : {};
  const rows: Standard["rows"] = {};
  for (const event of events) {
    const parsed = parseRows(rawRows[event.id], event);
    if (parsed.length) rows[event.id] = parsed;
  }
  const standards = await readStandards();
  if (typeof input.id === "string") {
    const index = standards.findIndex((s) => s.id === input.id);
    if (index < 0) return fail("NOT_FOUND");
    standards[index] = { id: standards[index].id, name, rows };
    await kvSetJson(STANDARDS, standards);
    return done(standards[index]);
  }
  if (standards.length >= RECORD_LIMITS.standards) return fail("TOO_MANY");
  if (standards.some((s) => s.name === name)) return fail("SAME_NAME");
  const standard = { id: newId(), name, rows };
  await kvSetJson(STANDARDS, [...standards, standard]);
  return done(standard);
}

export async function removeStandard(id: unknown): Promise<RecordResult<true>> {
  const standards = await readStandards();
  if (!standards.some((s) => s.id === id)) return fail("NOT_FOUND");
  await kvSetJson(
    STANDARDS,
    standards.filter((s) => s.id !== id),
  );
  const targets = await readTargets();
  await kvSetJson(TARGETS, Object.fromEntries(Object.entries(targets).filter(([, standard]) => standard !== id)));
  return done(true);
}

// ── 목표·코치 한 줄 ─────────────────────────

export async function readTargets(): Promise<Record<string, string>> {
  return (await kvGetJson<Record<string, string>>(TARGETS)) ?? {};
}

export async function setTarget(student: unknown, standard: unknown): Promise<RecordResult<true>> {
  if (!(await readStudents()).some((s) => s.id === student)) return fail("NOT_FOUND");
  const targets = await readTargets();
  if (standard === null || standard === "") delete targets[student as string];
  else if ((await readStandards()).some((s) => s.id === standard)) targets[student as string] = standard as string;
  else return fail("NOT_FOUND");
  await kvSetJson(TARGETS, targets);
  return done(true);
}

type Note = { text: string; at: number };
async function readNotes(): Promise<Record<string, Note>> {
  return (await kvGetJson<Record<string, Note>>(NOTES)) ?? {};
}

export async function setNote(student: unknown, text: unknown, now = Date.now()): Promise<RecordResult<Note | null>> {
  if (!(await readStudents()).some((s) => s.id === student)) return fail("NOT_FOUND");
  const notes = await readNotes();
  const clean = cleanText(text, RECORD_LIMITS.note);
  if (clean) notes[student as string] = { text: clean, at: now };
  else delete notes[student as string];
  await kvSetJson(NOTES, notes);
  return done(notes[student as string] ?? null);
}

// ── 기록 ─────────────────────────

export async function readMarks(student: string): Promise<Mark[]> {
  return (await kvGetJson<Mark[]>(marksKey(student))) ?? [];
}

async function marksOf(students: Student[]): Promise<Map<string, Mark[]>> {
  const rows = await kvGetJsonMany<Mark[]>(students.map((s) => marksKey(s.id)));
  return new Map(students.map((s, i) => [s.id, rows[i] ?? []]));
}

const inClass = (students: Student[], classId: unknown) =>
  classId === "all" ? students : classId === "none" || classId === null ? students.filter((s) => s.classId === null) : students.filter((s) => s.classId === classId);

export type EntrySheet = { session: string; sessions: string[]; students: { id: string; name: string }[]; events: RecordEvent[]; values: Record<string, Record<string, number>> };

/** 입력표: 반 학생 × 종목, 그 회차에 이미 넣은 값. sessions = 이 반에서 쓴 회차(최근 것 뒤). */
export async function entrySheet(classId: unknown, sessionInput: unknown, now = Date.now()): Promise<EntrySheet> {
  const session = cleanSession(sessionInput, now);
  const [students, events] = await Promise.all([readStudents(), readEvents()]);
  const shown = inClass(students, classId);
  const marks = await marksOf(shown);
  const values: EntrySheet["values"] = {};
  for (const student of shown) {
    for (const mark of marks.get(student.id) ?? []) {
      if (mark.session !== session) continue;
      (values[student.id] ??= {})[mark.event] = mark.value;
    }
  }
  return { session, sessions: sessionsOf([...marks.values()].flat()), students: shown.map(({ id, name }) => ({ id, name })), events, values };
}

/**
 * 입력 저장: [{ student, event, value }] — value가 null/빈칸이면 그 칸을 지운다. 같은 학생·종목·회차는 바꿔 씀.
 * 숫자가 아닌 칸은 BAD_VALUE로 하나도 저장하지 않는다(어느 칸인지 bad에).
 */
export async function saveEntries(sessionInput: unknown, rowsInput: unknown, now = Date.now()): Promise<RecordResult<{ saved: number; session: string; bad?: { student: string; event: string }[] }>> {
  const session = cleanSession(sessionInput, now);
  if (!Array.isArray(rowsInput) || rowsInput.length === 0) return fail("NO_ROWS");
  const [students, events] = await Promise.all([readStudents(), readEvents()]);
  const ids = new Set(students.map((s) => s.id));
  const eventById = new Map(events.map((e) => [e.id, e]));
  const byStudent = new Map<string, { event: string; value: number | null }[]>();
  const bad: { student: string; event: string }[] = [];
  for (const raw of rowsInput.slice(0, 2000)) {
    if (!raw || typeof raw !== "object") continue;
    const { student, event, value } = raw as Record<string, unknown>;
    if (typeof student !== "string" || !ids.has(student) || typeof event !== "string" || !eventById.has(event)) continue;
    const parsed = parseValue(value);
    if (parsed !== null && Number.isNaN(parsed)) {
      bad.push({ student, event });
      continue;
    }
    (byStudent.get(student) ?? byStudent.set(student, []).get(student)!).push({ event, value: parsed === null ? null : roundTo(parsed, eventById.get(event)!.digits) });
  }
  if (bad.length) return { ok: false, error: "BAD_VALUE" };
  let saved = 0;
  for (const [student, changes] of byStudent) {
    const marks = await readMarks(student);
    let next = marks;
    for (const [index, change] of changes.entries()) {
      next = next.filter((m) => !(m.event === change.event && m.session === session));
      if (change.value !== null) {
        // 그 회차가 이미 있으면 그 시각을 이어 써서 회차 순서가 바뀌지 않게.
        const sessionAt = marks.find((m) => m.session === session)?.at ?? now + index;
        next.push({ event: change.event, session, value: change.value, at: sessionAt });
      }
      saved++;
    }
    next.sort((a, b) => a.at - b.at);
    await kvSetJson(marksKey(student), next.slice(-RECORD_LIMITS.marks));
  }
  return done({ saved, session });
}

// ── 보기 ─────────────────────────

function cardFor(student: Student, events: RecordEvent[], marks: Mark[], standards: Standard[], targets: Record<string, string>): { card: StudentRecordCard; summaries: EventSummary[] } {
  const sessions = sessionsOf(marks);
  const summaries = summarizeEvents(events, marks, sessions);
  const standard = standards.find((s) => s.id === targets[student.id]);
  const score = standard ? scoreCard(standard, events, summaries) : null;
  return {
    summaries,
    card: {
      id: student.id,
      name: student.name,
      latestSession: sessions.at(-1) ?? null,
      sessions: sessions.length,
      top: topChange(events, summaries),
      score: score ? { standard: score.standard, total: score.total, max: score.max } : null,
    },
  };
}

export type RecordClassCard = { id: string; name: string; students: number; measured: number; lastSession: string | null; averages: Record<string, number | null> };

/** 반 카드: 학생 수·잰 학생·마지막 회차·종목별 반 평균. 반 없는 학생은 id "none". */
export async function recordClasses(): Promise<{ classes: RecordClassCard[]; events: RecordEvent[] }> {
  const [classes, students, events] = await Promise.all([readClasses(), readStudents(), readEvents()]);
  const marks = await marksOf(students);
  const groups: LearnClass[] = [...classes, ...(students.some((s) => s.classId === null) ? [{ id: "none", name: "반 없음" }] : [])];
  return {
    events,
    classes: groups.map((group) => {
      const members = inClass(students, group.id);
      const lists = members.map((s) => marks.get(s.id) ?? []);
      const sessions = sessionsOf(lists.flat());
      return {
        id: group.id,
        name: group.name,
        students: members.length,
        measured: lists.filter((m) => m.length > 0).length,
        lastSession: sessions.at(-1) ?? null,
        averages: classAverages(
          events,
          lists.map((m) => summarizeEvents(events, m)),
        ),
      };
    }),
  };
}

export type RecordClassDetail = {
  events: RecordEvent[];
  standards: Standard[];
  cards: StudentRecordCard[];
  /** 학생 → 종목 → 최근 값(표). */
  latest: Record<string, Record<string, number | null>>;
  averages: Record<string, number | null>;
};

export async function recordClass(classId: unknown): Promise<RecordClassDetail> {
  const [students, events, standards, targets] = await Promise.all([readStudents(), readEvents(), readStandards(), readTargets()]);
  const members = inClass(students, classId);
  const marks = await marksOf(members);
  const built = members.map((s) => cardFor(s, events, marks.get(s.id) ?? [], standards, targets));
  return {
    events,
    standards,
    cards: built.map((b) => b.card),
    latest: Object.fromEntries(built.map((b) => [b.card.id, Object.fromEntries(b.summaries.map((s) => [s.event, s.latest]))])),
    averages: classAverages(
      events,
      built.map((b) => b.summaries),
    ),
  };
}

export type RecordStudentDetail = {
  student: Student;
  className: string;
  events: RecordEvent[];
  standards: Standard[];
  sessions: string[];
  summaries: EventSummary[];
  /** 반 평균(종목별 최근 값). */
  classAverages: Record<string, number | null>;
  target: string | null;
  score: ScoreCard | null;
  /** 종목 → 목표 기준표 만점 줄 값(그래프 점선). */
  goals: Record<string, number | null>;
  note: Note | null;
  sentence: string;
};

export async function recordStudent(id: unknown): Promise<RecordResult<RecordStudentDetail>> {
  const [students, classes, events, standards, targets, notes] = await Promise.all([readStudents(), readClasses(), readEvents(), readStandards(), readTargets(), readNotes()]);
  const student = students.find((s) => s.id === id);
  if (!student) return fail("NOT_FOUND");
  const classmates = inClass(students, student.classId ?? "none");
  const marks = await marksOf(classmates);
  const mine = marks.get(student.id) ?? [];
  const sessions = sessionsOf(mine);
  const summaries = summarizeEvents(events, mine, sessions);
  const standard = standards.find((s) => s.id === targets[student.id]) ?? null;
  const score = standard ? scoreCard(standard, events, summaries) : null;
  return done({
    student,
    className: classes.find((c) => c.id === student.classId)?.name ?? "",
    events,
    standards,
    sessions,
    summaries,
    classAverages: classAverages(
      events,
      classmates.map((s) => summarizeEvents(events, marks.get(s.id) ?? [])),
    ),
    target: standard?.id ?? null,
    score,
    goals: Object.fromEntries(events.map((event) => [event.id, standard ? goalValue(standard, event) : null])),
    note: notes[student.id] ?? null,
    sentence: recordSentence(student.name, events, summaries, score, standard?.name),
  });
}

// ── 학부모 링크 ─────────────────────────

export async function recordShareFor(student: unknown): Promise<{ key: string; at: number } | null> {
  return typeof student === "string" ? kvGetJson<{ key: string; at: number }>(shareOf(student)) : null;
}

export async function makeRecordShare(studentId: unknown, now = Date.now()): Promise<RecordResult<{ key: string; at: number }>> {
  if (!(await readStudents()).some((s) => s.id === studentId)) return fail("NOT_FOUND");
  await removeRecordShare(studentId);
  const key = newKey();
  await kvSetJson(shareKey(key), studentId, SHARE_TTL);
  await kvSetJson(shareOf(studentId as string), { key, at: now }, SHARE_TTL);
  return done({ key, at: now });
}

export async function removeRecordShare(studentId: unknown): Promise<void> {
  const old = await recordShareFor(studentId);
  if (old) await kvDelete([shareKey(old.key), shareOf(studentId as string)]);
}

/** 학부모 화면: 학생 상세와 같되 반 친구 이름·기준표 원본은 빼고 목표 이름만. */
export type RecordParentView = Omit<RecordStudentDetail, "student" | "standards" | "target"> & { name: string; standardName: string | null };

export async function recordParentReport(key: unknown): Promise<RecordParentView | null> {
  if (!isKey(key)) return null;
  const id = await kvGetJson<string>(shareKey(key));
  if (!id) return null;
  const detail = await recordStudent(id);
  if (!detail.ok) return null;
  const { student, standards, target, ...rest } = detail.value;
  return { ...rest, name: student.name, standardName: standards.find((s) => s.id === target)?.name ?? null };
}

/** 학생을 지울 때(명단에서) 기록·목표·메모·링크도 같이. */
export async function removeStudentRecords(studentId: string): Promise<void> {
  await removeRecordShare(studentId);
  await kvDelete([marksKey(studentId)]);
  const [targets, notes] = await Promise.all([readTargets(), readNotes()]);
  if (studentId in targets) {
    delete targets[studentId];
    await kvSetJson(TARGETS, targets);
  }
  if (studentId in notes) {
    delete notes[studentId];
    await kvSetJson(NOTES, notes);
  }
}
