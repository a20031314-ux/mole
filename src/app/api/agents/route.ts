import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { agentStatus, disableAgents, draftPersonas, enableAgents, draftScript, generatePool, saveAmbient, savePersonas, saveScript, startScript, stopAgents } from "@/lib/server/agents";

/**
 * 데모 가상 사용자 설정(`agents` 모듈) — 가게 주인만(roles.ts "agents"). 규칙은 lib/agents/rules.ts, 실행은 lib/server/agents.ts.
 * 움직이는 조건은 모듈 켬 + 데모 가게(운영자가 /api/ops update demo: true). 둘 중 하나라도 아니면 저장은 되고 움직이지는 않는다.
 *
 * 기본(화면): enable { count } 하나 — 이름만 있는 AI 사용자 N명(1~100)이 사람 글·댓글에 반응. disable로 끔. 나머지는 고급.
 *
 * POST { action }
 *   enable { count }             → { status }  N명으로 맞추고 켬(글당 반응 인원도 N에 맞춤)
 *   disable                      → { status }  끔(사람·계정·쓴 글은 그대로)
 *   status                       → { status }  켜짐 여부·키·게시판·페르소나·대본·진행·줄·오늘 쓴 수
 *   personas.save { personas }   → { status }  최대 100명 { key, nickname, tags, tone } — 만든 계정은 이름도 고침
 *   personas.generate { count, interests[] } → { status }  N명 바로 만들어 뒤에 붙임(AI 없음 — 이름·소개·관심·말투 조합, 기본 50)
 *   personas.draft { count }     → { personas } AI 초안(앱 이름·설명으로 10명씩, 저장 안 함)
 *   ambient.save { ambient }     → { status }  평소 활동 { postsPerDay ≤60, reactsPerPost ≤12, commentsPerPost ≤4 }
 *   script.save { script }       → { status }  대본 줄[](after 분·persona·kind post/comment/reply/react·ref·on·to·text·board)
 *   script.draft                 → { script }  AI 초안(저장한 페르소나로, 저장 안 함)
 *   start                        → { status }  대본을 처음부터(가상 계정도 이때 만듦)
 *   stop                         → { status }  대본 진행·반응 줄 비움(설정·계정·쓴 글은 그대로)
 */

export const dynamic = "force-dynamic";

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "agents");
  if (off) return off;
  const tenant = await readTenant(currentTenant());
  if (!tenant || !can(await tenantRole(tenant, auth.accountId), "agents")) return bad(request, "NOT_OWNER", 403);
  const now = Date.now();
  const status = async () => jsonWithCors(request, { status: await agentStatus(now) });
  const after = async (result: { ok: true } | { ok: false; error: string }) => (result.ok ? status() : bad(request, result.error, result.error.startsWith("IDEAS_AI") ? 503 : 400));

  switch (body.action) {
    case "status":
      return status();
    case "enable":
      return after(await enableAgents(body.count));
    case "disable":
      await disableAgents();
      return status();
    case "personas.save":
      return after(await savePersonas(body.personas));
    case "personas.generate":
      return after(await generatePool(body.count, body.interests));
    case "ambient.save":
      await saveAmbient(body.ambient);
      return status();
    case "personas.draft": {
      const result = await draftPersonas(body.count);
      return result.ok ? jsonWithCors(request, { personas: result.value }) : after(result);
    }
    case "script.save":
      return after(await saveScript(body.script));
    case "script.draft": {
      const result = await draftScript();
      return result.ok ? jsonWithCors(request, { script: result.value }) : after(result);
    }
    case "start":
      return after(await startScript(now));
    case "stop":
      await stopAgents();
      return status();
    default:
      return bad(request, "UNKNOWN_ACTION");
  }
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
