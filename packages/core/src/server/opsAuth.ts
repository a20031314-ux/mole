import { timingSafeEqual } from "node:crypto";

/**
 * 운영자(서비스 주인) 확인 — 헤더 `x-ops-key`가 서버 환경 변수 `OPS_KEY`와 같으면 운영자.
 * OPS_KEY가 비어 있으면 운영자 기능은 닫혀 있다(누구도 운영자가 아님).
 */
export const OPS_KEY_HEADER = "x-ops-key";

export function opsConfigured(): boolean {
  return Boolean(process.env.OPS_KEY?.trim());
}

export function isOpsRequest(request: { headers: Headers }): boolean {
  const expected = process.env.OPS_KEY?.trim();
  const given = request.headers.get(OPS_KEY_HEADER)?.trim();
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
