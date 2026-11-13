import type { NextRequest } from "next/server";
import { jsonWithCors } from "@community/core/server/cors.ts";
import type { ModuleId } from "../modules.ts";
import { currentTenantConfig } from "./tenantConfig.ts";

/** 그 모듈이 꺼진 가게면 403 MODULE_OFF 응답, 켜져 있으면 null(withTenant 안에서 부른다). */
export async function moduleOffResponse(request: NextRequest, id: ModuleId): Promise<Response | null> {
  const config = await currentTenantConfig();
  return config.modules[id] ? null : jsonWithCors(request, { error: "MODULE_OFF", module: id }, { status: 403 });
}
