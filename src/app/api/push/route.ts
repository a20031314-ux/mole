import { pushRoute } from "@community/core/routes/push.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";

export const dynamic = "force-dynamic";
export const { OPTIONS, POST } = withTenant(pushRoute());
