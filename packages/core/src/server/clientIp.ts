import type { NextRequest } from "next/server";

/** 요청한 곳의 IP(Vercel은 x-forwarded-for 첫 칸). 횟수 제한에만 쓴다 — 저장할 때는 해시로. */
export function clientIp(request: NextRequest): string {
  return (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || request.headers.get("x-real-ip")?.trim() || "local";
}
