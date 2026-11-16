import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { publicComp } from "@/lib/server/compStore";
import { brand } from "../../../../../brand.config";

export const dynamic = "force-dynamic";

/**
 * 대회 공개 보기 — 로그인 없이 링크 열쇠로. 화면은 /comp?t=<가게>&k=<열쇠>.
 *
 *   view { key } → { place, comp }   참가자 이름·소속, 조, 경기·결과. 링크가 없거나 끊겼으면 404 NOT_FOUND
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON" }, { status: 400 });
  }
  const off = await moduleOffResponse(request, "comp");
  if (off) return off;
  if (body.action !== "view") return jsonWithCors(request, { error: "UNKNOWN_ACTION" }, { status: 400 });
  const comp = await publicComp(body.key);
  if (!comp) return jsonWithCors(request, { error: "NOT_FOUND" }, { status: 404 });
  const place = (await readTenant(currentTenant()))?.brand.name ?? brand.name;
  return jsonWithCors(request, { place, comp });
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
