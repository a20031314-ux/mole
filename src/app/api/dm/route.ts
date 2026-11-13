import { withTenant } from "@community/core/server/tenantRoute.ts";
import { dmRoute } from "@community/core/routes/dm.ts";
import { hooks } from "@/lib/server/hooks";

export const dynamic = "force-dynamic";
export const { OPTIONS, POST } = withTenant(dmRoute(hooks));
