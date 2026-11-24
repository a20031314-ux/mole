import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 회원 결제 — Stripe(해외 가게용). **가게 명의 Stripe 계정**의 비밀 키로 부른다(memberPay.ts가 키를 고름).
 * SDK 없이 REST(폼 인코딩)로 부른다 — 쓰는 것은 Checkout Session 만들기·읽기, 환불, 웹훅 서명 확인뿐.
 *
 * 흐름: 서버가 Checkout Session을 만듦(금액·통화·청구 id를 서버가 정함) → 회원은 Stripe 결제 페이지로 이동
 *   → 돌아온 주소(?stripe=<세션>) 또는 웹훅 → 서버가 Stripe에서 세션을 직접 읽어 paid·금액·통화가 맞을 때만 결제됨.
 * 테스트 키(sk_test_…)로 두면 돈이 나가지 않는다.
 */

/** Stripe API 주소 — 로컬 확인용 가짜 서버(stripe-mock 등)를 쓸 때만 `PAY_STRIPE_API_BASE`로 바꾼다(운영에서는 비움). */
const stripeBase = () => process.env.PAY_STRIPE_API_BASE?.trim().replace(/\/$/, "") || "https://api.stripe.com";

type Fetcher = typeof fetch;

/** 중첩 객체 → Stripe 폼 인코딩(a[b][c]=v). 배열은 a[0][b]=v. */
export function stripeForm(input: Record<string, unknown>): string {
  const out = new URLSearchParams();
  const walk = (prefix: string, value: unknown) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) value.forEach((item, i) => walk(`${prefix}[${i}]`, item));
    else if (typeof value === "object") for (const [k, v] of Object.entries(value as Record<string, unknown>)) walk(prefix ? `${prefix}[${k}]` : k, v);
    else out.append(prefix, String(value));
  };
  walk("", input);
  return out.toString();
}

async function call<T>(secret: string, method: "GET" | "POST", path: string, fetcher: Fetcher, body?: Record<string, unknown>, idempotencyKey?: string): Promise<{ ok: true; data: T } | { ok: false; message: string }> {
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${secret}` };
    if (body) headers["Content-Type"] = "application/x-www-form-urlencoded";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    const response = await fetcher(`${stripeBase()}${path}`, { method, headers, body: body ? stripeForm(body) : undefined, signal: AbortSignal.timeout(15_000) });
    const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string; code?: string } };
    if (!response.ok) return { ok: false, message: (data.error?.message ?? data.error?.code ?? `HTTP ${response.status}`).slice(0, 200) };
    return { ok: true, data };
  } catch (error) {
    return { ok: false, message: String(error).slice(0, 200) };
  }
}

export type CheckoutInput = {
  invoiceId: string;
  /** 이번 시도 표시(멱등 키·메타데이터) — 같은 값으로 두 번 부르면 Stripe가 같은 세션을 돌려줌. */
  attempt: string;
  title: string;
  /** 가장 작은 단위 정수(money.ts). */
  amount: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  customerRef: string;
};

/** Checkout Session 만들기 → { id: cs_…, url: 결제 페이지 }. 금액·통화·청구 id는 서버가 정한 값만 넣는다. */
export async function createCheckoutSession(secret: string, input: CheckoutInput, fetcher: Fetcher = fetch): Promise<{ ok: true; id: string; url: string } | { ok: false; message: string }> {
  const metadata = { invoice: input.invoiceId, attempt: input.attempt };
  const result = await call<{ id?: string; url?: string }>(
    secret,
    "POST",
    "/v1/checkout/sessions",
    fetcher,
    {
      mode: "payment",
      line_items: [{ quantity: 1, price_data: { currency: input.currency.toLowerCase(), unit_amount: input.amount, product_data: { name: input.title } } }],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      client_reference_id: input.customerRef,
      metadata,
      payment_intent_data: { metadata },
    },
    input.attempt,
  );
  if (!result.ok) return result;
  if (!result.data.id || !result.data.url) return { ok: false, message: "NO_SESSION" };
  return { ok: true, id: result.data.id, url: result.data.url };
}

export type StripeSession = {
  /** "PAID"이면 결제 끝. 그 밖에 "OPEN"·"EXPIRED"·"UNPAID". */
  status: string;
  amount: number;
  /** 대문자(USD). */
  currency: string;
  /** 청구 id(메타데이터) — 다른 청구의 세션을 내밀어도 안 받으려고. */
  invoice: string | null;
  /** 환불에 쓸 PaymentIntent id. */
  paymentIntent: string | null;
  method: string | null;
};

/** Checkout Session 한 건 읽기(서버가 직접 — 화면·웹훅 본문이 말한 금액·상태는 믿지 않는다). */
export async function fetchCheckoutSession(secret: string, sessionId: string, fetcher: Fetcher = fetch): Promise<StripeSession | null> {
  if (!/^cs_[\w]+$/.test(sessionId)) return null;
  const result = await call<{
    status?: string;
    payment_status?: string;
    amount_total?: number;
    currency?: string;
    metadata?: Record<string, string>;
    payment_intent?: string | { id?: string } | null;
    payment_method_types?: string[];
  }>(secret, "GET", `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, fetcher);
  if (!result.ok) return null;
  const s = result.data;
  const paid = s.status === "complete" && s.payment_status === "paid";
  const intent = typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null);
  return {
    status: paid ? "PAID" : s.status === "expired" ? "EXPIRED" : s.status === "open" ? "OPEN" : "UNPAID",
    amount: Number(s.amount_total ?? -1),
    currency: (s.currency ?? "").toUpperCase(),
    invoice: s.metadata?.invoice ?? null,
    paymentIntent: intent,
    method: s.payment_method_types?.[0] ?? null,
  };
}

/** 전액 환불. */
export async function refundStripePayment(secret: string, paymentIntent: string, reason: string, fetcher: Fetcher = fetch): Promise<{ ok: true } | { ok: false; message: string }> {
  const result = await call<{ id?: string }>(
    secret,
    "POST",
    "/v1/refunds",
    fetcher,
    { payment_intent: paymentIntent, reason: "requested_by_customer", metadata: { note: reason.slice(0, 200) || "관리자 환불" } },
    `refund-${paymentIntent}`,
  );
  return result.ok ? { ok: true } : result;
}

/**
 * 웹훅 서명 확인(Stripe-Signature: t=…,v1=…). 서명 = HMAC-SHA256(whsec_ 비밀 값, "<t>.<본문 그대로>").
 * 5분보다 오래된 서명은 받지 않는다(재전송 공격). 본문은 JSON으로 고치기 전 그대로여야 한다.
 */
export function verifyStripeSignature(payload: string, header: string | null, webhookSecret: string, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300): boolean {
  if (!header || !webhookSecret) return false;
  let t = "";
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2).map((s) => s.trim());
    if (k === "t") t = v ?? "";
    if (k === "v1" && v) signatures.push(v);
  }
  if (!/^\d+$/.test(t) || signatures.length === 0) return false;
  if (Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = createHmac("sha256", webhookSecret).update(`${t}.${payload}`, "utf8").digest();
  return signatures.some((sig) => {
    if (!/^[0-9a-f]{64}$/.test(sig)) return false;
    return timingSafeEqual(Buffer.from(sig, "hex"), expected);
  });
}

/** 테스트용: 서명 헤더 만들기(Stripe가 보내는 것과 같은 모양). */
export function signStripePayload(payload: string, webhookSecret: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const sig = createHmac("sha256", webhookSecret).update(`${nowSec}.${payload}`, "utf8").digest("hex");
  return `t=${nowSec},v1=${sig}`;
}
