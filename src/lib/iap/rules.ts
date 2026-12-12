/**
 * 앱 안 결제(`iap` 모듈) — 스토어 결제(Google Play 결제·App Store 인앱 결제)를 RevenueCat 하나로 받는다.
 * 저장소·화면·서버가 같이 쓰는 순수 함수만.
 *
 * 왜 따로 있나: 앱(스토어 빌드) 안에서 파는 **디지털 상품**(구독·포인트·기능 잠금 해제)은 스토어 결제가 필수다
 * (Google Play 결제 정책·App Store 심사 3.1.1). 실물·현장 서비스(수강료·회비·예약 이용권)는 회원 결제(`pay` — PG)로.
 *
 * 흐름
 *   앱: RevenueCat SDK(@revenuecat/purchases-capacitor)로 계정 id를 appUserID로 로그인 → 상품 사기(client.ts)
 *   서버: 앱의 말을 믿지 않고 RevenueCat REST API로 그 계정의 권한(entitlement)·한 번 산 것을 직접 읽는다(server/iapStore.ts)
 *   웹훅: RevenueCat이 구매·갱신·환불을 알리면 그 계정의 캐시를 지운다(다음 확인 때 새로 읽음)
 *
 * 테스트 모드: RevenueCat "Test Store" 키(test_…)를 넣으면 스토어 등록 없이 가짜 결제로 끝까지 돈다(돈이 안 나감).
 */

/** RevenueCat GET /v1/subscribers/{id} 응답 중 쓰는 부분. */
export type RcSubscriber = {
  subscriber?: {
    entitlements?: Record<string, { expires_date?: string | null; product_identifier?: string | null; purchase_date?: string | null }>;
    /** 한 번 사는 상품(소모품) — 상품 id → 산 기록. 다 썼는지는 앱이 센다. */
    non_subscriptions?: Record<string, { id?: string; purchase_date?: string; store?: string; is_sandbox?: boolean }[]>;
  };
};

export type Entitlement = {
  /** RevenueCat 권한 id(대시보드에서 만든 이름, 예: "premium"). */
  id: string;
  productId: string;
  /** 끝나는 시각(ms). null = 평생. */
  expiresAt: number | null;
};

export type OneTimePurchase = {
  /** RevenueCat 거래 id — 지급을 한 번만 하는 기준. */
  transactionId: string;
  productId: string;
  purchasedAt: number;
  sandbox: boolean;
};

const time = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};

/** 지금 살아 있는 권한(끝나는 시각이 지났으면 뺌). */
export function activeEntitlements(body: RcSubscriber, now = Date.now()): Entitlement[] {
  const out: Entitlement[] = [];
  for (const [id, e] of Object.entries(body.subscriber?.entitlements ?? {})) {
    if (!e) continue;
    const expiresAt = time(e.expires_date);
    // 끝 시각이 있는데 읽을 수 없는 값이면 살아 있다고 보지 않는다.
    if (e.expires_date && expiresAt === null) continue;
    if (expiresAt !== null && expiresAt <= now) continue;
    out.push({ id, productId: e.product_identifier ?? "", expiresAt });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** 한 번 산 기록 전부(거래 id가 없는 줄은 한 번만 지급할 기준이 없어 뺌). */
export function oneTimePurchases(body: RcSubscriber): OneTimePurchase[] {
  const out: OneTimePurchase[] = [];
  for (const [productId, rows] of Object.entries(body.subscriber?.non_subscriptions ?? {})) {
    for (const row of rows ?? []) {
      if (typeof row?.id !== "string" || !row.id) continue;
      out.push({ transactionId: row.id, productId, purchasedAt: time(row.purchase_date) ?? 0, sandbox: row.is_sandbox === true || row.store === "test_store" });
    }
  }
  return out.sort((a, b) => a.purchasedAt - b.purchasedAt);
}

/** RevenueCat 키가 Test Store 키인가(test_…) — 화면에 "테스트" 표시, 돈이 안 나감. */
export function isTestKey(key: string | undefined | null): boolean {
  return typeof key === "string" && key.trim().startsWith("test_");
}

/** 웹훅 Authorization 헤더 확인(대시보드에 적은 값 그대로, "Bearer " 있어도 됨). 길이가 달라도 시간 차가 덜 나게 끝까지 비교. */
export function webhookAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const got = header.replace(/^Bearer\s+/i, "").trim();
  const want = secret.replace(/^Bearer\s+/i, "").trim();
  if (!want) return false;
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i++) diff |= (got.charCodeAt(i) || 0) ^ want.charCodeAt(i);
  return diff === 0;
}

/** 웹훅 본문에서 계정 id들(app_user_id · original_app_user_id · aliases · TRANSFER의 transferred_from/to). */
export function webhookAccounts(body: unknown): string[] {
  const event = (body as { event?: Record<string, unknown> } | null)?.event;
  if (!event || typeof event !== "object") return [];
  const ids = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && v && !v.startsWith("$RCAnonymousID")) ids.add(v);
  };
  add(event.app_user_id);
  add(event.original_app_user_id);
  for (const key of ["aliases", "transferred_from", "transferred_to"]) {
    const list = event[key];
    if (Array.isArray(list)) list.forEach(add);
  }
  return [...ids].slice(0, 20);
}
