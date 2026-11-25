import { withVault } from "@community/core/server/vaultRoute.ts";
import { OPTIONS, GET as handleGET } from "@community/core/routes/account/config.ts";

export const dynamic = "force-dynamic";
/** 키 시트로 넣은 키(core/server/keyVault.ts)를 읽게 감쌈. */
export const { GET } = withVault({ GET: handleGET });
export { OPTIONS };
