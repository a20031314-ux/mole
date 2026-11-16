import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { parentReport, studentOfLearnShare } from "@/lib/server/learnPlay";
import { parentPushAction } from "@/lib/server/parentPush";
import { brand } from "../../../../../brand.config";

export const dynamic = "force-dynamic";

/**
 * 학부모 리포트 — 로그인 없이 링크 열쇠로. 화면은 /learn/report?t=<가게>&k=<열쇠>.
 *
 *   report { key } → { academy, name, className, concepts, report, scores, attendance }   문제 본문·답은 없음, 이번 달 출석
 *   push.on / push.off / push.status — 출석 알림(src/lib/server/parentPush.ts, 기록 학부모 링크와 같은 보호자 알림)
 *   링크가 없거나 끊겼으면 404 NOT_FOUND.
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
  const off = await moduleOffResponse(request, "learn");
  if (off) return off;
  if (typeof body.action === "string" && body.action.startsWith("push.")) return parentPushAction(request, body, await studentOfLearnShare(body.key));
  if (body.action !== "report") return jsonWithCors(request, { error: "UNKNOWN_ACTION" }, { status: 400 });
  const report = await parentReport(body.key);
  if (!report) return jsonWithCors(request, { error: "NOT_FOUND" }, { status: 404 });
  const academy = (await readTenant(currentTenant()))?.brand.name ?? brand.name;
  return jsonWithCors(request, { academy, ...report });
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
