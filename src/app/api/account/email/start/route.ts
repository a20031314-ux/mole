import { withVault } from "@community/core/server/vaultRoute.ts";
import { OPTIONS, POST as handlePOST } from "@community/core/routes/account/email/start.ts";

export const dynamic = "force-dynamic";
/** 키 시트로 넣은 키(core/server/keyVault.ts)를 읽게 감쌈. */
export const { POST } = withVault({ POST: handlePOST });
export { OPTIONS };
