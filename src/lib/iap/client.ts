import { Capacitor } from "@capacitor/core";
import { postAction } from "@community/core/api.ts";
import { readCachedAccount } from "@community/core/account/session.ts";
import type { Entitlement, OneTimePurchase } from "./rules";

/**
 * 앱 안 결제(`iap` 모듈) — 앱 쪽. 스토어 빌드(Capacitor)에서만 산다. 웹에서는 ready=false(웹 결제는 `pay` 모듈 PG로).
 *
 * 공개 SDK 키(빌드 때 박힘): NEXT_PUBLIC_IAP_REVENUECAT_ANDROID_KEY(goog_…) · NEXT_PUBLIC_IAP_REVENUECAT_IOS_KEY(appl_…).
 * Test Store 키(test_…)를 넣으면 스토어 등록 없이 가짜 결제 창으로 끝까지 확인할 수 있다(돈이 안 나감).
 *
 * 순서: iapReady() → iapProducts()(대시보드 "current" 오퍼링의 상품) → iapBuy(상품 id) → 서버가 RevenueCat에서 다시 확인한 권한·지급할 것.
 * 권한 판단은 늘 서버 답(iapStatus)으로 한다 — SDK가 기기에서 준 값은 화면 표시용.
 */

export type IapProduct = { id: string; title: string; price: string };
export type IapStatus = { configured: boolean; test: boolean; entitlements: Entitlement[] | null };
export type IapBuyResult = { status: "bought"; entitlements: Entitlement[] | null; purchases: OneTimePurchase[] | null } | { status: "cancelled" } | { status: "error"; message: string };

const call = <T,>(action: string) => postAction<T>("/api/iap", { action });

export const iapApi = {
  status: () => call<IapStatus>("status"),
  claim: () => call<{ configured: boolean; test: boolean; purchases: OneTimePurchase[] | null }>("claim"),
};

function sdkKey(): string {
  const platform = Capacitor.getPlatform();
  const key = platform === "ios" ? process.env.NEXT_PUBLIC_IAP_REVENUECAT_IOS_KEY : platform === "android" ? process.env.NEXT_PUBLIC_IAP_REVENUECAT_ANDROID_KEY : "";
  return key?.trim() ?? "";
}

/** 이 기기에서 스토어 결제를 쓸 수 있나(앱 빌드 + 키 있음). */
export function iapAvailable(): boolean {
  return Capacitor.isNativePlatform() && Boolean(sdkKey());
}

let configuredFor = "";

/** SDK를 로그인한 계정으로 맞춘다(계정 id = RevenueCat appUserID — 서버가 같은 id로 확인). 로그인 전이면 false. */
export async function iapReady(): Promise<boolean> {
  if (!iapAvailable()) return false;
  const account = readCachedAccount()?.id;
  if (!account) return false;
  if (configuredFor === account) return true;
  const { Purchases } = await import("@revenuecat/purchases-capacitor");
  const { isConfigured } = await Purchases.isConfigured();
  if (isConfigured) await Purchases.logIn({ appUserID: account });
  else await Purchases.configure({ apiKey: sdkKey(), appUserID: account });
  configuredFor = account;
  return true;
}

/** 대시보드 current 오퍼링의 상품(가격은 스토어가 그 나라 통화로). */
export async function iapProducts(): Promise<IapProduct[]> {
  if (!(await iapReady())) return [];
  const { Purchases } = await import("@revenuecat/purchases-capacitor");
  const offerings = await Purchases.getOfferings();
  return (offerings.current?.availablePackages ?? []).map((p) => ({ id: p.identifier, title: p.product.title, price: p.product.priceString }));
}

/** 상품(오퍼링 패키지 id) 사기 → 서버 확인. */
export async function iapBuy(packageId: string): Promise<IapBuyResult> {
  try {
    if (!(await iapReady())) return { status: "error", message: "IAP_UNAVAILABLE" };
    const { Purchases } = await import("@revenuecat/purchases-capacitor");
    const offerings = await Purchases.getOfferings();
    const pkg = offerings.current?.availablePackages.find((p) => p.identifier === packageId);
    if (!pkg) return { status: "error", message: "IAP_PRODUCT_NOT_FOUND" };
    await Purchases.purchasePackage({ aPackage: pkg });
  } catch (error) {
    const e = error as { userCancelled?: boolean | null; code?: string | number; message?: string };
    if (e?.userCancelled || String(e?.code) === "1") return { status: "cancelled" };
    return { status: "error", message: e?.message ?? String(error) };
  }
  const [status, claim] = await Promise.all([iapApi.status(), iapApi.claim()]);
  return { status: "bought", entitlements: status.entitlements, purchases: claim.purchases };
}

/** 구매 복원(기기를 바꿨을 때 — 스토어 심사가 버튼을 요구함) → 서버 확인. */
export async function iapRestore(): Promise<IapStatus | null> {
  if (!(await iapReady())) return null;
  const { Purchases } = await import("@revenuecat/purchases-capacitor");
  await Purchases.restorePurchases();
  return iapApi.status();
}
