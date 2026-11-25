import type { NextRequest } from "next/server";
import { applyVault } from "./keyVault.ts";

type Handler = (request: NextRequest, context?: unknown) => Promise<Response> | Response;

/**
 * 가게를 타지 않는 라우트(로그인·본인인증·예약 작업·운영자)도 키 시트로 넣은 키를 읽게 감싼다.
 * withTenant로 감싼 라우트는 따로 감쌀 필요 없다(withTenant가 같은 일을 함).
 *
 *   export const { OPTIONS, POST } = withVault({ OPTIONS, POST });
 */
export function withVault<T extends Record<string, Handler>>(handlers: T): T {
  const wrapped = {} as Record<string, Handler>;
  for (const [method, handler] of Object.entries(handlers)) {
    wrapped[method] =
      method === "OPTIONS"
        ? handler
        : async (request: NextRequest, context?: unknown) => {
            await applyVault();
            return handler(request, context);
          };
  }
  return wrapped as T;
}
