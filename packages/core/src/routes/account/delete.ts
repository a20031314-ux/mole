import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest } from "../../server/accountRequest.ts";
import { deleteAccount } from "../../server/accountStore.ts";
import type { CommunityHooks } from "../../hooks.ts";


/**
 * 계정 삭제: 계정·이메일/Google 연결·프로필·사진을 지운다.
 * 학습 기록은 계정 없이 이 기기의 익명 id에 남는다(로그인 전과 같음).
 *
 * POST → { ok: true }
 */
export function accountDeleteRoute(hooks: CommunityHooks = {}) {
  return { OPTIONS, POST };

async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

async function POST(request: NextRequest) {
  const found = await accountFromRequest(request);
  if ("response" in found) return found.response;
  await deleteAccount(found.account, hooks.onAccountDelete);
  return jsonWithCors(request, { ok: true });
}
}
