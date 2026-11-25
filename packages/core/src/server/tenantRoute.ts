import type { NextRequest } from "next/server";
import { jsonWithCors } from "./cors.ts";
import { requestAuth } from "./request.ts";
import { runWithTenant, tenantFromRequest } from "./tenant.ts";
import { noteTenantMember, tenantIsOpen } from "./tenantStore.ts";
import { applyVault } from "./keyVault.ts";

type Handler = (request: NextRequest, context?: unknown) => Promise<Response> | Response;

/**
 * 라우트 함수들을 가게(테넌트) 안에서 돌게 감싼다. 앱 라우트 파일에서:
 *
 *   export const { OPTIONS, POST } = withTenant(dmRoute(hooks));
 *
 * - 가게는 헤더 x-tenant → 쿼리 t → 서브도메인 → 기본(main) 순서로 정한다(tenant.ts).
 * - 없는 가게·멈춘 가게면 404 TENANT_NOT_FOUND. 모양이 틀리면 400 BAD_TENANT.
 * - OPTIONS(사전 요청)는 가게를 따지지 않는다.
 * - 로그인한 요청이면 "이 계정이 이 가게를 쓴다"를 남긴다 — 계정 삭제 때 가게마다 정리하려고.
 * - 키 시트로 넣은 키(server/keyVault.ts)를 먼저 process.env에 얹는다.
 */
export function withTenant<T extends Record<string, Handler>>(handlers: T): T {
  const wrapped = {} as Record<string, Handler>;
  for (const [method, handler] of Object.entries(handlers)) {
    if (method === "OPTIONS") {
      wrapped[method] = handler;
      continue;
    }
    wrapped[method] = async (request: NextRequest, context?: unknown) => {
      await applyVault();
      const tenant = tenantFromRequest(request);
      if (!tenant) return jsonWithCors(request, { error: "BAD_TENANT" }, { status: 400 });
      if (!(await tenantIsOpen(tenant))) return jsonWithCors(request, { error: "TENANT_NOT_FOUND" }, { status: 404 });
      const auth = requestAuth(request);
      if (auth) await noteTenantMember(auth.accountId, tenant);
      return runWithTenant(tenant, () => handler(request, context));
    };
  }
  return wrapped as T;
}
