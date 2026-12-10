import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { applyVault } from "@community/core/server/keyVault.ts";
import { DEFAULT_TENANT, isTenantId, runWithTenant, tenantFromRequest } from "@community/core/server/tenant.ts";
import { tenantIsOpen } from "@community/core/server/tenantStore.ts";
import { currentTenantConfig, type PublicTenantConfig } from "./tenantConfig.ts";

/**
 * 웹 공개 페이지(/w…)가 서버에서 가게를 정하고 그 안에서 읽는다.
 * 가게는 API와 같은 순서(쿼리 t → 서브도메인 → 기본). 가게 하나만 쓰는 배포는 기본 대신 `NEXT_PUBLIC_TENANT`
 * (화면 쪽과 같은 값 — 그 배포의 `/`·`/w`가 그 가게). 없는·멈춘 가게거나 아이디어 모듈이 꺼져 있으면 404.
 * `tq`는 링크에 다시 붙일 t(쿼리로 들어왔을 때만 — 서브도메인이면 빈 값). `tenant`는 정해진 가게 id(그림 주소처럼 늘 붙여야 할 때).
 */
export async function inWebTenant<T>(
  search: Record<string, string | string[] | undefined>,
  read: (ctx: { config: PublicTenantConfig; tq: string; tenant: string }) => Promise<T>,
): Promise<T> {
  await applyVault();
  const t = typeof search.t === "string" ? search.t.trim().toLowerCase() : "";
  const found = tenantFromRequest({ headers: await headers(), url: `http://local/${t ? `?t=${encodeURIComponent(t)}` : ""}` });
  const only = process.env.NEXT_PUBLIC_TENANT?.trim().toLowerCase();
  const tenant = found === DEFAULT_TENANT && only && isTenantId(only) ? only : found;
  if (!tenant || !(await tenantIsOpen(tenant))) notFound();
  return runWithTenant(tenant, async () => {
    const config = await currentTenantConfig();
    if (!config.modules.ideas) notFound();
    return read({ config, tq: t, tenant });
  });
}

/** 같은 가게로 이어지는 주소(t가 쿼리로 왔으면 붙인다). */
export function tenantHref(path: string, tq: string, extra: Record<string, string> = {}): string {
  const q = new URLSearchParams({ ...(tq ? { t: tq } : {}), ...extra }).toString();
  return q ? `${path}?${q}` : path;
}

/** "방금 · n분 전 · n시간 전 · n일 전". */
export function ago(at: number, now: number): string {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}
