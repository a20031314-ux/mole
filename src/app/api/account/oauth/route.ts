import { withVault } from "@community/core/server/vaultRoute.ts";
import { OPTIONS, POST as handlePOST } from "@community/core/routes/account/oauth.ts";

export const dynamic = "force-dynamic";
/** 키 시트로 넣은 키(APPLE_CLIENT_ID·KAKAO_REST_API_KEY·GITHUB_*)를 읽게 감쌈. */
export const { POST } = withVault({ POST: handlePOST });
export { OPTIONS };
