import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { cleanSubscription, hasSubscription, pushPublicKey, removeSubscription, saveSubscription } from "@community/core/server/pushStore.ts";
import { isPushEndpoint } from "@community/core/server/webPush.ts";
import { parentPushId, recordParentReport, studentOfShare } from "@/lib/server/recordStore";
import { brand } from "../../../../../brand.config";

export const dynamic = "force-dynamic";

/**
 * 기록 학부모 리포트 — 로그인 없이 링크 열쇠로. 화면은 /record/report?t=<가게>&k=<열쇠>.
 *
 *   report { key } → { place, name, className, events, sessions, summaries, classAverages, score, standardName, note, sentence }
 *   링크가 없거나 끊겼으면 404 NOT_FOUND. 다른 학생 이름·기준표 원본은 보내지 않는다.
 *
 *   보호자 알림(출석) — 이 기기를 그 학생 보호자 알림에 묶는다(키는 /api/push key):
 *   push.on { key, subscription } → { on: true } / push.off { key, endpoint } → { on: false } / push.status { key, endpoint } → { on }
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
  const bad = (error: string, status = 400) => jsonWithCors(request, { error }, { status });
  if (typeof body.action === "string" && body.action.startsWith("push.")) {
    const student = await studentOfShare(body.key);
    if (!student) return bad("NOT_FOUND", 404);
    const id = parentPushId(student);
    if (body.action === "push.on") {
      if (!pushPublicKey()) return bad("PUSH_NOT_READY", 503);
      const subscription = cleanSubscription(body.subscription);
      if (!subscription) return bad("BAD_SUBSCRIPTION");
      await saveSubscription(id, subscription);
      return jsonWithCors(request, { on: true });
    }
    if (!isPushEndpoint(body.endpoint)) return bad("BAD_ENDPOINT");
    if (body.action === "push.off") {
      await removeSubscription(id, body.endpoint);
      return jsonWithCors(request, { on: false });
    }
    if (body.action === "push.status") return jsonWithCors(request, { on: await hasSubscription(id, body.endpoint) });
    return bad("UNKNOWN_ACTION");
  }
  if (body.action !== "report") return bad("UNKNOWN_ACTION");
  const report = await recordParentReport(body.key);
  if (!report) return jsonWithCors(request, { error: "NOT_FOUND" }, { status: 404 });
  const place = (await readTenant(currentTenant()))?.brand.name ?? brand.name;
  return jsonWithCors(request, { place, ...report });
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
