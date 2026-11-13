import { kvGetJson, kvSetJson } from "./kv.ts";
import { listTenants } from "./tenantStore.ts";

/**
 * 사장님 → 서비스 월 요금(가게 단위) — 포트원 V2 빌링키(카드 등록) 결제.
 *
 *   tenant:v1:billing:<가게>   TenantBilling (서비스 전체 키)
 *
 * 흐름: 운영자가 월 요금을 정함(/api/ops) → 가게 관리자가 카드를 등록(브라우저 SDK requestIssueBillingKey →
 * 서버가 포트원에서 빌링키를 확인) → 바로 첫 달 결제 → 매일 크론(/api/billing/cron)이 결제일이 된 가게를 결제.
 * 실패하면 다음 날 다시(최대 3번), 그래도 안 되면 past_due로 두고 운영자가 판단한다(가게를 자동으로 멈추지 않음).
 *
 * 환경 변수: PORTONE_API_SECRET(서버), NEXT_PUBLIC_PORTONE_STORE_ID·NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY(브라우저).
 * 결제 채널을 테스트 채널로 두면 실제 돈이 나가지 않는다.
 */

export type BillingStatus = "none" | "active" | "past_due" | "canceled";

export type BillingPayment = { id: string; at: number; amount: number; ok: boolean; message?: string };

export type TenantBilling = {
  /** 월 요금(원, 부가세 포함). 0이면 결제하지 않음. */
  monthlyPrice: number;
  status: BillingStatus;
  billingKey: string | null;
  /** 화면에 보일 카드 이름(예: "신한카드"). */
  cardLabel: string | null;
  nextChargeAt: number | null;
  /** 연달아 실패한 횟수. */
  failures: number;
  /** 최근 결제 12건(새것부터). */
  payments: BillingPayment[];
};

const billingKeyOf = (tenant: string) => `tenant:v1:billing:${tenant}`;
const PORTONE = "https://api.portone.io";
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_FAILURES = 3;

export const EMPTY_BILLING: TenantBilling = {
  monthlyPrice: 0,
  status: "none",
  billingKey: null,
  cardLabel: null,
  nextChargeAt: null,
  failures: 0,
  payments: [],
};

export function billingConfigured(): boolean {
  return Boolean(process.env.PORTONE_API_SECRET?.trim());
}

export async function readBilling(tenant: string): Promise<TenantBilling> {
  return { ...EMPTY_BILLING, ...((await kvGetJson<TenantBilling>(billingKeyOf(tenant))) ?? {}) };
}

async function saveBilling(tenant: string, billing: TenantBilling): Promise<TenantBilling> {
  await kvSetJson(billingKeyOf(tenant), billing);
  return billing;
}

/** 화면으로 보낼 모양(빌링키는 빼고 등록 여부만). */
export function publicBilling(billing: TenantBilling) {
  const { billingKey, ...rest } = billing;
  return { ...rest, hasCard: Boolean(billingKey) };
}

/** 한 달 뒤 같은 날(말일은 그 달 말일로). */
export function addMonth(ms: number): number {
  const date = new Date(ms);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.getTime();
}

/** 운영자: 월 요금 정하기. */
export async function setMonthlyPrice(tenant: string, price: number): Promise<TenantBilling> {
  const current = await readBilling(tenant);
  return saveBilling(tenant, { ...current, monthlyPrice: Math.max(0, Math.round(price)) });
}

type Fetcher = typeof fetch;

function headers(): Record<string, string> {
  return { Authorization: `PortOne ${process.env.PORTONE_API_SECRET?.trim() ?? ""}`, "Content-Type": "application/json" };
}

/** 포트원에서 빌링키를 확인하고 카드 이름을 읽는다. 없는 키·실패면 null. */
async function checkBillingKey(billingKey: string, fetcher: Fetcher): Promise<{ cardLabel: string | null } | null> {
  try {
    const response = await fetcher(`${PORTONE}/billing-keys/${encodeURIComponent(billingKey)}`, { headers: headers() });
    if (!response.ok) return null;
    const data = (await response.json()) as { status?: string; methods?: { card?: { name?: string; issuer?: string } }[] };
    if (data.status && data.status !== "ISSUED") return null;
    const card = data.methods?.find((method) => method.card)?.card;
    return { cardLabel: card?.name ?? card?.issuer ?? null };
  } catch {
    return null;
  }
}

/** 빌링키로 한 번 결제. 포트원이 바로 결과를 돌려준다. */
async function payWithBillingKey(
  input: { tenant: string; billingKey: string; amount: number; orderName: string; paymentId: string },
  fetcher: Fetcher,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const response = await fetcher(`${PORTONE}/payments/${encodeURIComponent(input.paymentId)}/billing-key`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        billingKey: input.billingKey,
        orderName: input.orderName,
        amount: { total: input.amount },
        currency: "KRW",
        customData: JSON.stringify({ tenant: input.tenant }),
      }),
    });
    if (response.ok) return { ok: true };
    const data = (await response.json().catch(() => ({}))) as { message?: string; type?: string };
    return { ok: false, message: (data.message ?? data.type ?? `HTTP ${response.status}`).slice(0, 200) };
  } catch (error) {
    return { ok: false, message: String(error).slice(0, 200) };
  }
}

const newPaymentId = (tenant: string, now: number) => `sub_${tenant}_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** 결제일이 된 가게 하나를 결제하고 상태를 고친다. */
export async function chargeTenant(tenant: string, now = Date.now(), fetcher: Fetcher = fetch): Promise<TenantBilling> {
  const billing = await readBilling(tenant);
  if (!billing.billingKey || billing.monthlyPrice <= 0 || billing.status === "canceled") return billing;
  const paymentId = newPaymentId(tenant, now);
  const result = await payWithBillingKey(
    { tenant, billingKey: billing.billingKey, amount: billing.monthlyPrice, orderName: `월 이용료 (${tenant})`, paymentId },
    fetcher,
  );
  const payment: BillingPayment = result.ok
    ? { id: paymentId, at: now, amount: billing.monthlyPrice, ok: true }
    : { id: paymentId, at: now, amount: billing.monthlyPrice, ok: false, message: result.message };
  const payments = [payment, ...billing.payments].slice(0, 12);
  if (result.ok) {
    return saveBilling(tenant, { ...billing, status: "active", failures: 0, nextChargeAt: addMonth(now), payments });
  }
  const failures = billing.failures + 1;
  return saveBilling(tenant, {
    ...billing,
    status: "past_due",
    failures,
    // 3번까지는 다음 날 다시, 그 뒤로는 운영자가 볼 때까지 멈춤.
    nextChargeAt: failures < MAX_FAILURES ? now + DAY_MS : null,
    payments,
  });
}

export type RegisterCard = { ok: true; billing: TenantBilling } | { ok: false; error: "BILLING_DISABLED" | "BAD_BILLING_KEY" };

/** 가게 관리자가 카드를 등록(또는 바꿈). 첫 결제 전이거나 밀린 상태면 바로 결제한다. */
export async function registerCard(tenant: string, billingKey: string, now = Date.now(), fetcher: Fetcher = fetch): Promise<RegisterCard> {
  if (!billingConfigured()) return { ok: false, error: "BILLING_DISABLED" };
  if (!/^[A-Za-z0-9_\-:.]{8,200}$/.test(billingKey)) return { ok: false, error: "BAD_BILLING_KEY" };
  const checked = await checkBillingKey(billingKey, fetcher);
  if (!checked) return { ok: false, error: "BAD_BILLING_KEY" };
  const current = await readBilling(tenant);
  const chargeNow = current.status === "none" || current.status === "past_due" || current.status === "canceled";
  await saveBilling(tenant, {
    ...current,
    billingKey,
    cardLabel: checked.cardLabel,
    failures: 0,
    // 해지했던 가게가 다시 등록하면 처음처럼.
    status: current.status === "canceled" ? "none" : current.status,
    nextChargeAt: chargeNow ? now : current.nextChargeAt,
  });
  const billing = chargeNow && current.monthlyPrice > 0 ? await chargeTenant(tenant, now, fetcher) : await readBilling(tenant);
  return { ok: true, billing };
}

/** 가게 관리자가 해지: 다음 결제부터 안 함(카드 정보는 지움). 이미 낸 달은 그대로 쓴다. */
export async function cancelBilling(tenant: string, fetcher: Fetcher = fetch): Promise<TenantBilling> {
  const current = await readBilling(tenant);
  if (current.billingKey && billingConfigured()) {
    // 포트원 쪽 빌링키도 지운다(실패해도 우리 쪽은 해지).
    await fetcher(`${PORTONE}/billing-keys/${encodeURIComponent(current.billingKey)}`, { method: "DELETE", headers: headers() }).catch(() => null);
  }
  return saveBilling(tenant, { ...current, status: "canceled", billingKey: null, cardLabel: null, nextChargeAt: null });
}

/** 매일 크론: 결제일이 지난 가게를 모두 결제. */
export async function chargeDueTenants(now = Date.now(), fetcher: Fetcher = fetch): Promise<{ tenant: string; ok: boolean }[]> {
  const results: { tenant: string; ok: boolean }[] = [];
  for (const tenant of await listTenants(1000)) {
    const billing = await readBilling(tenant.id);
    if (!billing.billingKey || billing.nextChargeAt === null || billing.nextChargeAt > now) continue;
    if (billing.status !== "active" && billing.status !== "past_due") continue;
    const after = await chargeTenant(tenant.id, now, fetcher);
    results.push({ tenant: tenant.id, ok: after.payments[0]?.ok ?? false });
  }
  return results;
}
