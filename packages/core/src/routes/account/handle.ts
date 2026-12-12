import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest, readJsonBody } from "../../server/accountRequest.ts";
import { handleOwner, readAccount, readPhoto, setHandle, suggestHandles, toPublic } from "../../server/accountStore.ts";
import { isReservedHandle, normalizeHandle } from "../../account/shared.ts";

/**
 * 프로필 아이디(@핸들).
 *
 * GET ?h=<핸들>          → { handle, available, suggestions } — 정하기 화면의 "사용 가능" 표시
 * GET ?h=<핸들>&card=1   → { card: { id, handle, nickname, bio, photo } } | 404 — 프로필 주소 /@핸들
 * POST { handle }(로그인) → { account } | { error: HANDLE_INVALID | HANDLE_TAKEN }
 */
export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function GET(request: NextRequest) {
  const handle = normalizeHandle(request.nextUrl.searchParams.get("h"));
  if (request.nextUrl.searchParams.get("card")) {
    const owner = handle ? await handleOwner(handle) : null;
    const account = owner ? await readAccount(owner) : null;
    if (!account || account.handle !== handle || account.profile.hidden) return jsonWithCors(request, { error: "NOT_FOUND" }, { status: 404 });
    return jsonWithCors(request, {
      card: {
        id: account.id,
        handle,
        nickname: account.profile.nickname,
        bio: account.profile.bio,
        photo: account.profile.hasPhoto ? await readPhoto(account.id) : null,
      },
    });
  }
  if (!handle || isReservedHandle(handle)) return jsonWithCors(request, { handle: null, available: false, suggestions: [] });
  const owner = await handleOwner(handle);
  return jsonWithCors(request, { handle, available: !owner, suggestions: owner ? await suggestHandles(handle) : [] });
}

export async function POST(request: NextRequest) {
  const found = await accountFromRequest(request);
  if ("response" in found) return found.response;
  const body = await readJsonBody<{ handle?: unknown }>(request, 1_000);
  const handle = normalizeHandle(body?.handle);
  if (!handle) return jsonWithCors(request, { error: "HANDLE_INVALID" }, { status: 400 });
  const result = await setHandle(found.account, handle);
  if ("error" in result) {
    return jsonWithCors(request, { error: result.error }, { status: result.error === "STORE_FAILED" ? 503 : 409 });
  }
  return jsonWithCors(request, { account: await toPublic(result.account) });
}
