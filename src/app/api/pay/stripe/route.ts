import { NextRequest } from "next/server";
import { payKeysFor } from "@community/core/server/memberPay.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { handleStripeWebhook } from "@/lib/server/payStore";

export const dynamic = "force-dynamic";

/**
 * Stripe 웹훅(회원 결제 `pay` 모듈) — 가게 주인이 Stripe 대시보드 → 웹훅에 이 주소를 넣는다:
 *   https://<서버>/api/pay/stripe?t=<가게>   (기본 가게면 ?t= 없이)
 *   이벤트: checkout.session.completed, checkout.session.async_payment_succeeded
 * 서명 비밀 값(whsec_…)은 운영자 화면 가게 "돈" 칸에 넣는다. 로그인 없음 — 서명으로 확인.
 * 본문은 서명 확인 때문에 고치지 않은 글 그대로 읽는다.
 */
async function handlePOST(request: NextRequest) {
  const payload = await request.text();
  const keys = await payKeysFor(currentTenant());
  const result = await handleStripeWebhook(payload, request.headers.get("stripe-signature"), keys);
  return Response.json(result.body, { status: result.status });
}

export const { POST } = withTenant({ POST: handlePOST });
