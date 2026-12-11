import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";
import { currentTenant } from "@community/core/server/tenant.ts";
import { decodeIcon, readTenantIcon } from "@community/core/server/tenantStore.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { ICON_SIZES, iconInitial } from "@/lib/install";
import { logoFor } from "@/lib/brandLogo";
import { currentTenantConfig } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";

/**
 * 가게 아이콘(홈 화면 앱 아이콘). 로그인 없이.
 *
 *   GET /api/tenant/icon?t=<가게>&s=192|512|180&v=<버전>   → 이미지
 *
 * 가게 관리자가 올린 아이콘이 있으면 그것(크기는 브라우저가 맞춘다),
 * 없고 앱 로고(brand.config.ts logo)가 있으면 그 PNG로 보내고(이름을 바꾼 가게는 빼고),
 * 그것도 없으면 가게 색 바탕에 영문 첫 글자(또는 동그라미)를 그린 기본 아이콘. v는 캐시를 새로 받게 하는 버전일 뿐.
 */
const SIZES = new Set<number>([...ICON_SIZES, 180]);

async function handleGET(request: NextRequest) {
  const asked = Number(new URL(request.url).searchParams.get("s"));
  const size = SIZES.has(asked) ? asked : 512;
  const cache = { "cache-control": "public, max-age=86400" };

  const uploaded = await readTenantIcon(currentTenant());
  const decoded = uploaded ? decodeIcon(uploaded) : null;
  if (decoded) return new Response(Buffer.from(decoded.bytes), { headers: { "content-type": decoded.type, ...cache } });

  const config = await currentTenantConfig();
  const logo = logoFor(config.name);
  if (logo) return new Response(null, { status: 302, headers: { location: new URL(`${logo.icon}-${size}.png`, request.url).toString(), ...cache } });

  const background = config.colors.night ?? config.themeColor;
  const accent = config.colors.marigold ?? "#ffffff";
  const initial = iconInitial(config.name);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background }}>
        {initial ? (
          <div style={{ display: "flex", fontSize: size * 0.5, fontWeight: 700, color: accent, lineHeight: 1 }}>{initial}</div>
        ) : (
          <div style={{ display: "flex", width: size * 0.36, height: size * 0.36, borderRadius: size, background: accent }} />
        )}
      </div>
    ),
    { width: size, height: size, headers: cache },
  );
}

export const { GET } = withTenant({ GET: handleGET });
