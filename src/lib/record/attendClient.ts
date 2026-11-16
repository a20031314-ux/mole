import { postAction } from "@community/core/api.ts";
import type { AttendStatus } from "./attend";
import type { AttendSheet } from "./client";

/** 출석부·수업 출결 번호 — 기록(/api/record)·학습(/api/learn) 관리자 화면이 같이 쓴다. 서버는 src/lib/server/attendRoute.ts. */
export type CodeView = {
  open: boolean;
  code: string | null;
  rotate: boolean;
  nextAt: number | null;
  startedAt: number;
  endsAt: number;
  lateAt: number | null;
  day: string;
  checkins: { id: string; name: string; status: AttendStatus; at: number }[];
  total: number;
  missing: { id: string; name: string }[];
};
export type CodeOptions = { minutes: number; lateAfter: number; rotate: boolean };

export function attendApiFor(path: "/api/record" | "/api/learn") {
  const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>(path, { action, ...body });
  return {
    sheet: (classId: string, day: string) => call<AttendSheet>("attend.sheet", { classId, day }),
    save: (day: string, rows: { student: string; status: AttendStatus | null }[]) => call<{ day: string; saved: number }>("attend.save", { day, rows }),
    codeStart: (classId: string, options: CodeOptions) => call<{ view: CodeView }>("attend.code.start", { classId, ...options }),
    codeView: (classId: string) => call<{ view: CodeView | null }>("attend.code.view", { classId }),
    codeStop: (classId: string) => call<{ view: CodeView }>("attend.code.stop", { classId }),
  };
}
export type AttendApi = ReturnType<typeof attendApiFor>;
