import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { recordParentReport } from "@/lib/server/recordStore";
import { brand } from "../../../../../brand.config";

export const dynamic = "force-dynamic";

/**
 * 기록 학부모 리포트 — 로그인 없이 링크 열쇠로. 화면은 /record/report?t=<가게>&k=<열쇠>.
 *
 *   report { key } → { place, name, className, events, sessions, summaries, classAverages, score, standardName, note, sentence }
 *   링크가 없거나 끊겼으면 404 NOT_FOUND. 다른 학생 이름·기준표 원본은 보내지 않는다.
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
  const off = await moduleOffResponse(request, "record");
  if (off) return off;
  if (body.action !== "report") return jsonWithCors(request, { error: "UNKNOWN_ACTION" }, { status: 400 });
  const report = await recordParentReport(body.key);
  if (!report) return jsonWithCors(request, { error: "NOT_FOUND" }, { status: 404 });
  const place = (await readTenant(currentTenant()))?.brand.name ?? brand.name;
  return jsonWithCors(request, { place, ...report });
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
