import { kvDelete, kvGetJson, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { activeEntitlements, isTestKey, oneTimePurchases, type Entitlement, type OneTimePurchase, type RcSubscriber } from "../iap/rules.ts";

/**
 * 앱 안 결제(`iap` 모듈) 서버 — RevenueCat REST API로 계정의 권한·한 번 산 것을 직접 확인한다. 앱이 보낸 "샀어요"는 믿지 않는다.
 *
 * 환경 변수(키 명세 src/lib/keys/appKeys.ts)
 *   IAP_REVENUECAT_SECRET_KEY   서버 비밀 키(sk_… · Test Store 프로젝트면 같은 대시보드의 비밀 키). 없으면 configured=false, 아무것도 지급 안 함
 *   IAP_REVENUECAT_WEBHOOK_AUTH 웹훅 Authorization 값(대시보드 웹훅에 적은 것과 같게)
 *   IAP_REVENUECAT_API_BASE     (개발) 가짜 서버 주소
 *
 * 저장(KV, 서비스 전체 — 계정 id가 전체에서 하나라서 가게 접두어 없음)
 *   iap:v1:ent:<계정>   권한 캐시 5분(웹훅이 오면 지움)
 *   iap:v1:tx:<거래>    한 번 산 것을 지급했는지(계정·상품·시각) — 같은 거래를 두 번 지급하지 않게. 400일
 */

const CACHE_SECONDS = 5 * 60;
const CLAIM_SECONDS = 400 * 24 * 60 * 60;
const entKey = (account: string) => `iap:v1:ent:${account}`;
const txKey = (tx: string) => `iap:v1:tx:${tx}`;

export type Fetcher = (url: string, init: { headers: Record<string, string>; cache: "no-store" }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

const secret = () => process.env.IAP_REVENUECAT_SECRET_KEY?.trim() || "";
const apiBase = () => (process.env.IAP_REVENUECAT_API_BASE?.trim() || "https://api.revenuecat.com").replace(/\/$/, "");

export function iapConfigured(): boolean {
  return Boolean(secret());
}

/** 앱에 싣는 공개 키가 Test Store 키면 테스트(돈이 안 나감). */
export function iapTestMode(): boolean {
  return isTestKey(process.env.NEXT_PUBLIC_IAP_REVENUECAT_ANDROID_KEY) || isTestKey(process.env.NEXT_PUBLIC_IAP_REVENUECAT_IOS_KEY);
}

/** RevenueCat에 그 계정을 묻는다. null = 알 수 없음(키 없음·장애) — "산 게 없음"과 다르다(장애로 유료 사용자를 끊지 않게). */
async function lookup(account: string, fetcher: Fetcher): Promise<RcSubscriber | null> {
  const key = secret();
  if (!key || !account) return null;
  try {
    const res = await fetcher(`${apiBase()}/v1/subscribers/${encodeURIComponent(account)}`, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    // 처음 보는 id = 산 게 없음(진짜 답).
    if (res.status === 404) return {};
    if (!res.ok) {
      console.error("[iap] RevenueCat 조회 실패", res.status);
      return null;
    }
    return (await res.json()) as RcSubscriber;
  } catch (error) {
    console.error("[iap] RevenueCat 조회 오류", error);
    return null;
  }
}

const defaultFetch: Fetcher = (url, init) => fetch(url, init);

/** 지금 살아 있는 권한. null = 알 수 없음. 5분 캐시(웹훅이 지움). */
export async function entitlementsOf(account: string, fetcher: Fetcher = defaultFetch, now = Date.now()): Promise<Entitlement[] | null> {
  const cached = await kvGetJson<Entitlement[]>(entKey(account));
  if (Array.isArray(cached)) return cached.filter((e) => e.expiresAt === null || e.expiresAt > now);
  const body = await lookup(account, fetcher);
  if (!body) return null;
  const list = activeEntitlements(body, now);
  await kvSetJson(entKey(account), list, CACHE_SECONDS);
  return list;
}

export async function hasEntitlement(account: string, id: string, fetcher: Fetcher = defaultFetch): Promise<boolean | null> {
  const list = await entitlementsOf(account, fetcher);
  return list === null ? null : list.some((e) => e.id === id);
}

/**
 * 아직 지급하지 않은 한 번 산 것 — 이번에 처음 가져간 것만 돌려준다(거래마다 한 번). 캐시 없이 매번 RevenueCat에 묻는다.
 * 지급(포인트 넣기 등)은 부른 쪽이 한다. null = 알 수 없음(다음에 다시).
 */
export async function claimPurchases(account: string, fetcher: Fetcher = defaultFetch, now = Date.now()): Promise<OneTimePurchase[] | null> {
  const body = await lookup(account, fetcher);
  if (!body) return null;
  const fresh: OneTimePurchase[] = [];
  for (const p of oneTimePurchases(body)) {
    if (await kvSetJsonIfAbsent(txKey(p.transactionId), { account, productId: p.productId, at: now }, CLAIM_SECONDS)) fresh.push(p);
  }
  return fresh;
}

/** 웹훅이 알린 계정들의 캐시를 지운다. */
export async function forgetEntitlements(accounts: string[]): Promise<void> {
  if (accounts.length) await kvDelete(accounts.map(entKey));
}
