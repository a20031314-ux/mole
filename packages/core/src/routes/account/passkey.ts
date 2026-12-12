import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest, authDisabled, loginResponse, readJsonBody } from "../../server/accountRequest.ts";
import { toPublic } from "../../server/accountStore.ts";
import {
  deletePasskey,
  listPasskeys,
  loginOptions,
  loginWithPasskey,
  registerPasskey,
  registrationOptions,
  type PasskeyContext,
} from "../../server/passkeyStore.ts";
import { clientIp } from "../../server/clientIp.ts";

/**
 * 패스키(지문·얼굴·패턴·PIN). 한 주소에 동작(action)으로 나눈다.
 *
 * 로그인 전
 *   { action: "login-options" }                 → { challengeId, options }
 *   { action: "login", challengeId, response }  → { token, account, created:false } | PASSKEY_EXPIRED · PASSKEY_UNKNOWN · PASSKEY_INVALID
 * 로그인 뒤
 *   { action: "register-options" }              → { options } | TOO_MANY
 *   { action: "register", response }            → { account, passkeys }
 *   { action: "list" }                          → { passkeys }
 *   { action: "delete", id }                    → { account, passkeys }
 */
export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

function contextOf(request: NextRequest): PasskeyContext {
  return {
    host: request.nextUrl.hostname,
    origin: request.headers.get("origin"),
    userAgent: request.headers.get("user-agent") ?? "",
    ip: clientIp(request),
  };
}

export async function POST(request: NextRequest) {
  const disabled = authDisabled(request);
  if (disabled) return disabled;
  const body = await readJsonBody<{ action?: unknown; challengeId?: unknown; response?: unknown; id?: unknown }>(request, 40_000);
  const context = contextOf(request);
  const fail = (error: string, status = 400) => jsonWithCors(request, { error }, { status });

  if (body?.action === "login-options") {
    const result = await loginOptions(context);
    if ("error" in result) return fail(result.error, 429);
    return jsonWithCors(request, result);
  }
  if (body?.action === "login") {
    if (!body.response || typeof body.response !== "object" || typeof body.challengeId !== "string") return fail("PASSKEY_INVALID");
    const result = await loginWithPasskey(body.challengeId, body.response as never, context);
    if ("error" in result) return fail(result.error, 401);
    return loginResponse(request, result.account, false);
  }

  const found = await accountFromRequest(request);
  if ("response" in found) return found.response;
  const account = found.account;

  if (body?.action === "register-options") {
    const options = await registrationOptions(account, context);
    if ("error" in options) return fail(options.error, 409);
    return jsonWithCors(request, { options });
  }
  if (body?.action === "register") {
    if (!body.response || typeof body.response !== "object") return fail("PASSKEY_INVALID");
    const result = await registerPasskey(account, body.response as never, context);
    if ("error" in result) return fail(result.error);
    return jsonWithCors(request, { account: await toPublic(result.account), passkeys: result.passkeys });
  }
  if (body?.action === "list") {
    return jsonWithCors(request, { passkeys: await listPasskeys(account.id) });
  }
  if (body?.action === "delete" && typeof body.id === "string") {
    const result = await deletePasskey(account, body.id);
    return jsonWithCors(request, { account: await toPublic(result.account), passkeys: result.passkeys });
  }
  return fail("BAD_ACTION");
}
