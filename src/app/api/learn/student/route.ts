import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { addAsk, makePractice, openSheet, playStep, studentFromKey, studentHome, studentLogin, studentLogout } from "@/lib/server/learnPlay";
import { addSnap, askSnap, mySnaps, openSnap, snapHint } from "@/lib/server/learnSnap";
import { bookStep, myBooks, openBook } from "@/lib/server/learnBook";
import { checkInWithCode, codeOpenFor } from "@/lib/server/attendCode";
import { readNotices } from "@/lib/server/clubStore";
import { currentTenantConfig } from "@/lib/server/tenantConfig";
import { notifyAttendance } from "@/lib/server/attendNotify";
import { brand } from "../../../../../brand.config";

export const dynamic = "force-dynamic";

/**
 * 학생 풀기 — 계정 없이 입장 코드로. 화면은 /learn?t=<가게>.
 * 로그인 뒤에는 body.key(열쇠)로 학생을 알아본다. 열쇠가 틀리거나 코드를 다시 만들었으면 401 SIGNED_OUT.
 *
 *   login { code }                              → { key, name }   같은 곳에서 한 시간 20번(TOO_MANY_TRIES)
 *   academy                                     → { academy }     입장 화면 머리말(가게 이름)
 *   home { key }                                → { academy, name, className, sheets, practiceLeft, attendOpen, notices }   내 시험지 + 반 공통(진행 수), 내 반 출결이 열려 있는지, 학원 공지 3개
 *   attend.state { key }                        → { open }
 *   attend { key, code }                        → { status: "in"|"late", already }   수업 출결 번호(틀리면 WRONG_ATTEND_CODE, 5번 넘으면 TOO_MANY_TRIES, 닫혔으면 ATTEND_CLOSED)
 *   sheet { key, id }                           → { id, title, mask, items }   문항: 연 힌트만, 답·해설은 다 푼 뒤에만
 *   hint { key, sheet, problem }                → { item }   다음 힌트(공개 설정에 막히면 HINT_LOCKED)
 *   answer { key, sheet, problem, given, ms? }  → { item }   다 풀면 채점 기록(회차 = 시험지 이름)
 *   practice { key }                            → { id }     보충형 10문제 연습(하루 3장, PRACTICE_LIMIT)
 *   ask { key, sheet, problem, step?, text }    → { ask }    문제(또는 해설 step번째 단계)에 질문 달기(하루 20개, ASK_LIMIT)
 *   snaps { key }                               → { snaps, left, enabled }   📷 내 사진 질문(사진 없이), 오늘 남은 수, 사진 읽기 켜짐
 *   snap.add { key, image }                     → { snap }   모르는 문제 찍기 → AI가 읽음(하루 5장 SNAP_LIMIT, 못 읽으면 UNREADABLE·세지 않음)
 *   snap { key, id } / snap.hint { key, id }    → { snap }   열기(사진 포함) / 다음 힌트
 *   snap.ask { key, id, text, ink? }            → { snap }   선생님께 질문(글·사진 위 표시 필기)
 *   books { key }                               → { books }  📘 내 반이 쓰는 교재(회독·진행·다시 볼 수)
 *   book { key, id }                            → { book }   번호 칸(이번 회독에 풀 번호, 맞음·틀림, ★, 푼 번호의 정답)
 *   book.step { key, book, op, item?, given?, result?, on? } → { book }
 *        op: mark(정답표 있는 번호는 given, 없으면 result "o"|"x") · clear · star(on) · note(text·reason·ink — 오답노트 메모·틀린 이유·필기) · round(다음 회독 — 다시 볼 것만, 9회독까지)
 *        번호는 item("<묶음>:<번호>"). 개념이 이어진 묶음은 풀이 기록에도 들어가 진단에 반영
 *   logout { key }
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const statusOf = (error: string) =>
  error === "NOT_FOUND"
    ? 404
    : error === "TOO_MANY_TRIES" || error === "PRACTICE_LIMIT" || error === "ASK_LIMIT" || error === "SNAP_LIMIT"
      ? 429
      : error === "AI_NOT_SET"
        ? 503
        : error === "AI_FAILED"
          ? 502
          : 400;

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const off = await moduleOffResponse(request, "learn");
  if (off) return off;
  const action = typeof body.action === "string" ? body.action : "";
  const academy = async () => (await readTenant(currentTenant()))?.brand.name ?? brand.name;

  if (action === "academy") return jsonWithCors(request, { academy: await academy() });
  if (action === "login") {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? "";
    const result = await studentLogin(body.code, ip);
    return result.ok ? jsonWithCors(request, result.value) : bad(request, result.error, statusOf(result.error));
  }
  if (action === "logout") {
    await studentLogout(body.key);
    return jsonWithCors(request, { ok: true });
  }

  const student = await studentFromKey(body.key);
  if (!student) return bad(request, "SIGNED_OUT", 401);
  switch (action) {
    case "home":
      return jsonWithCors(request, {
        academy: await academy(),
        ...(await studentHome(student)),
        attendOpen: await codeOpenFor(student.classId),
        // 학원 공지(동호회 모듈이 켜져 있으면) — 최근 3개, 쓴 사람 없이.
        notices: (await currentTenantConfig()).modules.club ? (await readNotices()).slice(0, 3).map(({ id, text, at }) => ({ id, text, at })) : [],
      });
    case "attend.state":
      return jsonWithCors(request, { open: await codeOpenFor(student.classId) });
    case "attend": {
      const now = Date.now();
      const result = await checkInWithCode(student, body.code, now);
      if (!result.ok) return bad(request, result.error, result.error === "TOO_MANY_TRIES" ? 429 : result.error === "ATTEND_CLOSED" ? 409 : 400);
      await notifyAttendance(result.value.changed, result.value.day, now);
      return jsonWithCors(request, { status: result.value.status, already: result.value.already });
    }
    case "sheet": {
      const result = await openSheet(student, body.id);
      return result.ok ? jsonWithCors(request, result.value) : bad(request, result.error, statusOf(result.error));
    }
    case "hint":
    case "answer": {
      const result = await playStep(student, { sheet: body.sheet, problem: body.problem, given: body.given, ms: body.ms, hint: action === "hint" });
      return result.ok ? jsonWithCors(request, { item: result.value }) : bad(request, result.error, statusOf(result.error));
    }
    case "ask": {
      const result = await addAsk(student, { sheet: body.sheet, problem: body.problem, step: body.step, text: body.text });
      return result.ok ? jsonWithCors(request, { ask: result.value }) : bad(request, result.error, statusOf(result.error));
    }
    case "snaps":
      return jsonWithCors(request, await mySnaps(student));
    case "snap.add":
    case "snap":
    case "snap.hint":
    case "snap.ask": {
      const result =
        action === "snap.add"
          ? await addSnap(student, body.image)
          : action === "snap"
            ? await openSnap(student, body.id)
            : action === "snap.hint"
              ? await snapHint(student, body.id)
              : await askSnap(student, body.id, body.text, body.ink);
      return result.ok ? jsonWithCors(request, { snap: result.value }) : bad(request, result.error, statusOf(result.error));
    }
    case "books":
      return jsonWithCors(request, { books: await myBooks(student) });
    case "book":
    case "book.step": {
      const result =
        action === "book"
          ? await openBook(student, body.id)
          : await bookStep(student, { book: body.book, op: body.op, key: body.item, given: body.given, result: body.result, on: body.on, text: body.text, reason: body.reason, ink: body.ink });
      return result.ok ? jsonWithCors(request, { book: result.value }) : bad(request, result.error, statusOf(result.error));
    }
    case "practice": {
      const result = await makePractice(student);
      return result.ok ? jsonWithCors(request, result.value) : bad(request, result.error, statusOf(result.error));
    }
    default:
      return bad(request, "UNKNOWN_ACTION");
  }
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
