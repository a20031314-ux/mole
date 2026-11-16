import type { NextRequest } from "next/server";
import { jsonWithCors } from "@community/core/server/cors.ts";
import { codeView, startCode, stopCode } from "./attendCode.ts";
import { notifyAttendance } from "./attendNotify.ts";
import { attendSheet, saveAttendance } from "./recordStore.ts";

/**
 * 출석부 동작 — 기록 모듈(/api/record)과 학습 모듈(/api/learn)이 같이 쓴다(권한·모듈 확인은 부르는 쪽). 해당 동작이 아니면 null.
 *
 *   attend.sheet { classId | "all" | "none", day? }       → AttendSheet
 *   attend.save { day?, rows: [{ student, status | null }] } → { day, saved, changed }   오늘 것은 보호자 알림
 *   attend.code.start { classId, minutes?, lateAfter?, rotate? } → { view }   수업 출결 번호 열기(4자리, rotate면 30초마다 바뀜)
 *   attend.code.view { classId }                           → { view | null }   지금 번호·들어온 학생·남은 학생
 *   attend.code.stop { classId }                           → { view }
 */
export async function attendAction(request: NextRequest, action: string, body: Record<string, unknown>): Promise<Response | null> {
  const bad = (error: string, status = 400) => jsonWithCors(request, { error }, { status });
  const now = Date.now();
  switch (action) {
    case "attend.sheet":
      return jsonWithCors(request, await attendSheet(body.classId, body.day));
    case "attend.save": {
      const result = await saveAttendance(body.day, body.rows, now);
      if (!result.ok) return bad(result.error);
      await notifyAttendance(result.value.changed, result.value.day, now);
      return jsonWithCors(request, result.value);
    }
    case "attend.code.start": {
      const result = await startCode(body.classId, { minutes: body.minutes, lateAfter: body.lateAfter, rotate: body.rotate }, now);
      if (!result.ok) return bad(result.error, result.error === "NOT_FOUND" ? 404 : 400);
      return jsonWithCors(request, { view: await codeView(body.classId, now) });
    }
    case "attend.code.view":
      return jsonWithCors(request, { view: await codeView(body.classId, now) });
    case "attend.code.stop": {
      const result = await stopCode(body.classId, now);
      if (!result.ok) return bad(result.error, 404);
      return jsonWithCors(request, { view: await codeView(body.classId, now) });
    }
    default:
      return null;
  }
}
