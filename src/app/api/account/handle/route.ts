import { withVault } from "@community/core/server/vaultRoute.ts";
import { OPTIONS, GET as handleGET, POST as handlePOST } from "@community/core/routes/account/handle.ts";

export const dynamic = "force-dynamic";
export const { GET, POST } = withVault({ GET: handleGET, POST: handlePOST });
export { OPTIONS };
