import type { NextRequest } from "next/server";
import { jsonWithCors } from "@community/core/server/cors.ts";
import { cleanSubscription, hasSubscription, pushPublicKey, removeSubscription, saveSubscription } from "@community/core/server/pushStore.ts";
import { isPushEndpoint } from "@community/core/server/webPush.ts";
import { parentPushId } from "./recordStore.ts";

/**
 * 학부모 링크 화면의 "출석 알림" — 기록(/api/record/share)·학습(/api/learn/share) 학부모 링크가 같이 쓴다.
 * 이 기기를 그 학생 보호자 알림(가짜 계정 rparent:<학생>)에 묶는다. 학생은 부르는 쪽이 링크 열쇠로 찾아 넘긴다.
 *
 *   push.on { key, subscription } → { on: true } / push.off { key, endpoint } → { on: false } / push.status { key, endpoint } → { on }
 */
export async function parentPushAction(request: NextRequest, body: Record<string, unknown>, student: string | null): Promise<Response> {
  const bad = (error: string, status = 400) => jsonWithCors(request, { error }, { status });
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
