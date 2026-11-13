import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { currentTenantConfig } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";

/**
 * 지금 가게의 화면 설정(로그인 없이) — 이름·설명·첫 화면 문구·색·켠 모듈.
 *
 *   GET → { tenant: PublicTenantConfig }   (lib/server/tenantConfig.ts)
 *
 * 없는 가게·멈춘 가게는 withTenant가 404 TENANT_NOT_FOUND.
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

async function handleGET(request: NextRequest) {
  return jsonWithCors(request, { tenant: await currentTenantConfig() });
}

export const { OPTIONS, GET } = withTenant({ OPTIONS: handleOPTIONS, GET: handleGET });
