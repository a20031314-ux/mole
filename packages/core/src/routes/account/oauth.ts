import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest, authDisabled, loginResponse, readJsonBody } from "../../server/accountRequest.ts";
import { readAccount, toPublic, unlinkProvider } from "../../server/accountStore.ts";
import { requestUserId } from "../../server/request.ts";
import { oauthEnabled, startOAuth, takeTicket } from "../../server/oauthLogin.ts";
import { isOAuthProvider } from "../../account/shared.ts";

/**
 * 바깥 로그인(Apple·카카오·GitHub) — 흐름은 server/oauthLogin.ts.
 *
 *   { action: "start", provider, link?, back? } → { url } (link면 로그인 필요: 지금 계정에 잇기)
 *   { action: "finish", ticket }                → { token, account, created } | TICKET_EXPIRED
 *   { action: "unlink", provider }(로그인)      → { account }
 */
export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function POST(request: NextRequest) {
  const disabled = authDisabled(request);
  if (disabled) return disabled;
  const body = await readJsonBody<{ action?: unknown; provider?: unknown; link?: unknown; back?: unknown; ticket?: unknown }>(request, 2_000);

  if (body?.action === "finish") {
    const ticket = await takeTicket(body.ticket);
    const account = ticket ? await readAccount(ticket.accountId) : null;
    if (!ticket || !account) return jsonWithCors(request, { error: "TICKET_EXPIRED" }, { status: 401 });
    return loginResponse(request, account, ticket.created);
  }

  const provider = body?.provider;
  if (!isOAuthProvider(provider)) return jsonWithCors(request, { error: "BAD_PROVIDER" }, { status: 400 });

  if (body?.action === "start") {
    if (!oauthEnabled(provider)) return jsonWithCors(request, { error: "OAUTH_DISABLED" }, { status: 503 });
    let linkAccountId: string | null = null;
    if (body.link === true) {
      const found = await accountFromRequest(request);
      if ("response" in found) return found.response;
      linkAccountId = found.account.id;
    }
    const url = await startOAuth(provider, request.nextUrl.origin, {
      linkAccountId,
      dataUserId: requestUserId(request),
      back: typeof body.back === "string" ? body.back : "/",
    });
    return jsonWithCors(request, { url });
  }

  if (body?.action === "unlink") {
    const found = await accountFromRequest(request);
    if ("response" in found) return found.response;
    return jsonWithCors(request, { account: await toPublic(await unlinkProvider(found.account, provider)) });
  }
  return jsonWithCors(request, { error: "BAD_ACTION" }, { status: 400 });
}
