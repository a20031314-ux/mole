import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { brand } from "../../../../brand.config";
import { makeWordTests, previewWords, readWordBook, readWordBooks, removeWordBook, saveWordBook } from "@/lib/server/learnWords";
import {
  addClass,
  addConcept,
  batchIds,
  classOverview,
  listSheets,
  makeSheets,
  readSheets,
  removeSheet,
  classReportFor,
  gradeSheet,
  saveMarks,
  studentReportFor,
  addStudents,
  addUnit,
  importProblems,
  learnOutline,
  listProblems,
  moveUnit,
  removeClass,
  removeConcept,
  removeProblem,
  removeStudent,
  removeUnit,
  renameConcept,
  renameUnit,
  resetCode,
  saveProblem,
  updateStudent,
  setSheetHints,
  type LearnResult,
} from "@/lib/server/learnStore";
import { askBoard, makeShare, readReveal, settleAsks, removeShare, saveReveal, shareFor } from "@/lib/server/learnPlay";
import { removeStudentRecords } from "@/lib/server/recordStore";
import { attendAction } from "@/lib/server/attendRoute";
import { readGraphSketch, recognize, removeSnapsOf, settleSnap, snapBoard, snapEnabled } from "@/lib/server/learnSnap";
import { bookBoard, readAnswerKey, readBooks, removeBook, removeBookProgressOf, saveBook } from "@/lib/server/learnBook";

export const dynamic = "force-dynamic";

/**
 * 학습(학원) 관리 — 로그인 + 그 가게 관리자·매니저·강사(src/lib/roles.ts). 화면은 /admin?t=<가게> "학습" 탭.
 * 학생 풀기(입장 코드)는 /api/learn/student, 학부모 리포트(링크)는 /api/learn/share.
 *
 *   outline                                  → LearnOutline   단원·개념(개념별 문제 수)·반·학생
 *   unit.add { name } / unit.rename { id, name } / unit.move { id, by: -1|1 } / unit.remove { id }
 *   concept.add { unit, name } / concept.rename { id, name } / concept.remove { id }   (문제가 남으면 HAS_PROBLEMS)
 *   problems { concept }                     → { problems }   새것부터
 *   problem.save { problem }                 → { problem }    id 있으면 고치기
 *   problem.remove { id }
 *   import { text, dryRun }                  → ImportReport   붙여넣기·CSV. 오류 줄은 건너뜀
 *   class.add { name } / class.remove { id }
 *   students.add { text, classId }           → { students }   줄마다 "이름" 또는 "이름, 반"
 *   student.update { id, name?, classId? } / student.code { id } / student.remove { id }
 *   attend.* — 출석부·수업 출결 번호(src/lib/server/attendRoute.ts, 기록 모듈과 같이 씀)
 *
 *   grade.sheet { classId | "all" | "none", concept, session? }   → { session, students, problems, marks }   채점표(학생 × 문제, 그 회차에 넣은 칸)
 *   grade.save { session?, marks: [{ student, problem, correct: true|false|null, hint?, ms? }] } → { saved, session }   같은 회차·문제는 바꿔 씀
 *   report.student { id }                    → { student, concepts, report }   개념 × 회차 숙달도, 추이, 약점(반 평균), 문장
 *   report.class { classId | "all" | "none" } → { students, concepts, report, summaries }  학생 × 개념 숙달도, 개념별 반 평균, 학생 카드 요약
 *   classes                                  → { classes, concepts }   반 카드(학생 수·채점한 학생·반 평균·가장 낮은 개념), 반 없는 학생은 id "none"
 *   (report.student는 채점 기록 records도 준다 — 문제 번호·본문, 새것부터)
 *
 *   sheet.make { mode: "student"|"each"|"common", student?, classId?, title?, ratio?, count?, now?, seed? } → { sheets }
 *                                            학생 한 명 / 반 학생마다 각자 / 반 공통 한 장. 시험지 이름 = 채점 회차(비우면 오늘 날짜)
 *   sheets { student? , classId? }           → { sheets }   새것부터 30장(문항 목록만)
 *   sheet.get { ids?: [], batch? }           → { academy, sheets }   문제 내용·학생 이름 붙여서(인쇄·채점), academy = 가게 이름(시험지 머리말)
 *   sheet.remove { id }
 *   sheet.hints { id, open }                 → { sheet }    공개 설정이 "강사 허용"일 때 이 시험지 힌트 열기/닫기
 *
 *   reveal / reveal.save { settings }        → { settings } 힌트·해설 공개 설정(solve.ts RevealSettings)
 *   asks { classId | "all" | "none" }        → AskBoard     학생 질문을 문제별로(문제 번호·본문·해설·학생 이름, 처리 안 한 수)
 *   asks.settle { ids, status: "class"|"answered"|"open", reply? } → { changed }   수업에서 다룸 / 답장(글 필수) / 되돌림
 *   snaps { classId | "all" | "none" }     → SnapBoard    📷 사진 질문(선생님께 물은 것 먼저, 사진·읽은 문제·힌트·풀이·정답·학생 이름, 개념별 수)
 *   snaps.settle { id, status: "answered"|"class"|"new", reply?, ink? } → { ok }   답장(글이나 사진 위 필기) / 수업에서 다룸 / 되돌림
 *   photo.read { image }                     → { read }     사진으로 문제 넣기 초안(저장 안 함). AI 키 없으면 503 AI_NOT_SET
 *   graph.read { image }                     → { graph, dropped }  ✏️ 손그림(필기·종이 사진) → 문제 그래프 글(저장 안 함)
 *   ai                                       → { enabled }  사진 읽기를 쓸 수 있는지(ANTHROPIC_API_KEY)
 *   books                                    → { books }    📘 교재(이름·쓰는 반·묶음 번호 범위·개념·정답표)
 *   book.save { book }                       → { book }     id 있으면 고치기. 묶음 { id?, name, from, to, concept }, 정답 { "<묶음>:<번호>": 답 }
 *   book.remove { id }                       → { ok }       학생 회독 기록도 지움
 *   book.board { id, classId | "all" | "none" } → BookBoard 학생마다 회독·진행·다시 볼 번호, 많이 틀린 번호
 *   book.answers { parts, image }            → { read: { answers, newParts, count } }   빠른 정답 사진 → 번호·답(저장 안 함)
 *   words                                    → { books }    📗 단어장 목록(제목·쓰는 반·단원별 단어 수)
 *   word.get { id }                          → { book }     단어장(단원별 단어·뜻·예문)
 *   word.preview { text }                    → { units, errors }   붙여넣기 → 단원·단어, 빈 뜻·예문은 단어 데이터에서(저장 안 함)
 *   word.save { book }                       → { book }     id 있으면 고치기. { title, classIds, units: [{ id?, name, words: [{ w, m }] }] }
 *   word.remove { id }                       → { ok }       그 단어로 만든 문제·문제은행 단원도 지움(풀이 기록은 남음)
 *   word.test { book, units?, types, count, classId, mode, title? } → { sheets, skipped }   단어 시험지(common 반 공통 · each 학생마다 · wrong 틀린 단어만), 보통 시험지로 저장
 *   share.get { student } / share.make { student } / share.remove { student }   → { share: { key, at } | null }   학부모 링크(다시 만들면 옛 링크는 끊김)
 *   (회차를 비우면 오늘 날짜 "11/15")
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

function answer<T>(request: NextRequest, result: LearnResult<T>, wrap: (value: T) => unknown) {
  if (result.ok) return jsonWithCors(request, wrap(result.value));
  return bad(request, result.error, result.error === "NOT_FOUND" ? 404 : result.error === "HAS_PROBLEMS" || result.error === "SAME_NAME" ? 409 : 400);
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
  const off = await moduleOffResponse(request, "learn");
  if (off) return off;
  const tenant = await readTenant(currentTenant());
  if (!tenant || !can(await tenantRole(tenant, auth.accountId), "learn")) return bad(request, "NOT_OWNER", 403);
  const action = typeof body.action === "string" ? body.action : "";
  const ok = { ok: true };

  const attend = await attendAction(request, action, body);
  if (attend) return attend;
  switch (action) {
    case "outline":
      return jsonWithCors(request, await learnOutline());
    case "unit.add":
      return answer(request, await addUnit(body.name), (unit) => ({ unit }));
    case "unit.rename":
      return answer(request, await renameUnit(body.id, body.name), (unit) => ({ unit }));
    case "unit.move":
      return answer(request, await moveUnit(body.id, body.by), (units) => ({ units }));
    case "unit.remove":
      return answer(request, await removeUnit(body.id), () => ok);
    case "concept.add":
      return answer(request, await addConcept(body.unit, body.name), (unit) => ({ unit }));
    case "concept.rename":
      return answer(request, await renameConcept(body.id, body.name), (unit) => ({ unit }));
    case "concept.remove":
      return answer(request, await removeConcept(body.id), () => ok);
    case "problems":
      return jsonWithCors(request, { problems: await listProblems(body.concept) });
    case "problem.save": {
      const problem = body.problem && typeof body.problem === "object" ? (body.problem as Record<string, unknown>) : null;
      if (!problem) return bad(request, "NO_PROBLEM");
      return answer(request, await saveProblem(problem), (saved) => ({ problem: saved }));
    }
    case "problem.remove":
      return answer(request, await removeProblem(body.id), () => ok);
    case "import":
      return answer(request, await importProblems(body.text, body.dryRun !== false), (report) => report);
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
      // 명단은 기록 모듈과 같이 쓴다 — 기록·목표·링크도 같이 지운다.
      const removed = await removeStudent(body.id);
      if (removed.ok) {
        await removeStudentRecords(body.id as string);
        await removeSnapsOf(body.id as string);
        await removeBookProgressOf(body.id as string);
      }
      return answer(request, removed, () => ok);
    }
    case "grade.sheet":
      return jsonWithCors(request, await gradeSheet(body.classId, body.concept, body.session));
    case "grade.save":
      return answer(request, await saveMarks(body.session, body.marks), (result) => result);
    case "report.student":
      return answer(request, await studentReportFor(body.id), (result) => result);
    case "report.class":
      return jsonWithCors(request, await classReportFor(body.classId));
    case "classes":
      return jsonWithCors(request, await classOverview());
    case "sheet.make":
      return answer(request, await makeSheets(body), (sheets) => ({ sheets }));
    case "sheets":
      return jsonWithCors(request, { sheets: await listSheets({ student: body.student, classId: body.classId }) });
    case "sheet.get":
      return jsonWithCors(request, { academy: tenant.brand.name ?? brand.name, sheets: await readSheets(body.batch !== undefined ? await batchIds(body.batch) : body.ids) });
    case "sheet.remove":
      return answer(request, await removeSheet(body.id), () => ok);
    case "sheet.hints":
      return answer(request, await setSheetHints(body.id, body.open), (sheet) => ({ sheet }));
    case "reveal":
      return jsonWithCors(request, { settings: await readReveal() });
    case "reveal.save":
      return jsonWithCors(request, { settings: await saveReveal(body.settings) });
    case "asks":
      return jsonWithCors(request, await askBoard(body.classId));
    case "asks.settle":
      return answer(request, await settleAsks(body.ids, body.status, body.reply), (result) => result);
    case "snaps":
      return jsonWithCors(request, await snapBoard(body.classId));
    case "snaps.settle":
      return answer(request, await settleSnap(body.id, body.status, body.reply, Date.now(), body.ink), () => ok);
    case "ai":
      return jsonWithCors(request, { enabled: await snapEnabled() });
    case "graph.read": {
      const result = await readGraphSketch(body.image);
      if (!result.ok) return bad(request, result.error, result.error === "AI_NOT_SET" ? 503 : result.error === "SNAP_LIMIT" ? 429 : result.error === "AI_FAILED" ? 502 : 400);
      return jsonWithCors(request, result.value);
    }
    case "photo.read": {
      const result = await recognize(body.image);
      if (!result.ok) return bad(request, result.error, result.error === "AI_NOT_SET" ? 503 : result.error === "SNAP_LIMIT" ? 429 : result.error === "AI_FAILED" ? 502 : 400);
      return jsonWithCors(request, { read: result.value });
    }
    case "books":
      return jsonWithCors(request, { books: await readBooks() });
    case "book.save":
      return answer(request, await saveBook(body.book), (book) => ({ book }));
    case "book.remove":
      return answer(request, await removeBook(body.id), () => ok);
    case "book.board":
      return answer(request, await bookBoard(body.id, body.classId), (board) => board);
    case "book.answers": {
      const result = await readAnswerKey(body.parts, body.image);
      if (!result.ok) return bad(request, result.error, result.error === "AI_NOT_SET" ? 503 : result.error === "SNAP_LIMIT" ? 429 : result.error === "AI_FAILED" ? 502 : 400);
      return jsonWithCors(request, { read: result.value });
    }
    case "words":
      return jsonWithCors(request, { books: await readWordBooks() });
    case "word.get": {
      const book = await readWordBook(body.id);
      return book ? jsonWithCors(request, { book }) : bad(request, "NOT_FOUND", 404);
    }
    case "word.preview":
      return jsonWithCors(request, previewWords(body.text));
    case "word.save":
      return answer(request, await saveWordBook(body.book), (book) => ({ book }));
    case "word.remove":
      return answer(request, await removeWordBook(body.id), () => ok);
    case "word.test":
      return answer(request, await makeWordTests(body), (made) => made);
    case "share.get":
      return jsonWithCors(request, { share: await shareFor(body.student) });
    case "share.make":
      return answer(request, await makeShare(body.student), (share) => ({ share }));
    case "share.remove":
      await removeShare(body.student);
      return jsonWithCors(request, { share: null });
    default:
      return bad(request, "UNKNOWN_ACTION");
  }
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
