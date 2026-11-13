import { accountDeleteRoute } from "@community/core/routes/account/delete.ts";
import { hooks } from "@/lib/server/hooks";

export const dynamic = "force-dynamic";
export const { OPTIONS, POST } = accountDeleteRoute(hooks);
