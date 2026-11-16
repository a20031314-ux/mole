import { createHash, randomBytes } from "node:crypto";
import { clearSubscriptions } from "@community/core/server/pushStore.ts";
import { parentPushId, studentAttendance, type StudentAttendance } from "./recordStore.ts";
import { kvDelete, kvGetJson, kvGetNumber, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import { isCode, sameAnswer, type Problem, type Student } from "../learn/rules.ts";
import { classReport, studentReport, type Attempt, type ConceptRef, type StudentReport } from "../learn/diagnose.ts";
import { PRESETS } from "../learn/compose.ts";
import { ASK_LIMITS, cleanAskText, groupAsks, type Ask, type AskGroup, type AskStatus } from "../learn/ask.ts";
import { afterAnswer, canHint, cleanReveal, EMPTY_ITEM, hintValue, sheetProgress, type ItemState, type RevealSettings } from "../learn/solve.ts";
import {
  conceptRefs,
  listProblems,
  listSheets,
  makeSheets,
  readAttempts,
  readClasses,
  readSheet,
  readSheets,
  readStudents,
  saveMarks,
  type LearnResult,
  type Sheet,
} from "./learnStore.ts";

/**
 * 학생이 앱에서 풀기(입장 코드) · 공개 설정 · 학부모 리포트 링크. 가게마다 따로(learn 접두사).
 *
 *   learn:v1:reveal                RevealSettings(힌트·해설 공개 설정)
 *   learn:v1:tok:<열쇠>            { student, code } 학생 로그인(180일). 코드를 다시 만들면 옛 열쇠는 못 쓴다
 *   learn:v1:login:<IP 해시>:<시>  입장 코드 시도 수(한 시간 20번)
 *   learn:v1:p:<학생>:<시험지>     문제 → ItemState(연 힌트·낸 답·끝남, 180일)
 *   learn:v1:practice:<학생>:<날>  스스로 만든 연습 수(하루 3장)
 *   learn:v1:share:<열쇠>          학생 아이디(학부모 리포트 링크, 180일)
 *   learn:v1:shareOf:<학생>        { key, at } 그 학생의 지금 링크(다시 만들면 옛 링크는 끊긴다)
 *   learn:v1:asks                  Ask[] 학생 질문(문제·해설 단계 주석, 최근 3,000개)
 *   learn:v1:askday:<학생>:<날>    그 학생이 오늘 단 질문 수(하루 20개)
 *
 * 풀이가 끝난 문제는 시험지 이름을 회차로 해서 채점 기록(learn:v1:a:<학생>)에 들어간다 — 종이 채점과 같은 곳.
 */

const DAY = 86_400;
const KEEP = 180 * DAY;
const REVEAL = "learn:v1:reveal";
const tokenKey = (key: string) => `learn:v1:tok:${key}`;
const progressKey = (student: string, sheet: string) => `learn:v1:p:${student}:${sheet}`;
const shareKey = (key: string) => `learn:v1:share:${key}`;
const shareOf = (student: string) => `learn:v1:shareOf:${student}`;
export const LOGIN_PER_HOUR = 20;
export const PRACTICE_PER_DAY = 3;
const PRACTICE_COUNT = 10;

const newKey = () => randomBytes(24).toString("base64url");
const isKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);
const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });

// ── 공개 설정 ─────────────────────────

export async function readReveal(): Promise<RevealSettings> {
  return cleanReveal(await kvGetJson(REVEAL));
}

export async function saveReveal(input: unknown): Promise<RevealSettings> {
  const settings = cleanReveal(input);
  await kvSetJson(REVEAL, settings);
  return settings;
}

// ── 학생 로그인 ─────────────────────────

const dayOf = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);

/** 입장 코드 → 열쇠. 같은 곳(IP)에서 한 시간에 20번까지. */
export async function studentLogin(codeInput: unknown, ip: string, now = Date.now()): Promise<LearnResult<{ key: string; name: string }>> {
  const hour = Math.floor(now / 3_600_000);
  const who = createHash("sha256").update(ip || "-").digest("hex").slice(0, 16);
  if ((await kvIncrBy(`learn:v1:login:${who}:${hour}`, 1, 2 * 3600)) > LOGIN_PER_HOUR) return fail("TOO_MANY_TRIES");
  const code = typeof codeInput === "string" ? codeInput.replace(/[\s-]/g, "").toUpperCase() : "";
  if (!isCode(code)) return fail("BAD_CODE");
  const id = await kvGetJson<string>(`learn:v1:code:${code}`);
  const student = id ? (await readStudents()).find((s) => s.id === id && s.code === code) : undefined;
  if (!student) return fail("BAD_CODE");
  const key = newKey();
  await kvSetJson(tokenKey(key), { student: student.id, code }, KEEP);
  return done({ key, name: student.name });
}

export async function studentFromKey(key: unknown): Promise<Student | null> {
  if (!isKey(key)) return null;
  const token = await kvGetJson<{ student: string; code: string }>(tokenKey(key));
  if (!token) return null;
  return (await readStudents()).find((s) => s.id === token.student && s.code === token.code) ?? null;
}

export async function studentLogout(key: unknown): Promise<void> {
  if (isKey(key)) await kvDelete([tokenKey(key)]);
}

// ── 학생 첫 화면 ─────────────────────────

/** 그 학생이 볼 시험지: 자기 것 + 자기 반 공통. */
async function sheetsFor(student: Student): Promise<Sheet[]> {
  return (await listSheets({}, 400)).filter((s) => s.student === student.id || (s.student === null && s.classId === student.classId)).slice(0, 30);
}

async function readProgress(student: string, sheet: string): Promise<Record<string, ItemState>> {
  return (await kvGetJson<Record<string, ItemState>>(progressKey(student, sheet))) ?? {};
}

export type HomeSheet = { id: string; title: string; at: number; total: number; done: number; correct: number; mine: boolean };

export async function studentHome(student: Student, now = Date.now()) {
  const sheets = await sheetsFor(student);
  const list: HomeSheet[] = await Promise.all(
    sheets.map(async (s) => ({
      id: s.id,
      title: s.title,
      at: s.at,
      mine: s.student === student.id,
      ...sheetProgress(
        s.items.map((i) => i.problem),
        await readProgress(student.id, s.id),
      ),
    })),
  );
  const used = await kvGetNumber(`learn:v1:practice:${student.id}:${dayOf(now)}`);
  const className = student.classId ? ((await readClasses()).find((c) => c.id === student.classId)?.name ?? "") : "";
  return { name: student.name, className, sheets: list, practiceLeft: Math.max(0, PRACTICE_PER_DAY - used) };
}

// ── 시험지 풀기 ─────────────────────────

export type ItemView = {
  problem: string;
  number: number;
  level: number;
  text: string;
  /** 그래프 설명(있을 때만). */
  graph?: string;
  choices: string[];
  hintsTotal: number;
  /** 연 힌트(앞에서부터). */
  hints: string[];
  canHint: boolean;
  tries: number;
  triesLeft: number;
  given: string[];
  done: boolean;
  correct: boolean;
  /** 다 푼 뒤에만. */
  answer?: string;
  /** 다 풀었고 해설 공개가 켜졌을 때만. */
  steps?: string[];
  /** 이 학생이 이 문제에 단 질문(강사 답 포함). */
  asks: MyAsk[];
};

export type MyAsk = { id: string; step: number | null; text: string; status: AskStatus; reply: string; at: number };

function viewOf(problem: Problem, number: number, state: ItemState, rule: RevealSettings, sheet: Sheet, mine: Ask[] = []): ItemView {
  return {
    problem: problem.id,
    number,
    level: problem.level,
    text: problem.text,
    ...(problem.graph ? { graph: problem.graph } : {}),
    choices: problem.choices,
    hintsTotal: problem.hints.length,
    hints: problem.hints.slice(0, state.hints),
    canHint: canHint(rule, state, problem.hints.length, sheet.hintsOpen === true),
    tries: state.tries,
    triesLeft: Math.max(0, rule.tries - state.tries),
    given: state.given,
    done: state.done,
    correct: state.correct,
    ...(state.done ? { answer: problem.answer } : {}),
    ...(state.done && rule.steps === "after" ? { steps: problem.steps } : {}),
    asks: mine.filter((a) => a.problem === problem.id).map((a) => ({ id: a.id, step: a.step, text: a.text, status: a.status, reply: a.reply, at: a.at })),
  };
}

async function sheetForStudent(student: Student, sheetId: unknown) {
  const sheet = await readSheet(sheetId);
  if (!sheet || !(sheet.student === student.id || (sheet.student === null && sheet.classId === student.classId))) return null;
  const [detail] = await readSheets([sheet.id]);
  return detail ?? null;
}

export async function openSheet(student: Student, sheetId: unknown): Promise<LearnResult<{ id: string; title: string; mask: boolean; items: ItemView[] }>> {
  const sheet = await sheetForStudent(student, sheetId);
  if (!sheet) return fail("NOT_FOUND");
  const rule = await readReveal();
  const progress = await readProgress(student.id, sheet.id);
  const mine = (await readAsks()).filter((a) => a.student === student.id);
  const items = sheet.items.map((item, i) => viewOf(sheet.problems[item.problem], i + 1, progress[item.problem] ?? EMPTY_ITEM, rule, sheet, mine));
  return done({ id: sheet.id, title: sheet.title, mask: rule.mask, items });
}

/** 힌트 한 단계 열기 / 답 내기. 다 푼 문제는 채점 기록에 넣는다(회차 = 시험지 이름). */
export async function playStep(
  student: Student,
  input: { sheet: unknown; problem: unknown; given?: unknown; ms?: unknown; hint?: boolean },
  now = Date.now(),
): Promise<LearnResult<ItemView>> {
  const sheet = await sheetForStudent(student, input.sheet);
  if (!sheet) return fail("NOT_FOUND");
  const index = sheet.items.findIndex((i) => i.problem === input.problem);
  if (index < 0) return fail("NOT_FOUND");
  const problem = sheet.problems[sheet.items[index].problem];
  const rule = await readReveal();
  const progress = await readProgress(student.id, sheet.id);
  const state = progress[problem.id] ?? EMPTY_ITEM;
  if (state.done) return fail("ALREADY_DONE");
  let next: ItemState;
  if (input.hint) {
    if (!canHint(rule, state, problem.hints.length, sheet.hintsOpen === true)) return fail("HINT_LOCKED");
    next = { ...state, hints: state.hints + 1 };
  } else {
    const given = typeof input.given === "string" ? input.given.trim().slice(0, 200) : "";
    if (!given) return fail("NO_ANSWER");
    next = afterAnswer(rule, state, given, sameAnswer(given, problem.answer));
  }
  progress[problem.id] = next;
  await kvSetJson(progressKey(student.id, sheet.id), progress, KEEP);
  if (next.done) {
    const ms = typeof input.ms === "number" ? input.ms : 0;
    await saveMarks(sheet.title, [{ student: student.id, problem: problem.id, correct: next.correct, hint: hintValue(next), ms }], now);
  }
  const mine = (await readAsks()).filter((a) => a.student === student.id);
  return done(viewOf(problem, index + 1, next, rule, sheet, mine));
}

/** 스스로 연습 한 장(보충형 10문제, 하루 3장). */
export async function makePractice(student: Student, now = Date.now()): Promise<LearnResult<{ id: string }>> {
  const counter = `learn:v1:practice:${student.id}:${dayOf(now)}`;
  const used = await kvGetNumber(counter);
  if (used >= PRACTICE_PER_DAY) return fail("PRACTICE_LIMIT");
  const date = new Date(now + 9 * 3_600_000);
  const title = `연습 ${date.getUTCMonth() + 1}/${date.getUTCDate()}${used > 0 ? `-${used + 1}` : ""}`;
  const made = await makeSheets({ mode: "student", student: student.id, title, ratio: PRESETS.fill, count: PRACTICE_COUNT }, now);
  if (!made.ok) return made;
  await kvIncrBy(counter, 1, 2 * DAY);
  return done({ id: made.value[0].id });
}

// ── 학부모 리포트 링크 ─────────────────────────

export async function shareFor(student: unknown): Promise<{ key: string; at: number } | null> {
  return typeof student === "string" ? kvGetJson<{ key: string; at: number }>(shareOf(student)) : null;
}

/** 링크 만들기(있으면 새로 — 옛 링크는 끊긴다). */
export async function makeShare(studentId: unknown, now = Date.now()): Promise<LearnResult<{ key: string; at: number }>> {
  const student = (await readStudents()).find((s) => s.id === studentId);
  if (!student) return fail("NOT_FOUND");
  await removeShare(student.id);
  const key = newKey();
  await kvSetJson(shareKey(key), student.id, KEEP);
  await kvSetJson(shareOf(student.id), { key, at: now }, KEEP);
  return done({ key, at: now });
}

export async function removeShare(studentId: unknown): Promise<void> {
  const old = await shareFor(studentId);
  if (old) await kvDelete([shareKey(old.key), shareOf(studentId as string)]);
  // 옛 링크로 켠 보호자 출석 알림도 끊는다(기록 학부모 링크와 같은 구독).
  if (typeof studentId === "string") await clearSubscriptions(parentPushId(studentId));
}

/** 학부모 링크 열쇠 → 학생 id(없거나 끊겼으면 null). */
export async function studentOfLearnShare(key: unknown): Promise<string | null> {
  return isKey(key) ? kvGetJson<string>(shareKey(key)) : null;
}

export type SessionScore = { session: string; right: number; total: number };
export type ParentReport = { name: string; className: string; concepts: ConceptRef[]; report: StudentReport; scores: SessionScore[]; attendance: StudentAttendance };

/** 학부모 화면: 리포트(문장·추이·약점·개념 숙달도) + 회차별 맞힌 수. 문제 본문·답은 보내지 않는다. */
export async function parentReport(key: unknown): Promise<ParentReport | null> {
  if (!isKey(key)) return null;
  const id = await kvGetJson<string>(shareKey(key));
  const students = await readStudents();
  const student = students.find((s) => s.id === id);
  if (!student) return null;
  const mates = students.filter((s) => s.classId === student.classId);
  const byStudent = await Promise.all(mates.map(async (s) => ({ student: s.id, attempts: await readAttempts(s.id) })));
  const mine: Attempt[] = byStudent.find((b) => b.student === student.id)?.attempts ?? [];
  const concepts = await conceptRefs();
  const report = studentReport(student.name, concepts, mine, classReport(byStudent).avg);
  const scores = report.sessions.map((session) => {
    const rows = mine.filter((a) => a.session === session);
    return { session, right: rows.filter((a) => a.correct).length, total: rows.length };
  });
  const className = student.classId ? ((await readClasses()).find((c) => c.id === student.classId)?.name ?? "") : "";
  return { name: student.name, className, concepts, report, scores: scores.slice(-12).reverse(), attendance: await studentAttendance(student.id) };
}

// ── 학생 질문(문제 주석) ─────────────────────────

const ASKS = "learn:v1:asks";

export async function readAsks(): Promise<Ask[]> {
  return (await kvGetJson<Ask[]>(ASKS)) ?? [];
}

/** 학생이 문제(또는 해설 한 단계)에 질문 달기. 자기 시험지 문제에만, 하루 20개. */
export async function addAsk(
  student: Student,
  input: { sheet: unknown; problem: unknown; step?: unknown; text: unknown },
  now = Date.now(),
): Promise<LearnResult<MyAsk>> {
  const text = cleanAskText(input.text, ASK_LIMITS.text);
  if (!text) return fail("NO_TEXT");
  const sheet = await sheetForStudent(student, input.sheet);
  const problem = sheet?.items.some((i) => i.problem === input.problem) ? sheet.problems[input.problem as string] : undefined;
  if (!sheet || !problem) return fail("NOT_FOUND");
  const step = Number.isInteger(input.step) && (input.step as number) >= 0 && (input.step as number) < problem.steps.length ? (input.step as number) : null;
  const counter = `learn:v1:askday:${student.id}:${dayOf(now)}`;
  if ((await kvIncrBy(counter, 1, 2 * DAY)) > ASK_LIMITS.perDay) return fail("ASK_LIMIT");
  const ask: Ask = { id: randomBytes(6).toString("hex"), student: student.id, problem: problem.id, concept: problem.concept, step, text, status: "open", reply: "", at: now, doneAt: null };
  await kvSetJson(ASKS, [...(await readAsks()), ask].slice(-ASK_LIMITS.keep));
  return done({ id: ask.id, step, text, status: ask.status, reply: "", at: now });
}

export type AskBoard = {
  groups: (AskGroup & { number: number; text: string; steps: string[]; names: Record<string, string> })[];
  open: number;
};

/** 강사: 반(또는 "all"·"none")의 질문을 문제별로 — 문제 번호·본문·학생 이름 붙여서. */
export async function askBoard(classId: unknown): Promise<AskBoard> {
  const students = (await readStudents()).filter((s) => classId === "all" || (classId === "none" ? s.classId === null : s.classId === classId));
  const ids = new Set(students.map((s) => s.id));
  const names = Object.fromEntries(students.map((s) => [s.id, s.name]));
  const asks = (await readAsks()).filter((a) => ids.has(a.student));
  const groups = groupAsks(asks);
  const problems = new Map<string, { number: number; text: string; steps: string[] }>();
  for (const concept of new Set(groups.map((g) => g.concept))) {
    (await listProblems(concept, 500)).reverse().forEach((p, i) => problems.set(p.id, { number: i + 1, text: p.text, steps: p.steps }));
  }
  return {
    groups: groups.filter((g) => problems.has(g.problem)).map((g) => ({ ...g, ...problems.get(g.problem)!, names })),
    open: asks.filter((a) => a.status === "open").length,
  };
}

/** 강사: 질문들을 "수업에서 다룸"(class) 또는 "답장"(answered)으로, 답 글과 함께. "open"이면 되돌림. */
export async function settleAsks(idsInput: unknown, statusInput: unknown, replyInput: unknown, now = Date.now()): Promise<LearnResult<{ changed: number }>> {
  const ids = new Set((Array.isArray(idsInput) ? idsInput : []).filter((v): v is string => typeof v === "string").slice(0, 500));
  const status: AskStatus | null = statusInput === "class" || statusInput === "answered" || statusInput === "open" ? statusInput : null;
  if (!status || ids.size === 0) return fail("BAD_STATUS");
  const reply = cleanAskText(replyInput, ASK_LIMITS.reply);
  if (status === "answered" && !reply) return fail("NO_TEXT");
  const asks = await readAsks();
  let changed = 0;
  for (const ask of asks) {
    if (!ids.has(ask.id)) continue;
    ask.status = status;
    ask.reply = status === "open" ? "" : reply;
    ask.doneAt = status === "open" ? null : now;
    changed++;
  }
  if (changed) await kvSetJson(ASKS, asks);
  return done({ changed });
}
