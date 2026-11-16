import { createHmac, randomBytes, randomInt } from "node:crypto";
import { kvGetJson, kvGetNumber, kvIncrBy, kvListPush, kvListRange, kvSetJson } from "@community/core/server/kv.ts";
import { seoulDay, type AttendStatus } from "../record/attend.ts";
import { readClasses, readStudents } from "./learnStore.ts";
import { attendSheet, saveAttendance, type AttendChange } from "./recordStore.ts";

/**
 * 수업 출결 번호 — 강사가 반마다 "출결 시작"을 누르면 4자리 번호가 생기고, 그 반 학생이 학생 화면(/learn)에서 번호를 넣으면 출석.
 * 출석부(recordStore 출석)와 같은 곳에 쌓인다 → 출석률·달력·학부모 리포트·보호자 알림 그대로.
 *
 *   record:v1:acode:<반>                    CodeSession(열린 시간 + 하루 뒤까지 남김)
 *   record:v1:acodeLog:<반>:<시작 시각>     번호로 들어온 학생 줄(JSON, 동시에 들어와도 안 잃게 목록에 붙임)
 *   record:v1:acodeTry:<반>:<시작 시각>:<학생>  틀린 횟수(한 수업에 5번까지 — 4자리 맞히기 막기)
 *
 * rotate=true면 번호가 30초마다 바뀐다(시드로 계산, 바로 앞 번호까지 받음) — 단톡방으로 넘겨 대리 출석하기 어렵게.
 * 대리 출석을 완전히 막지는 못한다(학교 전자출결도 같음).
 */

const ROTATE_MS = 30_000;
export const CODE_TRIES = 5;
const sessionKey = (classId: string) => `record:v1:acode:${classId}`;
const logKey = (classId: string, startedAt: number) => `record:v1:acodeLog:${classId}:${startedAt}`;
const tryKey = (classId: string, startedAt: number, student: string) => `record:v1:acodeTry:${classId}:${startedAt}:${student}`;

export type CodeSession = { classId: string; seed: string; code: string; rotate: boolean; startedAt: number; endsAt: number; lateAt: number; day: string };
type LogRow = { student: string; status: AttendStatus; at: number };
type Result<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

/** 30초 창 번호(시드 + 창 번호의 HMAC → 0000~9999). */
export function rotatingCode(seed: string, at: number): string {
  const slot = Math.floor(at / ROTATE_MS);
  const n = createHmac("sha256", seed).update(String(slot)).digest().readUInt32BE(0) % 10000;
  return String(n).padStart(4, "0");
}

export function currentCode(session: CodeSession, now: number): string {
  return session.rotate ? rotatingCode(session.seed, now) : session.code;
}

function codeMatches(session: CodeSession, given: string, now: number): boolean {
  if (!session.rotate) return given === session.code;
  return given === rotatingCode(session.seed, now) || given === rotatingCode(session.seed, now - ROTATE_MS);
}

const isOpen = (session: CodeSession | null, now: number): session is CodeSession => Boolean(session && now >= session.startedAt && now < session.endsAt);

export async function readCodeSession(classId: string): Promise<CodeSession | null> {
  return kvGetJson<CodeSession>(sessionKey(classId));
}

const clampInt = (value: unknown, min: number, max: number, fallback: number) => (typeof value === "number" && Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback);

/** 출결 시작: minutes(1~60, 기본 10) 동안 열림, lateAfter분 뒤부터 지각(0이면 지각 없음), rotate면 30초마다 바뀜. 이미 열려 있으면 새로. */
export async function startCode(classId: unknown, input: { minutes?: unknown; lateAfter?: unknown; rotate?: unknown }, now = Date.now()): Promise<Result<CodeSession>> {
  if (typeof classId !== "string" || !(await readClasses()).some((c) => c.id === classId)) return fail("NOT_FOUND");
  const minutes = clampInt(input.minutes, 1, 60, 10);
  const lateAfter = clampInt(input.lateAfter, 0, minutes, 0);
  const session: CodeSession = {
    classId,
    seed: randomBytes(16).toString("hex"),
    code: String(randomInt(0, 10000)).padStart(4, "0"),
    rotate: input.rotate === true,
    startedAt: now,
    endsAt: now + minutes * 60_000,
    lateAt: lateAfter ? now + lateAfter * 60_000 : Infinity,
    day: seoulDay(now),
  };
  // Infinity는 JSON에 못 담으니 끝 시각 뒤로.
  if (!Number.isFinite(session.lateAt)) session.lateAt = session.endsAt + 1;
  await kvSetJson(sessionKey(classId), session, minutes * 60 + 86_400);
  return { ok: true, value: session };
}

/** 마감: 지금 닫는다(결과 보기는 하루 남음). */
export async function stopCode(classId: unknown, now = Date.now()): Promise<Result<true>> {
  if (typeof classId !== "string") return fail("NOT_FOUND");
  const session = await readCodeSession(classId);
  if (!session) return fail("NOT_FOUND");
  if (session.endsAt > now) await kvSetJson(sessionKey(classId), { ...session, endsAt: now }, 86_400);
  return { ok: true, value: true };
}

export type CodeView = {
  open: boolean;
  code: string | null;
  rotate: boolean;
  /** 번호가 바뀌는 시각(rotate일 때). */
  nextAt: number | null;
  startedAt: number;
  endsAt: number;
  lateAt: number | null;
  day: string;
  /** 번호로 들어온 학생(들어온 순서). */
  checkins: { id: string; name: string; status: AttendStatus; at: number }[];
  /** 반 학생 수·그날 출석부에 아직 아무 표시가 없는 학생. */
  total: number;
  missing: { id: string; name: string }[];
};

export async function codeView(classId: unknown, now = Date.now()): Promise<CodeView | null> {
  if (typeof classId !== "string") return null;
  const session = await readCodeSession(classId);
  if (!session) return null;
  const open = isOpen(session, now);
  const [lines, students, sheet] = await Promise.all([kvListRange(logKey(classId, session.startedAt)), readStudents(), attendSheet(classId, session.day, now)]);
  const names = new Map(students.map((s) => [s.id, s.name]));
  const seen = new Set<string>();
  const checkins: CodeView["checkins"] = [];
  for (const line of lines) {
    try {
      const row = JSON.parse(line) as LogRow;
      if (seen.has(row.student) || !names.has(row.student)) continue;
      seen.add(row.student);
      checkins.push({ id: row.student, name: names.get(row.student)!, status: row.status, at: row.at });
    } catch {}
  }
  checkins.sort((a, b) => a.at - b.at);
  return {
    open,
    code: open ? currentCode(session, now) : null,
    rotate: session.rotate,
    nextAt: open && session.rotate ? (Math.floor(now / ROTATE_MS) + 1) * ROTATE_MS : null,
    startedAt: session.startedAt,
    endsAt: session.endsAt,
    lateAt: session.lateAt > session.endsAt ? null : session.lateAt,
    day: session.day,
    checkins,
    total: sheet.students.length,
    missing: sheet.students.filter((s) => !sheet.marks[s.id]),
  };
}

/** 학생 화면: 내 반에 지금 열린 출결이 있는지(번호 칸을 보일지). */
export async function codeOpenFor(classId: string | null, now = Date.now()): Promise<boolean> {
  return classId ? isOpen(await readCodeSession(classId), now) : false;
}

/**
 * 학생이 번호를 넣음. 이미 그날 출석·지각이면 그대로(already). 지각 시각이 지났으면 지각.
 * 틀리면 WRONG_ATTEND_CODE(한 수업에 5번까지, 넘으면 TOO_MANY_TRIES), 닫혔으면 ATTEND_CLOSED.
 */
export async function checkInWithCode(
  student: { id: string; classId: string | null },
  given: unknown,
  now = Date.now(),
): Promise<Result<{ status: AttendStatus; already: boolean; changed: AttendChange[]; day: string }>> {
  const session = student.classId ? await readCodeSession(student.classId) : null;
  if (!isOpen(session, now)) return fail("ATTEND_CLOSED");
  const code = typeof given === "string" ? given.replace(/\D/g, "") : "";
  const tries = tryKey(session.classId, session.startedAt, student.id);
  if ((await kvGetNumber(tries)) >= CODE_TRIES) return fail("TOO_MANY_TRIES");
  if (!codeMatches(session, code, now)) {
    const count = await kvIncrBy(tries, 1, 86_400);
    return fail(count >= CODE_TRIES ? "TOO_MANY_TRIES" : "WRONG_ATTEND_CODE");
  }
  const sheet = await attendSheet(session.classId, session.day, now);
  const before = sheet.marks[student.id];
  if (before === "in" || before === "late") return { ok: true, value: { status: before, already: true, changed: [], day: session.day } };
  const status: AttendStatus = now >= session.lateAt ? "late" : "in";
  const saved = await saveAttendance(session.day, [{ student: student.id, status }], now);
  if (!saved.ok) return saved;
  await kvListPush(logKey(session.classId, session.startedAt), [JSON.stringify({ student: student.id, status, at: now } satisfies LogRow)], 86_400 * 2);
  return { ok: true, value: { status, already: false, changed: saved.value.changed, day: session.day } };
}
