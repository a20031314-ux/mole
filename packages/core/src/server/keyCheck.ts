import type { KeySpec } from "../keys.ts";
import type { KeyCheckResult } from "./keyVault.ts";

/**
 * 키 확인 — 키 시트에서 넣은 값이 진짜로 되는 키인지 한 번 불러 본다(돈이 들지 않는 읽기 요청만).
 * 형식(pattern)이 틀리면 부르지 않는다. 확인 방법이 없는 키는 형식만 본다(checked: false).
 * 값은 로그·결과에 남기지 않는다.
 */

type Fetch = typeof fetch;

/** 확인 방법 → 요청. 응답 200번대면 통과. 401·403이면 키가 틀림, 그 밖은 확인 못 함. */
const CHECKS: Record<NonNullable<KeySpec["check"]>, (value: string) => { url: string; init: RequestInit }> = {
  resend: (value) => ({ url: "https://api.resend.com/domains", init: { headers: { Authorization: `Bearer ${value}` } } }),
  anthropic: (value) => ({
    url: `${(process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com").replace(/\/$/, "")}/v1/models`,
    init: { headers: { "x-api-key": value, "anthropic-version": "2023-06-01" } },
  }),
  stripe: (value) => ({
    url: `${(process.env.PAY_STRIPE_API_BASE || "https://api.stripe.com").replace(/\/$/, "")}/v1/balance`,
    init: { headers: { Authorization: `Bearer ${value}` } },
  }),
};

export type KeyCheckOutcome =
  | { ok: true; checked: boolean }
  | { ok: false; error: "BAD_FORMAT" | "REJECTED" | "UNREACHABLE" };

export function formatOk(spec: KeySpec, value: string): boolean {
  if (!spec.pattern) return true;
  try {
    return new RegExp(spec.pattern).test(value.trim());
  } catch {
    return true;
  }
}

export async function checkKey(spec: KeySpec, value: string, fetcher: Fetch = fetch): Promise<KeyCheckOutcome> {
  const trimmed = value.trim();
  if (!trimmed || !formatOk(spec, trimmed)) return { ok: false, error: "BAD_FORMAT" };
  if (!spec.check) return { ok: true, checked: false };
  const { url, init } = CHECKS[spec.check](trimmed);
  try {
    const response = await fetcher(url, { ...init, method: "GET", signal: AbortSignal.timeout(8_000) });
    if (response.ok) return { ok: true, checked: true };
    if (response.status === 401 || response.status === 403) return { ok: false, error: "REJECTED" };
    return { ok: false, error: "UNREACHABLE" };
  } catch {
    return { ok: false, error: "UNREACHABLE" };
  }
}

/** 금고에 남길 확인 결과(확인 방법이 있을 때만). */
export function checkRecord(outcome: KeyCheckOutcome, now = Date.now()): KeyCheckResult | undefined {
  if (outcome.ok) return outcome.checked ? { ok: true, at: now } : undefined;
  return { ok: false, at: now, error: outcome.error };
}
