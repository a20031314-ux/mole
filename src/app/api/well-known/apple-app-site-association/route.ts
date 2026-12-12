import { brand } from "../../../../../brand.config";

/**
 * /.well-known/apple-app-site-association(next.config.ts rewrites) — iOS 앱이 이 사이트의 패스키를 쓰게 하는 연결 증명.
 * APPLE_TEAM_ID(Apple Developer → Membership의 Team ID) + brand.appId. 없으면 빈 목록.
 */
export const dynamic = "force-dynamic";

export function GET() {
  const team = (process.env.APPLE_TEAM_ID ?? "").trim();
  const apps = /^[A-Z0-9]{10}$/.test(team) ? [`${team}.${brand.appId}`] : [];
  return Response.json({ webcredentials: { apps } }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
