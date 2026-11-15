import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../server/cors.ts";
import { requestAuth } from "../server/request.ts";
import { cleanSubscription, hasSubscription, pushPublicKey, removeSubscription, saveSubscription } from "../server/pushStore.ts";
import { isPushEndpoint } from "../server/webPush.ts";

/**
 * 알림 받기(웹 푸시) — 기기 구독을 지금 가게·계정에 묶는다. 보내기는 앱의 사건(notifyAccounts)과 가게 관리자 화면.
 *
 *   key                          → { ready, publicKey }   로그인 없이. 키가 없으면 ready false(화면에서 줄을 숨김)
 *   subscribe { subscription }   → { on: true }           PushSubscription.toJSON() 그대로
 *   unsubscribe { endpoint }     → { on: false }
 *   status { endpoint }          → { on }                 이 기기가 이 가게·계정에 묶여 있는지
 */
const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

export function pushRoute() {
  return { OPTIONS, POST };

  async function OPTIONS(request: NextRequest) {
    return corsPreflightResponse(request);
  }

  async function POST(request: NextRequest) {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return bad(request, "Invalid JSON");
    }
    const action = body.action;
    if (action === "key") {
      const publicKey = pushPublicKey();
      return jsonWithCors(request, { ready: publicKey !== null, publicKey });
    }
    const auth = requestAuth(request);
    if (!auth) return bad(request, "SIGNED_OUT", 401);
    const me = auth.accountId;

    if (action === "subscribe") {
      if (!pushPublicKey()) return bad(request, "PUSH_NOT_READY", 503);
      const subscription = cleanSubscription(body.subscription);
      if (!subscription) return bad(request, "BAD_SUBSCRIPTION");
      await saveSubscription(me, subscription);
      return jsonWithCors(request, { on: true });
    }
    if (action === "unsubscribe" || action === "status") {
      if (!isPushEndpoint(body.endpoint)) return bad(request, "BAD_ENDPOINT");
      if (action === "unsubscribe") {
        await removeSubscription(me, body.endpoint);
        return jsonWithCors(request, { on: false });
      }
      return jsonWithCors(request, { on: await hasSubscription(me, body.endpoint) });
    }
    return bad(request, "UNKNOWN_ACTION");
  }
}
