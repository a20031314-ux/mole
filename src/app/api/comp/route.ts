import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import type { CompResult } from "@/lib/comp/rules";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readClasses, readStudents } from "@/lib/server/learnStore";
import {
  addRosterPlayers,
  createComp,
  drawComp,
  listComps,
  readComp,
  removeComp,
  resetComp,
  saveResult,
  setCompShare,
  setPlayers,
  startKnockout,
  undoKnockout,
  updateComp,
} from "@/lib/server/compStore";

export const dynamic = "force-dynamic";

/**
 * 대회 관리 — 로그인 + 그 가게 관리자·매니저·코치(src/lib/roles.ts "comp"). 화면은 /admin?t=<가게> "대회" 탭. 공개 보기는 /api/comp/view.
 * 바꾸는 동작은 화면이 본 rev를 같이 보낸다 — 그새 누가 바꿨으면 409 STALE(다시 읽기).
 *
 *   list                                   → { comps: CompSummary[], roster: { classes, counts } }   명단 반(학습·기록 모듈 명단, 반마다 학생 수)
 *   get { id }                             → { comp }
 *   create { name, day?, format, groupCount?, advance? } → { comp }
 *   update { id, rev, name?, day?, format?, groupCount?, advance? } → { comp }   방식·조 수·본선 순위는 편성 전에만
 *   players.set { id, rev, text }          → { comp }   "이름, 소속" 줄마다, 순서 = 시드(편성 전에만)
 *   players.roster { id, rev, classIds }   → { comp }   명단 반 학생을 뒤에 붙임(소속 = 반 이름, "none" = 반 없음)
 *   draw { id, rev, mode: "order"|"shuffle" } → { comp }   조·대진 만들기(결과가 있으면 DRAW_LOCKED)
 *   reset { id, rev }                      → { comp }   편성·결과 모두 지우기(참가자는 그대로)
 *   result { id, rev, match, sa, sb, winner? } → { comp }   점수 둘 다 null이면 지우기. 토너먼트 동점은 winner 필요(NEED_WINNER)
 *   knockout.start / knockout.undo { id, rev } → { comp }   조별이 다 끝나면 본선, 본선 결과가 없으면 되돌리기
 *   share { id, on: boolean }              → { comp }   공개 링크 새로 만들기(옛 링크 끊김)·끊기
 *   remove { id }
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const STATUS: Record<string, number> = { NOT_FOUND: 404, STALE: 409, DRAW_LOCKED: 409, NEXT_PLAYED: 409, KO_STARTED: 409 };

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON" }, { status: 400 });
  }
  const bad = (error: string, status = 400) => jsonWithCors(request, { error }, { status });
  const auth = requestAuth(request);
  if (!auth) return bad("SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "comp");
  if (off) return off;
  const tenant = await readTenant(currentTenant());
  if (!tenant || !can(await tenantRole(tenant, auth.accountId), "comp")) return bad("NOT_OWNER", 403);
  const answer = <T,>(result: CompResult<T>) => (result.ok ? jsonWithCors(request, { comp: result.value }) : bad(result.error, STATUS[result.error] ?? 400));
  const { id, rev } = body;

  switch (body.action) {
    case "list": {
      const [comps, classes, students] = await Promise.all([listComps(), readClasses(), readStudents()]);
      const counts: Record<string, number> = {};
      for (const s of students) counts[s.classId ?? "none"] = (counts[s.classId ?? "none"] ?? 0) + 1;
      return jsonWithCors(request, { comps, roster: { classes, counts } });
    }
    case "get": {
      const comp = await readComp(id);
      return comp ? jsonWithCors(request, { comp }) : bad("NOT_FOUND", 404);
    }
    case "create":
      return answer(await createComp(body));
    case "update":
      return answer(await updateComp(id, rev, body));
    case "players.set":
      return answer(await setPlayers(id, rev, body.text));
    case "players.roster":
      return answer(await addRosterPlayers(id, rev, body.classIds));
    case "draw":
      return answer(await drawComp(id, rev, body.mode));
    case "reset":
      return answer(await resetComp(id, rev));
    case "result":
      return answer(await saveResult(id, rev, body.match, body.sa ?? null, body.sb ?? null, body.winner));
    case "knockout.start":
      return answer(await startKnockout(id, rev));
    case "knockout.undo":
      return answer(await undoKnockout(id, rev));
    case "share":
      return answer(await setCompShare(id, body.on === true));
    case "remove": {
      const result = await removeComp(id);
      return result.ok ? jsonWithCors(request, { ok: true }) : bad(result.error, STATUS[result.error] ?? 400);
    }
    default:
      return bad("UNKNOWN_ACTION");
  }
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
