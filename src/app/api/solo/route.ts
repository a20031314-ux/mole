import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { deployedService, serviceOf } from "../../../services";
import { soloBook } from "@/lib/server/soloBook";

export const dynamic = "force-dynamic";

/**
 * 혼자 쓰기 서비스(`src/services.ts`) — 로그인한 계정의 개인 공간에서 모듈을 돌린다. 가게(withTenant)를 타지 않는다.
 * body: { service, action, … }. 서비스 하나만 내는 배포(NEXT_PUBLIC_SERVICE)는 그 서비스만 받는다.
 * exam-book 동작은 `src/lib/server/soloBook.ts` 머리 주석.
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const STATUS: Record<string, number> = { NOT_FOUND: 404, SOLO_LIMIT: 429, SOLO_BUSY: 429, SNAP_LIMIT: 429, AI_NOT_SET: 503, AI_FAILED: 502 };

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON" }, { status: 400 });
  }
  const auth = requestAuth(request);
  if (!auth) return jsonWithCors(request, { error: "SIGNED_OUT" }, { status: 401 });
  const service = serviceOf(body.service);
  const only = deployedService();
  if (!service || (only && only.id !== service.id)) return jsonWithCors(request, { error: "NO_SERVICE" }, { status: 404 });
  const action = typeof body.action === "string" ? body.action : "";
  const result = await soloBook(service, auth.accountId, action, body);
  if (!result.ok) return jsonWithCors(request, { error: result.error }, { status: STATUS[result.error] ?? 400 });
  return jsonWithCors(request, result.value);
}

export { handleOPTIONS as OPTIONS, handlePOST as POST };
