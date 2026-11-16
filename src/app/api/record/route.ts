import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { addClass, addStudents, readClasses, readStudents, removeClass, removeStudent, resetCode, updateStudent } from "@/lib/server/learnStore";
import { notifyLater } from "@/lib/server/notify";
import { attendMessage, seoulDay } from "@/lib/record/attend";
import {
  attendSheet,
  entrySheet,
  makeRecordShare,
  moveEvent,
  parentPushId,
  recordClass,
  recordClasses,
  recordShareFor,
  recordStudent,
  readEvents,
  readStandards,
  removeEvent,
  removeRecordShare,
  removeStandard,
  removeStudentRecords,
  saveAttendance,
  saveEntries,
  saveEvent,
  saveStandard,
  setNote,
  setTarget,
  type RecordResult,
} from "@/lib/server/recordStore";

export const dynamic = "force-dynamic";

/**
 * 기록(측정) 관리 — 로그인 + 그 가게 관리자·매니저·코치(src/lib/roles.ts). 화면은 /admin?t=<가게> "기록" 탭. 학부모 링크는 /api/record/share.
 * 반·학생 명단은 학습 모듈과 같은 저장소(learnStore)를 쓴다 — 학습이 꺼진 가게에서도 여기로 고친다.
 *
 *   outline                                  → { events, standards, classes, students }
 *   event.save { event: { id?, name, unit, better: "up"|"down", digits: 0|1|2 } } → { event }   id 있으면 고치기
 *   event.move { id, by: -1|1 } → { events } / event.remove { id }   (기록은 남음)
 *   standard.save { standard: { id?, name, rows: { 종목: "값 점수\n…" } } } → { standard } / standard.remove { id }
 *   class.add { name } / class.remove { id } / students.add { text, classId } / student.update { id, name?, classId? } / student.code { id } / student.remove { id }
 *
 *   entry.sheet { classId | "all" | "none", session? } → EntrySheet   입력표(반 학생 × 종목, 그 회차 값). 회차를 비우면 오늘 "11/15"
 *   entry.save { session?, rows: [{ student, event, value: "245" | null }] } → { saved, session }   숫자가 아니면 BAD_VALUE(하나도 안 저장)
 *   classes                                  → { classes, events }   반 카드(학생 수·잰 학생·마지막 회차·종목별 평균)
 *   class { classId }                        → RecordClassDetail   학생 카드(최근 회차·가장 좋아진 종목·목표 점수) + 학생 × 종목 최근 값 + 반 평균
 *   student { id }                           → RecordStudentDetail 종목별 회차 값·첫/최근/최고·변화, 반 평균, 목표 점수·다음 줄까지·집중 종목, 문장, 코치 한 줄
 *   target.set { student, standard | null } / note.set { student, text }
 *   share.get / share.make / share.remove { student } → { share: { key, at } | null }
 *
 *   attend.sheet { classId | "all" | "none", day?: "YYYYMMDD" } → AttendSheet   출석부(그 날 상태 + 그 달 출석률). 날짜를 비우면 오늘
 *   attend.save { day?, rows: [{ student, status: "in"|"late"|"out"|"excused" | null }] } → { day, saved, changed }
 *     오늘 것을 바꾸면 학부모 링크에서 알림을 켠 보호자 기기로 알림(사유는 안 보냄)
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

function answer<T>(request: NextRequest, result: RecordResult<T>, wrap: (value: T) => unknown) {
  if (result.ok) return jsonWithCors(request, wrap(result.value));
  return bad(request, result.error, result.error === "NOT_FOUND" ? 404 : result.error === "SAME_NAME" ? 409 : 400);
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "record");
  if (off) return off;
  const tenant = await readTenant(currentTenant());
  if (!tenant || !can(await tenantRole(tenant, auth.accountId), "record")) return bad(request, "NOT_OWNER", 403);
  const action = typeof body.action === "string" ? body.action : "";
  const ok = { ok: true };
  const object = (value: unknown) => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

  switch (action) {
    case "outline": {
      const [events, standards, classes, students] = await Promise.all([readEvents(), readStandards(), readClasses(), readStudents()]);
      return jsonWithCors(request, { events, standards, classes, students });
    }
    case "event.save":
      return answer(request, await saveEvent(object(body.event)), (event) => ({ event }));
    case "event.move":
      return answer(request, await moveEvent(body.id, body.by), (events) => ({ events }));
    case "event.remove":
      return answer(request, await removeEvent(body.id), () => ok);
    case "standard.save":
      return answer(request, await saveStandard(object(body.standard)), (standard) => ({ standard }));
    case "standard.remove":
      return answer(request, await removeStandard(body.id), () => ok);
    case "class.add":
      return answer(request, await addClass(body.name), (klass) => ({ class: klass }));
    case "class.remove":
      return answer(request, await removeClass(body.id), () => ok);
    case "students.add":
      return answer(request, await addStudents(body.text, body.classId), (students) => ({ students }));
    case "student.update":
      return answer(request, await updateStudent(body.id, { name: body.name, classId: body.classId }), (student) => ({ student }));
    case "student.code":
      return answer(request, await resetCode(body.id), (student) => ({ student }));
    case "student.remove": {
      const removed = await removeStudent(body.id);
      if (removed.ok) await removeStudentRecords(body.id as string);
      return answer(request, removed, () => ok);
    }
    case "entry.sheet":
      return jsonWithCors(request, await entrySheet(body.classId, body.session));
    case "entry.save":
      return answer(request, await saveEntries(body.session, body.rows), (result) => result);
    case "classes":
      return jsonWithCors(request, await recordClasses());
    case "class":
      return jsonWithCors(request, await recordClass(body.classId));
    case "student":
      return answer(request, await recordStudent(body.id), (detail) => detail);
    case "target.set":
      return answer(request, await setTarget(body.student, body.standard), () => ok);
    case "note.set":
      return answer(request, await setNote(body.student, body.text), (note) => ({ note }));
    case "share.get":
      return jsonWithCors(request, { share: await recordShareFor(body.student) });
    case "share.make":
      return answer(request, await makeRecordShare(body.student), (share) => ({ share }));
    case "attend.sheet":
      return jsonWithCors(request, await attendSheet(body.classId, body.day));
    case "attend.save": {
      const now = Date.now();
      const result = await saveAttendance(body.day, body.rows, now);
      if (result.ok && result.value.day === seoulDay(now)) {
        const tenantId = currentTenant();
        const t = tenantId === DEFAULT_TENANT ? "" : `&t=${encodeURIComponent(tenantId)}`;
        for (const change of result.value.changed) {
          const text = attendMessage(change.name, change.status, now);
          const share = text ? await recordShareFor(change.student) : null;
          if (!text || !share) continue;
          notifyLater([parentPushId(change.student)], { body: text, url: `/record/report?k=${share.key}${t}`, tag: `attend-${change.student}` });
        }
      }
      return answer(request, result, (value) => value);
    }
    case "share.remove":
      await removeRecordShare(body.student);
      return jsonWithCors(request, { share: null });
    default:
      return bad(request, "UNKNOWN_ACTION");
  }
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
