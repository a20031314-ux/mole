import type { NextRequest } from "next/server";
import { jsonWithCors } from "./cors.ts";
import { readBan, readTenantBan } from "./banStore.ts";

/**
 * 운영자가 정지했거나(서비스 전체) 이 가게 관리자가 정지한 계정이면 403 `{error: "SUSPENDED", until}`(banStore.ts).
 * 쓰는 동작(좋아요·보내기·올리기·랜덤)에서만 부른다 — 읽기·신고·차단은 그대로.
 */
export async function suspendedResponse(request: NextRequest, me: string) {
  const ban = (await readBan(me)) ?? (await readTenantBan(me));
  return ban ? jsonWithCors(request, { error: "SUSPENDED", until: ban.until }, { status: 403 }) : null;
}
