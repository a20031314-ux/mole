import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { authConfigured } from "../../server/authToken.ts";
import { googleClientIds } from "../../server/googleIdToken.ts";
import { emailConfigured } from "../../server/emailSender.ts";
import { enabledProviders } from "../../server/oauthLogin.ts";
import type { AuthConfig } from "../../account/shared.ts";


/**
 * 어떤 로그인을 보여 줄지. 앱은 설정된 것만 버튼으로 띄운다 — 환경 변수를
 * 넣으면 앱을 다시 빌드하지 않아도 버튼이 생긴다.
 *
 * GET → { googleClientId: string | null, email: boolean, password: boolean, passkey: boolean, oauth: ("apple"|"kakao"|"github")[] }
 */
export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function GET(request: NextRequest) {
  const on = authConfigured();
  const body: AuthConfig = {
    googleClientId: on ? (googleClientIds()[0] ?? null) : null,
    email: on && emailConfigured(),
    password: on,
    passkey: on,
    oauth: on ? enabledProviders() : [],
  };
  return jsonWithCors(request, body);
}
