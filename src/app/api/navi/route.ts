import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { isOpsRequest } from "@community/core/server/opsAuth.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { adminTabsFor } from "@/lib/adminTabs";
import { buildPlaces, type Access } from "@/lib/navi/places";
import { NAVI_AI_COST, walletOfAccount, type NaviAi } from "@/lib/navi/credits";
import { askNavi, naviAiReady, naviCredits, type SubjectInfo } from "@/lib/server/naviAsk";
import type { NaviActionInfo } from "@/lib/navi/actions";
import { currentTenantConfig } from "@/lib/server/tenantConfig";
import structure from "../../../../public/structure.json";

export const dynamic = "force-dynamic";

/**
 * 이동식 에이전트 채팅(모듈 navi) — 화면 어디서나 떠 있는 말풍선. 지도는 lib/navi/places.ts.
 *
 *   map                                → { access, ai }   이 사람이 열 수 있는 곳(앱 화면·관리자 탭·운영자 화면)과 AI 값·남은 크레딧
 *   ask { question, here?, hints?, actions?, subject?, today? }  → { answer, places, action?, left }   AI(Haiku)에게 자리·동작 고르기 — 부르기 전에 깎음(NAVI_AI_COST), 실패하면 돌려줌
 *                                        hints = 자리 id → 도움말 소제목(화면이 public/help에서 읽은 것, 지도에 있는 자리만 씀)
 *
 * 비서 동작: actions는 화면이 가진 동작(lib/navi/actions.ts — id·이름·설명·값 이름, 30개까지), subject는 지금 대상(lib/navi/context.ts — 종류·이름·칸).
 * AI는 그중 하나를 { id, args }로 고를 뿐이고, 실행은 화면이 그 기능의 API로 한다(권한은 그 API가 다시 봄).
 *
 * 권한: 앱 화면 = 켠 모듈의 화면, 관리자 탭 = 내 역할로 볼 수 있는 탭(lib/roles.ts), 운영자 = 헤더 x-ops-key가 맞을 때(운영자 화면에서 넣은 키 — 같은 탭이면 앱·관리자 화면의 말풍선도 싣는다).
 * 운영자 화면(x-ops-key)에서는 모듈이 꺼져 있어도 쓴다. 지갑 = 사람(user-<계정>), 계정 없이 운영자 키만이면 ops.
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

async function accessOf(request: NextRequest, accountId: string | null): Promise<Access> {
  const config = await currentTenantConfig();
  const screens = (structure.screens ?? []).filter((s) => !s.feature || config.modules[s.feature]).map((s) => s.id);
  const role = accountId ? await tenantRole(await readTenant(currentTenant()), accountId) : null;
  const admin = role ? adminTabsFor(role, config.modules, config.kind).map((t) => t.id) : [];
  return { screens, admin, ops: isOpsRequest(request) };
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** 화면이 보낸 동작 목록 — 글만, 짧게, 30개까지(모델에 보내는 글이라 길이만 막는다). */
function cleanActions(value: unknown): NaviActionInfo[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 30).flatMap((raw): NaviActionInfo[] => {
    const a = raw as Record<string, unknown>;
    const id = clip(a.id, 40);
    if (!/^[a-z][a-z0-9._-]*$/.test(id)) return [];
    const params: Record<string, string> = {};
    if (a.params && typeof a.params === "object") for (const [k, v] of Object.entries(a.params as Record<string, unknown>).slice(0, 8)) if (/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(k)) params[k] = clip(v, 120);
    return [{ id, label: clip(a.label, 40), describe: clip(a.describe, 200), params, needs: a.needs ? clip(a.needs, 20) : null }];
  });
}

function cleanSubject(value: unknown): SubjectInfo | null {
  if (!value || typeof value !== "object") return null;
  const s = value as Record<string, unknown>;
  const kind = clip(s.kind, 20);
  if (!kind) return null;
  const targets = Array.isArray(s.targets) ? s.targets.map((t) => clip(t, 30)).filter(Boolean).slice(0, 20) : [];
  return { kind, label: clip(s.label, 60), section: s.section ? clip(s.section, 30) : null, targets };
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
    const result = await askNavi(wallet, question, places, here, hints, { actions: cleanActions(body.actions), subject: cleanSubject(body.subject), today: typeof body.today === "string" ? body.today.slice(0, 40) : undefined });
    if (!result.ok) return jsonWithCors(request, { error: result.error, left: result.left }, { status: result.error === "CREDITS_SHORT" ? 402 : result.error === "NAVI_AI_OFF" ? 409 : 502 });
    return jsonWithCors(request, { answer: result.answer, places: result.places, action: result.action ?? null, left: result.left });
  }

  return bad(request, "UNKNOWN_ACTION");
}

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
