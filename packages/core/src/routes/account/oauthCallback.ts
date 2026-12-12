import { NextRequest, NextResponse } from "next/server";
import { findOrCreateAccount, linkProvider, readAccount } from "../../server/accountStore.ts";
import {
  appleName,
  callbackUrl,
  createTicket,
  githubIdentity,
  kakaoIdentity,
  oauthEnabled,
  takeOAuthState,
  verifyAppleIdToken,
  type OAuthIdentity,
  type OAuthState,
} from "../../server/oauthLogin.ts";
import { authConfigured } from "../../server/authToken.ts";
import type { OAuthProvider } from "../../account/shared.ts";

/**
 * 바깥 로그인 콜백: /api/account/oauth/<apple|kakao|github>
 * Apple은 form POST(code·id_token·state·user), 카카오·GitHub은 GET(?code&state).
 * 끝나면 사이트로 돌려보낸다: 로그인 → <back>?login_ticket=… · 잇기 → <back>?linked=<곳> · 실패 → <back>?login_error=<코드>
 */
function back(request: NextRequest, path: string, params: Record<string, string>): NextResponse {
  const url = new URL(path, request.nextUrl.origin);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  // 303: Apple의 form POST 뒤에도 GET으로 연다.
  return NextResponse.redirect(url, 303);
}

async function finish(request: NextRequest, provider: OAuthProvider, state: OAuthState, identity: OAuthIdentity | null) {
  if (!identity) return back(request, state.back, { login_error: "OAUTH_FAILED" });
  if (state.linkAccountId) {
    const account = await readAccount(state.linkAccountId);
    if (!account) return back(request, state.back, { login_error: "SIGNED_OUT" });
    const linked = await linkProvider(account, provider, identity.sub, identity.label);
    if ("error" in linked) return back(request, state.back, { login_error: linked.error });
    return back(request, state.back, { linked: provider });
  }
  const { account, created } = await findOrCreateAccount({ kind: provider, ...identity }, state.dataUserId);
  return back(request, state.back, { login_ticket: await createTicket(account.id, created) });
}

export function oauthCallback(provider: OAuthProvider) {
  async function handle(request: NextRequest, fields: URLSearchParams | FormData) {
    if (!authConfigured() || !oauthEnabled(provider)) return back(request, "/", { login_error: "OAUTH_DISABLED" });
    const state = await takeOAuthState(fields.get("state"), provider);
    if (!state) return back(request, "/", { login_error: "OAUTH_EXPIRED" });
    if (fields.get("error")) return back(request, state.back, { login_error: "OAUTH_CANCELLED" });
    const code = fields.get("code");
    const redirectUri = callbackUrl(request.nextUrl.origin, provider);
    let identity: OAuthIdentity | null = null;
    if (provider === "apple") {
      const apple = await verifyAppleIdToken(fields.get("id_token"), state.nonce);
      if (apple) {
        const name = appleName(fields.get("user"));
        identity = { sub: apple.sub, email: apple.email, name, label: apple.email ?? name ?? "" };
      }
    } else if (typeof code === "string" && code.length < 2000) {
      identity = provider === "kakao" ? await kakaoIdentity(code, redirectUri) : await githubIdentity(code, redirectUri);
    }
    return finish(request, provider, state, identity);
  }

  return {
    GET: (request: NextRequest) => handle(request, request.nextUrl.searchParams),
    POST: async (request: NextRequest) => {
      const form = await request.formData().catch(() => new FormData());
      return handle(request, form);
    },
  };
}
