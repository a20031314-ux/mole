import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvGetNumber, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import type { Student } from "../learn/rules.ts";
import { countByConcept, readImage, SNAP_LIMITS, snapView, type Snap, type SnapRead, type SnapStatus, type SnapView } from "../learn/snap.ts";
import { aiReady, readProblemPhoto, readSketchPhoto } from "./learnAi.ts";
import { cleanInk } from "../learn/ink.ts";
import { conceptRefs, readStudents, type LearnResult } from "./learnStore.ts";

/**
 * 📷 사진 질문 저장 — 가게마다 따로(learn 접두사).
 *
 *   learn:v1:snap:<id>                Snap(사진·읽은 문제·힌트·질문·답장), 30일 뒤 저절로 지워짐
 *   learn:v1:snaps                    목록 [{ id, student, at }] 최근 300개(사진 없이)
 *   learn:v1:snapday:<학생>:<날>      그 학생이 오늘 찍은 수(하루 5장)
 *   learn:v1:snapday:all:<날>         가게 전체 오늘 찍은 수(하루 150장 — AI 사용료 안전장치)
 *
 * 사진은 그 질문에만 쓰고 공용 문제은행에 넣지 않는다. 강사가 "문제은행에 넣기"를 눌렀을 때만 글(문제·힌트·해설)이 들어간다.
 */

const DAY = 86_400;
const KEEP = SNAP_LIMITS.keepDays * DAY;
const LIST = "learn:v1:snaps";
const snapKey = (id: string) => `learn:v1:snap:${id}`;
const dayOf = (now: number) => new Date(now + 9 * 3_600_000).toISOString().slice(0, 10);
const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });
const isId = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{12}$/.test(v);

type Entry = { id: string; student: string; at: number };

async function readList(): Promise<Entry[]> {
  return (await kvGetJson<Entry[]>(LIST)) ?? [];
}

/** 개념 이름 ↔ 아이디(문제은행). AI는 이름으로 고르고, 저장은 아이디로. */
async function conceptMap() {
  const refs = await conceptRefs();
  return { names: refs.map((c) => c.name), idOf: new Map(refs.map((c) => [c.name, c.id])), nameOf: new Map(refs.map((c) => [c.id, c.name])) };
}

const viewWithName = (snap: Snap, nameOf: Map<string, string>, withImage = true): SnapView => ({ ...snapView(snap, withImage), concept: nameOf.get(snap.concept) ?? "" });

/** 사진 읽기만(저장 없음) — 강사 "사진으로 문제 넣기" 초안. */
export async function recognize(imageInput: unknown, now = Date.now()): Promise<LearnResult<SnapRead & { conceptId: string }>> {
  if (!aiReady()) return fail("AI_NOT_SET");
  const image = readImage(imageInput);
  if (!image) return fail("BAD_IMAGE");
  if ((await kvIncrBy(`learn:v1:snapday:all:${dayOf(now)}`, 1, 2 * DAY)) > SNAP_LIMITS.perTenantDay) return fail("SNAP_LIMIT");
  const { names, idOf } = await conceptMap();
  const read = await readProblemPhoto(image, names);
  if (!read.ok) return fail(read.error);
  return done({ ...read.value, conceptId: idOf.get(read.value.concept) ?? "" });
}

/** 강사: ✏️ 손그림 → 문제 그래프 글(저장 안 함). 가게 하루 한도는 사진 읽기와 같이 센다. */
export async function readGraphSketch(imageInput: unknown, now = Date.now()): Promise<LearnResult<{ graph: string; dropped: number }>> {
  if (!aiReady()) return fail("AI_NOT_SET");
  const image = readImage(imageInput);
  if (!image) return fail("BAD_IMAGE");
  const key = `learn:v1:snapday:all:${dayOf(now)}`;
  if ((await kvIncrBy(key, 1, 2 * DAY)) > SNAP_LIMITS.perTenantDay) return fail("SNAP_LIMIT");
  const read = await readSketchPhoto(image);
  if (!read.ok) {
    await kvIncrBy(key, -1, 2 * DAY);
    return fail(read.error);
  }
  return done(read.value);
}

export async function snapEnabled(): Promise<boolean> {
  return aiReady();
}

/** 학생: 모르는 문제 찍기 → 읽고 저장. 하루 5장, 가게 하루 150장. */
export async function addSnap(student: Student, imageInput: unknown, now = Date.now()): Promise<LearnResult<SnapView>> {
  if (!aiReady()) return fail("AI_NOT_SET");
  const image = readImage(imageInput);
  if (!image) return fail("BAD_IMAGE");
  const day = dayOf(now);
  if ((await kvIncrBy(`learn:v1:snapday:${student.id}:${day}`, 1, 2 * DAY)) > SNAP_LIMITS.perStudentDay) return fail("SNAP_LIMIT");
  if ((await kvIncrBy(`learn:v1:snapday:all:${day}`, 1, 2 * DAY)) > SNAP_LIMITS.perTenantDay) return fail("SNAP_LIMIT");
  const { names, idOf, nameOf } = await conceptMap();
  const read = await readProblemPhoto(image, names);
  if (!read.ok) {
    // 못 읽은 사진은 세지 않는다(다시 찍을 수 있게)
    await kvIncrBy(`learn:v1:snapday:${student.id}:${day}`, -1, 2 * DAY);
    return fail(read.error);
  }
  const snap: Snap = {
    ...read.value,
    concept: idOf.get(read.value.concept) ?? "",
    id: randomBytes(6).toString("hex"),
    student: student.id,
    at: now,
    image: image.url,
    opened: 0,
    status: "new",
    question: "",
    reply: "",
    doneAt: null,
  };
  await kvSetJson(snapKey(snap.id), snap, KEEP);
  await kvSetJson(LIST, [...(await readList()), { id: snap.id, student: student.id, at: now }].slice(-SNAP_LIMITS.board));
  return done(viewWithName(snap, nameOf));
}

async function mine(student: Student, id: unknown): Promise<Snap | null> {
  if (!isId(id)) return null;
  const snap = await kvGetJson<Snap>(snapKey(id));
  return snap && snap.student === student.id ? snap : null;
}

/** 학생: 내 사진 질문(최근 것부터, 목록엔 사진 없이). */
export async function mySnaps(student: Student, now = Date.now()): Promise<{ snaps: SnapView[]; left: number; enabled: boolean }> {
  const ids = (await readList()).filter((e) => e.student === student.id).slice(-20).reverse().map((e) => e.id);
  const snaps = (await kvGetJsonMany<Snap>(ids.map(snapKey))).filter((s): s is Snap => Boolean(s));
  const { nameOf } = await conceptMap();
  const used = Math.max(0, await kvGetNumber(`learn:v1:snapday:${student.id}:${dayOf(now)}`));
  return { snaps: snaps.map((s) => viewWithName(s, nameOf, false)), left: Math.max(0, SNAP_LIMITS.perStudentDay - used), enabled: aiReady() };
}

/** 학생: 하나 열기(사진 포함). */
export async function openSnap(student: Student, id: unknown): Promise<LearnResult<SnapView>> {
  const snap = await mine(student, id);
  if (!snap) return fail("NOT_FOUND");
  return done(viewWithName(snap, (await conceptMap()).nameOf));
}

/** 학생: 다음 힌트. */
export async function snapHint(student: Student, id: unknown): Promise<LearnResult<SnapView>> {
  const snap = await mine(student, id);
  if (!snap) return fail("NOT_FOUND");
  if (snap.opened < snap.hints.length) {
    snap.opened++;
    await kvSetJson(snapKey(snap.id), snap, Math.max(DAY, Math.round((snap.at + KEEP * 1000 - Date.now()) / 1000)));
  }
  return done(viewWithName(snap, (await conceptMap()).nameOf));
}

/** 학생: 선생님께 질문(한 번, 고치기 가능) — 글과 사진 위 표시(필기). ink를 안 보내면 예전 필기 그대로. */
export async function askSnap(student: Student, id: unknown, textInput: unknown, inkInput?: unknown): Promise<LearnResult<SnapView>> {
  const snap = await mine(student, id);
  if (!snap) return fail("NOT_FOUND");
  const text = typeof textInput === "string" ? textInput.trim().slice(0, SNAP_LIMITS.question) : "";
  if (inkInput !== undefined) {
    const ink = cleanInk(inkInput);
    if (ink === null) return fail("INK_TOO_BIG");
    snap.ink = ink;
  }
  if (!text && !snap.ink) return fail("NO_TEXT");
  snap.question = text;
  if (snap.status === "new") snap.status = "asked";
  await kvSetJson(snapKey(snap.id), snap, Math.max(DAY, Math.round((snap.at + KEEP * 1000 - Date.now()) / 1000)));
  return done(viewWithName(snap, (await conceptMap()).nameOf));
}

export type SnapBoardItem = SnapView & { student: string; studentName: string; steps: string[]; answer: string; level: 1 | 2 | 3; conceptId: string };
export type SnapBoard = { items: SnapBoardItem[]; counts: { concept: string; count: number }[]; open: number };

/** 강사: 반(또는 "all"·"none")의 사진 질문 — 선생님께 물은 것 먼저, 사진 포함, 정답·풀이도. */
export async function snapBoard(classId: unknown): Promise<SnapBoard> {
  const students = (await readStudents()).filter((s) => classId === "all" || (classId === "none" ? s.classId === null : s.classId === classId));
  const names = new Map(students.map((s) => [s.id, s.name]));
  const ids = (await readList()).filter((e) => names.has(e.student)).reverse().slice(0, 60).map((e) => e.id);
  const snaps = (await kvGetJsonMany<Snap>(ids.map(snapKey))).filter((s): s is Snap => Boolean(s));
  const { nameOf } = await conceptMap();
  const rank = (s: Snap) => (s.status === "asked" ? 0 : s.status === "new" ? 1 : 2);
  const items = snaps
    .sort((a, b) => rank(a) - rank(b) || b.at - a.at)
    .map((s) => ({
      ...viewWithName({ ...s, opened: s.hints.length }, nameOf),
      student: s.student,
      studentName: names.get(s.student) ?? "",
      steps: s.steps,
      answer: s.answer,
      level: s.level,
      conceptId: s.concept,
    }));
  return {
    items,
    counts: countByConcept(items.map((i) => ({ concept: i.concept || "개념 없음" }))),
    open: snaps.filter((s) => s.status === "asked").length,
  };
}

/** 강사: 답장(answered — 글이나 사진 위 필기)·수업에서 다룸(class)·되돌림(new). */
export async function settleSnap(idInput: unknown, statusInput: unknown, replyInput: unknown, now = Date.now(), inkInput?: unknown): Promise<LearnResult<{ ok: true }>> {
  if (!isId(idInput)) return fail("NOT_FOUND");
  const status: SnapStatus | null = statusInput === "answered" || statusInput === "class" || statusInput === "new" ? statusInput : null;
  if (!status) return fail("BAD_STATUS");
  const reply = typeof replyInput === "string" ? replyInput.trim().slice(0, SNAP_LIMITS.reply) : "";
  const ink = inkInput === undefined ? undefined : cleanInk(inkInput);
  if (ink === null) return fail("INK_TOO_BIG");
  const snap = await kvGetJson<Snap>(snapKey(idInput));
  if (!snap) return fail("NOT_FOUND");
  if (ink !== undefined) snap.replyInk = status === "new" ? "" : ink;
  if (status === "answered" && !reply && !snap.replyInk) return fail("NO_TEXT");
  snap.status = status === "new" ? (snap.question ? "asked" : "new") : status;
  snap.reply = status === "new" ? "" : reply;
  snap.doneAt = status === "new" ? null : now;
  await kvSetJson(snapKey(snap.id), snap, Math.max(DAY, Math.round((snap.at + KEEP * 1000 - now) / 1000)));
  return done({ ok: true });
}

/** 학생을 지우면 그 학생 사진 질문도. */
export async function removeSnapsOf(studentId: string): Promise<void> {
  const list = await readList();
  const gone = list.filter((e) => e.student === studentId);
  if (!gone.length) return;
  await kvDelete(gone.map((e) => snapKey(e.id)));
  await kvSetJson(
    LIST,
    list.filter((e) => e.student !== studentId),
  );
}
