import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_TENANT, runWithTenant } from "@community/core/server/tenant.ts";
import { listTenants } from "@community/core/server/tenantStore.ts";
import { sendDueHeldNow } from "@/lib/server/notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 미룬 알림 보내기(가용 시간 타임라인 — 개인·집중 시간에 온 알림, 회의 시작 알림). 예약 작업이 부른다.
 * Vercel이 `Authorization: Bearer $CRON_SECRET`을 붙여 보낸다 — CRON_SECRET이 없으면 아무도 못 부른다.
 * 예약 작업이 없어도 아이디어 요청·다른 알림 때 1분에 한 번 보낸다(lib/server/notify.ts flushHeldLater).
 * Vercel Hobby는 하루 한 번 예약만 되므로 vercel.json에는 넣지 않았다 — Pro면 5분마다(cron "매 5분")로 더한다.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  const tenants = [DEFAULT_TENANT, ...(await listTenants(500)).map((t) => t.id).filter((id) => id !== DEFAULT_TENANT)];
  let sent = 0;
  for (const id of tenants) sent += await runWithTenant(id, () => sendDueHeldNow());
  return NextResponse.json({ tenants: tenants.length, sent });
}
