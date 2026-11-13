import { withTenant } from "@community/core/server/tenantRoute.ts";
import { socialRoute } from "@community/core/routes/social.ts";
import { hooks } from "@/lib/server/hooks";

export const dynamic = "force-dynamic";
export const { OPTIONS, POST } = withTenant(socialRoute(hooks));
