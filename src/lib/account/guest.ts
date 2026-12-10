import { apiUrl } from "@community/core/apiBase.ts";
import { saveSession } from "@community/core/account/session.ts";
import type { LoginResult } from "@community/core/account/shared.ts";

/** 손님 모드(로그인 끔): 이 기기의 손님 계정을 만들어 세션에 넣는다(서버 /api/account/guest, lib/server/guest.ts). */
export async function guestSignIn(): Promise<void> {
  const response = await fetch(apiUrl("/api/account/guest"), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const body = (await response.json().catch(() => ({}))) as Partial<LoginResult> & { error?: string };
  if (!response.ok || !body.token || !body.account) throw new Error(body.error ?? `HTTP ${response.status}`);
  saveSession(body.token, body.account);
}
