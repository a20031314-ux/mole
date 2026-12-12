import { NextRequest } from "next/server";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { webhookAccounts, webhookAuthorized } from "@/lib/iap/rules";
import { forgetEntitlements } from "@/lib/server/iapStore";
import { currentTenant } from "@community/core/server/tenant.ts";
import { rcEntry } from "@/lib/ideas/moleRevenue";
import { recordRevenue } from "@/lib/server/moleRevenueStore";

export const dynamic = "force-dynamic";

/**
 * RevenueCat 웹훅(앱 안 결제 `iap` 모듈) — RevenueCat 대시보드 → Integrations → Webhooks에
 *   주소: https://<서버>/api/iap/webhook
 *   Authorization 헤더: 환경 변수 IAP_REVENUECAT_WEBHOOK_AUTH와 같은 값
 * 을 넣는다. 구매·갱신·취소·환불·계정 옮김이 오면 그 계정의 권한 캐시를 지운다 — 권한은 늘 REST API로 다시 읽으니
 * 권한에는 본문의 내용(금액·상품)을 믿지 않는다. 본문의 금액은 mole 매출 자동 집계에만 쓴다(이 가게가 프로젝트에 이어져 있을 때,
 * lib/ideas/moleRevenue.ts rcEntry — 같은 이벤트 id는 한 번만). 로그인 없음.
 */
async function handlePOST(request: NextRequest) {
  if (!webhookAuthorized(request.headers.get("authorization"), process.env.IAP_REVENUECAT_WEBHOOK_AUTH)) {
    return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  await forgetEntitlements(webhookAccounts(body));
  await recordRevenue(currentTenant(), rcEntry(body, Date.now()));
  return Response.json({ ok: true });
}

export const { POST } = withTenant({ POST: handlePOST });
