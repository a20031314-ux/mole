/**
 * 앱 쪽에서 "지금 어느 가게(테넌트)인가".
 *
 * 1) 주소의 `?t=<가게>` — 가게 주소를 링크로 나눠 줄 때(도메인 없이 시작하는 방식)
 * 2) 빌드 때 정한 `NEXT_PUBLIC_TENANT` — 가게 전용 스토어 앱(Capacitor)
 * 3) 둘 다 없으면 null — 서버가 서브도메인이나 기본 가게(main)로 정한다
 *
 * 서버로 갈 때는 헤더 x-tenant(tenantHeaders), `<img src>`처럼 헤더를 못 싣는 주소는 쿼리 t(withTenantQuery).
 * 서버 쪽 정의는 server/tenant.ts(같은 이름·같은 규칙).
 */

const TENANT_HEADER = "x-tenant";
const TENANT_QUERY = "t";
const isTenantId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/.test(value);

export function clientTenant(): string | null {
  if (typeof window !== "undefined") {
    const fromUrl = new URLSearchParams(window.location.search).get(TENANT_QUERY)?.trim().toLowerCase();
    if (isTenantId(fromUrl)) return fromUrl;
  }
  const fromBuild = process.env.NEXT_PUBLIC_TENANT?.trim().toLowerCase();
  return isTenantId(fromBuild) ? fromBuild : null;
}

export function tenantHeaders(): Record<string, string> {
  const tenant = clientTenant();
  return tenant ? { [TENANT_HEADER]: tenant } : {};
}

/** 주소에 `t=<가게>`를 붙인다(가게가 정해져 있을 때만). */
export function withTenantQuery(url: string): string {
  const tenant = clientTenant();
  if (!tenant) return url;
  return `${url}${url.includes("?") ? "&" : "?"}${TENANT_QUERY}=${encodeURIComponent(tenant)}`;
}
