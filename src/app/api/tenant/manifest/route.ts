import { NextRequest } from "next/server";
import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { buildManifest } from "@/lib/install";
import { currentTenantConfig } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";

/**
 * 홈 화면 설치 설정(웹 앱 manifest) — 가게 이름·색·시작 주소·아이콘. 로그인 없이.
 *
 *   GET /api/tenant/manifest?t=<가게>   → application/manifest+json
 *
 * 주소에 ?t=로 온 가게는 시작 주소에도 ?t=를 붙인다(서브도메인으로 온 가게는 그대로 "/").
 * 화면이 <link rel="manifest">를 이 주소로 건다(lib/tenant/client.ts).
 */
async function handleGET(request: NextRequest) {
  const id = currentTenant();
  const viaQuery = new URL(request.url).searchParams.has("t") && id !== DEFAULT_TENANT;
  const manifest = buildManifest(await currentTenantConfig(), viaQuery ? id : null);
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}

export const { GET } = withTenant({ GET: handleGET });
