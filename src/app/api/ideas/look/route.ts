import { NextRequest, NextResponse } from "next/server";
import { corsPreflightResponse } from "@community/core/server/cors.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readLookImage } from "@/lib/server/ideasStore";

/**
 * 카드 그림: GET /api/ideas/look?t=<가게>&c=<카드>&v=<버전> → 그림 파일.
 * 로그인 없이(웹 공개 페이지·앱 목록이 <img>로 부른다). 버전마다 주소가 달라 오래 캐시한다.
 */
async function handleGET(request: NextRequest) {
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const card = request.nextUrl.searchParams.get("c") ?? "";
  const version = request.nextUrl.searchParams.get("v") ?? "";
  const dataUrl = /^[0-9a-f]{8,40}$/.test(card) ? await readLookImage(card, version) : null;
  const match = dataUrl ? /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl) : null;
  if (!match) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(match[2], "base64"), {
    headers: {
      "content-type": match[1],
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
    },
  });
}

export const { GET } = withTenant({ GET: handleGET });

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}
