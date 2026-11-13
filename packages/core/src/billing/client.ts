import { loadPortOne } from "../portone/sdk.ts";

/**
 * 가게 관리자 카드 등록(포트원 V2 빌링키 발급 창). 서버 쪽은 server/billing.ts.
 * 공개 값: NEXT_PUBLIC_PORTONE_STORE_ID, NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY(테스트 채널이면 돈이 안 나감).
 */
type IssueResponse = { code?: string; message?: string; billingKey?: string } | undefined;

type BillingSdk = {
  requestIssueBillingKey: (request: {
    storeId: string;
    channelKey: string;
    billingKeyMethod: "CARD";
    issueId: string;
    issueName: string;
    customer?: { customerId?: string };
    redirectUrl?: string;
  }) => Promise<IssueResponse>;
};

export function billingClientReady(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_PORTONE_STORE_ID && process.env.NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY);
}

/** 카드 등록 창을 열고 빌링키를 돌려준다. 취소·실패면 { error }. */
export async function issueBillingKey(input: { tenant: string; accountId: string }): Promise<{ billingKey: string } | { error: string }> {
  const sdk = await loadPortOne<BillingSdk>();
  const result = await sdk.requestIssueBillingKey({
    storeId: process.env.NEXT_PUBLIC_PORTONE_STORE_ID ?? "",
    channelKey: process.env.NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY ?? "",
    billingKeyMethod: "CARD",
    issueId: `bk_${input.tenant}_${Date.now().toString(36)}`,
    issueName: `월 이용료 카드 등록 (${input.tenant})`,
    customer: { customerId: input.accountId },
    redirectUrl: window.location.href,
  });
  if (!result || result.code || !result.billingKey) return { error: result?.message ?? "CANCELED" };
  return { billingKey: result.billingKey };
}

/** 모바일은 카드 등록 뒤 이 주소로 돌아오며 `billingKey`가 붙는다 — 한 번 꺼내고 주소에서 지운다. */
export function takeReturnedBillingKey(): string | null {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const key = url.searchParams.get("billingKey");
  if (!key) return null;
  for (const name of ["billingKey", "code", "message", "transactionType", "pgCode", "pgMessage"]) url.searchParams.delete(name);
  window.history.replaceState(null, "", url.toString());
  return key;
}
