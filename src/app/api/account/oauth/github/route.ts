import { withVault } from "@community/core/server/vaultRoute.ts";
import { oauthCallback } from "@community/core/routes/account/oauthCallback.ts";

/** github 로그인 콜백 — 콘솔에 <사이트>/api/account/oauth/github 로 등록. */
export const dynamic = "force-dynamic";
export const { GET, POST } = withVault(oauthCallback("github"));
