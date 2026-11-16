import { postAction } from "@community/core/api.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import type { LearnClass, Student } from "../learn/rules";
import type { PushTarget } from "../push/client";
import type { AttendMonth, AttendStats, AttendStatus } from "./attend";
import type { EventSummary, RecordEvent, ScoreCard, Standard, StudentRecordCard } from "./rules";

/** 화면 → /api/record(가게 관리자). 서버 동작 설명은 app/api/record/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/record", { action, ...body });

export type RecordOutline = { events: RecordEvent[]; standards: Standard[]; classes: LearnClass[]; students: Student[] };
export type EntrySheet = { session: string; sessions: string[]; students: { id: string; name: string }[]; events: RecordEvent[]; values: Record<string, Record<string, number>> };
export type RecordClassCard = { id: string; name: string; students: number; measured: number; lastSession: string | null; averages: Record<string, number | null> };
export type RecordClassDetail = { events: RecordEvent[]; standards: Standard[]; cards: StudentRecordCard[]; latest: Record<string, Record<string, number | null>>; averages: Record<string, number | null> };
export type Note = { text: string; at: number };
export type RecordStudentDetail = {
  student: Student;
  className: string;
  events: RecordEvent[];
  standards: Standard[];
  sessions: string[];
  summaries: EventSummary[];
  classAverages: Record<string, number | null>;
  target: string | null;
  score: ScoreCard | null;
  goals: Record<string, number | null>;
  note: Note | null;
  sentence: string;
  attendance: StudentAttendance;
};
export type StudentAttendance = { month: string; today: string; days: AttendMonth; stats: AttendStats; prev: { month: string; stats: AttendStats } };
export type AttendSheet = { day: string; today: string; students: { id: string; name: string }[]; marks: Record<string, AttendStatus>; month: Record<string, AttendStats> };
export type Share = { key: string; at: number };

export const recordApi = {
  outline: () => call<RecordOutline>("outline"),
  saveEvent: (event: Partial<RecordEvent>) => call<{ event: RecordEvent }>("event.save", { event }),
  moveEvent: (id: string, by: -1 | 1) => call<{ events: RecordEvent[] }>("event.move", { id, by }),
  removeEvent: (id: string) => call<{ ok: true }>("event.remove", { id }),
  saveStandard: (standard: { id?: string; name: string; rows: Record<string, string> }) => call<{ standard: Standard }>("standard.save", { standard }),
  removeStandard: (id: string) => call<{ ok: true }>("standard.remove", { id }),
  addClass: (name: string) => call<{ class: LearnClass }>("class.add", { name }),
  removeClass: (id: string) => call<{ ok: true }>("class.remove", { id }),
  addStudents: (text: string, classId: string | null) => call<{ students: Student[] }>("students.add", { text, classId }),
  updateStudent: (id: string, patch: { name?: string; classId?: string | null }) => call<{ student: Student }>("student.update", { id, ...patch }),
  resetCode: (id: string) => call<{ student: Student }>("student.code", { id }),
  removeStudent: (id: string) => call<{ ok: true }>("student.remove", { id }),
  entrySheet: (classId: string, session: string) => call<EntrySheet>("entry.sheet", { classId, session }),
  saveEntries: (session: string, rows: { student: string; event: string; value: string | null }[]) => call<{ saved: number; session: string }>("entry.save", { session, rows }),
  classes: () => call<{ classes: RecordClassCard[]; events: RecordEvent[] }>("classes"),
  classDetail: (classId: string) => call<RecordClassDetail>("class", { classId }),
  student: (id: string) => call<RecordStudentDetail>("student", { id }),
  setTarget: (student: string, standard: string | null) => call<{ ok: true }>("target.set", { student, standard }),
  setNote: (student: string, text: string) => call<{ note: Note | null }>("note.set", { student, text }),
  share: (student: string) => call<{ share: Share | null }>("share.get", { student }),
  makeShare: (student: string) => call<{ share: Share }>("share.make", { student }),
  removeShare: (student: string) => call<{ share: null }>("share.remove", { student }),
  attendSheet: (classId: string, day: string) => call<AttendSheet>("attend.sheet", { classId, day }),
  saveAttendance: (day: string, rows: { student: string; status: AttendStatus | null }[]) => call<{ day: string; saved: number }>("attend.save", { day, rows }),
};

export const recordParentUrl = (key: string) => `${window.location.origin}${withTenantQuery(`/record/report?k=${encodeURIComponent(key)}`)}`;

export type RecordParentView = Omit<RecordStudentDetail, "student" | "standards" | "target"> & { place: string; name: string; standardName: string | null };
export const recordShareApi = { report: (key: string) => postAction<RecordParentView>("/api/record/share", { action: "report", key }) };

/** 학부모 링크 화면의 알림 켜기: 이 기기를 그 학생 보호자 알림에 묶는다. */
export function parentPushTarget(key: string, path: "/api/record/share" | "/api/learn/share" = "/api/record/share"): PushTarget {
  const share = <T,>(action: string, body: Record<string, unknown>) => postAction<T>(path, { action, key, ...body });
  return {
    subscribe: (subscription) => share("push.on", { subscription }),
    unsubscribe: (endpoint) => share("push.off", { endpoint }),
    status: (endpoint) => share<{ on: boolean }>("push.status", { endpoint }),
  };
}
