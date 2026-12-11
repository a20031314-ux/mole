import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { isOpsRequest } from "@community/core/server/opsAuth.ts";
import { DEFAULT_TENANT, currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { adminTabsFor } from "@/lib/adminTabs";
import { buildPlaces, type Access } from "@/lib/navi/places";
import { NAVI_AI_COST, walletOfAccount, type NaviAi } from "@/lib/navi/credits";
import { askNavi, naviAiReady, naviCredits } from "@/lib/server/naviAsk";
import { currentTenantConfig } from "@/lib/server/tenantConfig";
import structure from "../../../../public/structure.json";

export const dynamic = "force-dynamic";

/**
 * 이동식 에이전트 채팅(모듈 navi) — 화면 어디서나 떠 있는 말풍선. 지도는 lib/navi/places.ts.
 *
 *   map                                → { access, ai }   이 사람이 열 수 있는 곳(앱 화면·관리자 탭·운영자 화면)과 AI 값·남은 크레딧
 *   ask { question, here?, hints? }    → { answer, places, left }   AI(Haiku)에게 자리 고르기 — 부르기 전에 깎음(NAVI_AI_COST), 실패하면 돌려줌
 *                                        hints = 자리 id → 도움말 소제목(화면이 public/help에서 읽은 것, 지도에 있는 자리만 씀)
 *
 * 권한: 앱 화면 = 켠 모듈의 화면, 관리자 탭 = 내 역할로 볼 수 있는 탭(lib/roles.ts), 운영자 = 헤더 x-ops-key가 맞거나 기본 가게 주인.
 * 운영자 화면(x-ops-key)에서는 모듈이 꺼져 있어도 쓴다. 지갑 = 사람(user-<계정>), 계정 없이 운영자 키만이면 ops.
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

async function accessOf(request: NextRequest, accountId: string | null): Promise<Access> {
  const config = await currentTenantConfig();
  const screens = (structure.screens ?? []).filter((s) => !s.feature || config.modules[s.feature]).map((s) => s.id);
  const tenantId = currentTenant();
  const role = accountId ? await tenantRole(await readTenant(tenantId), accountId) : null;
  const admin = role ? adminTabsFor(role, config.modules, config.kind).map((t) => t.id) : [];
  const ops = isOpsRequest(request) || (tenantId === DEFAULT_TENANT && role === "owner");
  return { screens, admin, ops };
}

async function handlePOST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const auth = requestAuth(request);
  const opsCaller = isOpsRequest(request);
  const config = await currentTenantConfig();
  if (!config.modules.navi && !opsCaller) return bad(request, "MODULE_OFF", 403);
  if (!auth && !opsCaller) return bad(request, "SIGNED_OUT", 401);
  const wallet = auth ? walletOfAccount(auth.accountId) : "ops";
  const access = await accessOf(request, auth?.accountId ?? null);

  if (body.action === "map") {
    const ai: NaviAi = { ready: naviAiReady(), cost: NAVI_AI_COST, left: await naviCredits(wallet) };
    return jsonWithCors(request, { access, ai });
  }

  if (body.action === "ask") {
    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question) return bad(request, "EMPTY_TEXT");
    const places = buildPlaces(structure, access);
    const here = typeof body.here === "string" ? body.here.slice(0, 60) : null;
    const ids = new Set(places.map((p) => p.id));
    const hints: Record<string, string[]> = {};
    if (body.hints && typeof body.hints === "object") {
      for (const [id, list] of Object.entries(body.hints as Record<string, unknown>)) {
        if (ids.has(id) && Array.isArray(list)) hints[id] = list.filter((t): t is string => typeof t === "string").map((t) => t.slice(0, 40)).slice(0, 12);
      }
    }
    const result = await askNavi(wallet, question, places, here, hints);
    if (!result.ok) return jsonWithCors(request, { error: result.error, left: result.left }, { status: result.error === "CREDITS_SHORT" ? 402 : result.error === "NAVI_AI_OFF" ? 409 : 502 });
    return jsonWithCors(request, { answer: result.answer, places: result.places, left: result.left });
  }

  return bad(request, "UNKNOWN_ACTION");
}

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
