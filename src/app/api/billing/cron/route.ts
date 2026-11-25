import { NextRequest, NextResponse } from "next/server";
import { chargeDueTenants } from "@community/core/server/billing.ts";
import { applyVault } from "@community/core/server/keyVault.ts";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * 매일 Vercel 크론(vercel.json)이 부른다: 결제일이 된 가게의 월 이용료를 빌링키로 결제(core/server/billing.ts).
 * Vercel이 `Authorization: Bearer $CRON_SECRET`을 붙여 보낸다 — CRON_SECRET이 없으면 아무도 못 부른다.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  await applyVault(); // 키 시트로 넣은 PORTONE_API_SECRET 등
  const results = await chargeDueTenants();
  console.log("[billing-cron]", results);
  return NextResponse.json({ results });
}
