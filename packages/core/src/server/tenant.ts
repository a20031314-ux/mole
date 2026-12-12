import { AsyncLocalStorage } from "node:async_hooks";

/**
 * 테넌트(가게) — 한 서버·한 저장소 안에서 고객사마다 데이터를 나눈다.
 *
 * - 계정·로그인·본인인증·차단·이용 정지는 서비스 전체에 하나(키 그대로).
 * - 가게마다 따로인 것(TENANT_SCOPED: 데이팅·모임·1:1 메시지·단체방·신고·동호회·학습·알림·기록·예약·회원 결제·직원 역할·대회·공동창업 프로젝트·가상 사용자·크레딧)은 저장 키 앞에 `t:<가게>:`가 붙는다.
 * - 기본 가게(`main`)는 아무것도 붙이지 않는다 — 지금까지 쌓인 데이터를 옮기지 않고 그대로 쓴다.
 *
 * 요청마다 어느 가게인지는 라우트를 감싼 withTenant(server/tenantRoute.ts)가 정하고,
 * 저장소(kv.ts)는 currentTenant()를 읽어 키를 고친다. 그래서 각 저장소 코드는 가게를 몰라도 된다.
 */

export const DEFAULT_TENANT = "main";

/** 앱 → 서버 요청에 가게를 싣는 헤더. `<img src>`처럼 헤더를 못 싣는 곳은 쿼리 `t`. */
export const TENANT_HEADER = "x-tenant";
export const TENANT_QUERY = "t";

/** 가게 id: 영문 소문자·숫자·하이픈 2~32자, 처음과 끝은 영문·숫자. 주소(서브도메인)에 그대로 쓴다. */
export function isTenantId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/.test(value);
}

/** 가게마다 나뉘는 저장 키의 이름공간(키의 첫 칸). 여기 없는 것은 서비스 전체에 하나. */
const TENANT_SCOPED = new Set(["dating", "meet", "dm", "grp", "tban", "club", "learn", "push", "record", "book", "pay", "role", "comp", "venture", "ideas", "agents", "credit"]);
/** 이름공간은 전체지만 이 키만 가게마다 — 신고함은 가게 관리자가 자기 가게 것만 본다. */
const TENANT_SCOPED_KEYS = new Set(["social:v1:reports"]);

const storage = new AsyncLocalStorage<string>();

/** 지금 요청의 가게. 요청 밖(테스트·예약 작업)이면 기본 가게. */
export function currentTenant(): string {
  return storage.getStore() ?? DEFAULT_TENANT;
}

/** fn을 그 가게 안에서 돌린다. 안에서 부르는 저장소는 모두 그 가게 키를 쓴다. */
export function runWithTenant<T>(tenant: string, fn: () => T): T {
  if (!isTenantId(tenant)) throw new Error(`bad tenant id: ${tenant}`);
  return storage.run(tenant, fn);
}

export function isTenantScopedKey(key: string): boolean {
  if (TENANT_SCOPED_KEYS.has(key)) return true;
  const namespace = key.slice(0, key.indexOf(":"));
  return TENANT_SCOPED.has(namespace);
}

/** 저장 키 → 실제 키. 기본 가게, 이미 붙은 키(`t:`), 전체 키는 그대로. */
export function scopeKey(key: string, tenant = currentTenant()): string {
  if (tenant === DEFAULT_TENANT || key.startsWith("t:") || !isTenantScopedKey(key)) return key;
  return `t:${tenant}:${key}`;
}

/**
 * 요청이 말하는 가게: 헤더 x-tenant → 쿼리 t → 서브도메인(`<가게>.TENANT_ROOT_DOMAIN`) → 기본.
 * 있다고 말하기만 한 것 — 실제로 있는 가게인지는 withTenant가 저장소에서 확인한다.
 */
export function tenantFromRequest(request: { headers: Headers; url: string }): string | null {
  const fromHeader = request.headers.get(TENANT_HEADER)?.trim().toLowerCase();
  if (fromHeader) return isTenantId(fromHeader) ? fromHeader : null;
  let url: URL | null = null;
  try {
    url = new URL(request.url);
  } catch {
    url = null;
  }
  const fromQuery = url?.searchParams.get(TENANT_QUERY)?.trim().toLowerCase();
  if (fromQuery) return isTenantId(fromQuery) ? fromQuery : null;
  const root = process.env.TENANT_ROOT_DOMAIN?.trim().toLowerCase().replace(/^\.+/, "");
  const host = (request.headers.get("host") ?? url?.host ?? "").toLowerCase().replace(/:\d+$/, "");
  if (root && host.endsWith(`.${root}`)) {
    const sub = host.slice(0, -(root.length + 1));
    if (isTenantId(sub) && sub !== "www") return sub;
  }
  return DEFAULT_TENANT;
}
