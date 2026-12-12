import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { claimPurchases, entitlementsOf, iapConfigured, iapTestMode } from "@/lib/server/iapStore";

export const dynamic = "force-dynamic";

/**
 * 앱 안 결제(`iap` 모듈) — 스토어 결제를 RevenueCat으로 확인. 로그인 필요(계정 id = RevenueCat appUserID).
 * 웹훅은 ./webhook/route.ts.
 *
 *   status → { configured, test, entitlements: [{ id, productId, expiresAt }] | null }   null = 지금 알 수 없음(키 없음·RevenueCat 장애)
 *   claim  → { configured, test, purchases: [{ transactionId, productId, purchasedAt, sandbox }] | null }
 *            아직 지급 안 한 한 번 산 것(거래마다 한 번만 나옴) — 앱 쪽 모듈이 받아서 포인트·이용권 등을 넣는다.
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
  const auth = requestAuth(request);
  if (!auth) return jsonWithCors(request, { error: "SIGNED_OUT" }, { status: 401 });
  const off = await moduleOffResponse(request, "iap");
  if (off) return off;
  const base = { configured: iapConfigured(), test: iapTestMode() };
  if (body.action === "status") return jsonWithCors(request, { ...base, entitlements: await entitlementsOf(auth.accountId) });
  if (body.action === "claim") return jsonWithCors(request, { ...base, purchases: await claimPurchases(auth.accountId) });
  return jsonWithCors(request, { error: "UNKNOWN_ACTION" }, { status: 400 });
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
