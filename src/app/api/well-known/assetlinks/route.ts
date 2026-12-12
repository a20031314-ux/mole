import { androidCertFingerprints } from "@community/core/server/passkeyStore.ts";
import { brand } from "../../../../../brand.config";

/**
 * /.well-known/assetlinks.json(next.config.ts rewrites) — 안드로이드 앱이 이 사이트의 패스키를 쓰게 하는 연결 증명.
 * 앱 id는 brand.appId, 서명 인증서 지문은 ANDROID_CERT_SHA256(Play Console → 앱 무결성 → 앱 서명 키의 SHA-256, 쉼표로 여러 개).
 * 지문이 없으면 빈 목록.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const fingerprints = androidCertFingerprints();
  const body = fingerprints.length
    ? [
        {
          relation: ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
          target: { namespace: "android_app", package_name: brand.appId, sha256_cert_fingerprints: fingerprints },
        },
      ]
    : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
