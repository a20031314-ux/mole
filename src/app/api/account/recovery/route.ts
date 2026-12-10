import { withVault } from "@community/core/server/vaultRoute.ts";
import { OPTIONS, POST as handlePOST } from "@community/core/routes/account/recovery.ts";

export const dynamic = "force-dynamic";
export const { POST } = withVault({ POST: handlePOST });
export { OPTIONS };
