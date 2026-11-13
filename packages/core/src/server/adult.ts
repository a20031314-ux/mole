import { readAdult } from "./randomStore.ts";

/**
 * 본인인증(성인)을 요구하는지 — Vercel `ADULT_VERIFY_REQUIRED=1`이면 앱이 인증한 사람끼리만 쓰게 한다.
 * 포트원 본인인증 계약 전(개발·시험)에는 꺼 둔다.
 */
export function adultVerifyRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ADULT_VERIFY_REQUIRED?.trim() === "1";
}

/** 이 계정이 성인인증을 마쳤나(randomStore의 인증 기록). */
export async function isVerifiedAdult(id: string): Promise<boolean> {
  const record = await readAdult(id);
  return Boolean(record?.adult && !record.offBy);
}
