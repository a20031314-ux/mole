import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { createPasswordAccount, saveProfile } from "@community/core/server/accountStore.ts";
import { authDisabled, loginResponse } from "@community/core/server/accountRequest.ts";
import { kvIncrBy } from "@community/core/server/kv.ts";
import { guestLoginOn, guestNameNumbered, guestNameOf } from "@/lib/server/guest";

/**
 * 손님 계정(로그인 끈 동안): POST → { token, account, created }
 * 로그인 화면 없이 기기마다 계정 하나를 조용히 만든다. 이름은 brand.config.ts guestName(예: "mole의 {n}번째 직원" — n은 guest:v1:seq 차례),
 * 없으면 "손님 1234". 내 정보·프로필에서 바꾼다. 비밀번호는 아무도 모름.
 * 켜는 곳: brand.config.ts guestLogin 또는 환경 변수 GUEST_LOGIN=1(lib/server/guest.ts). 꺼져 있으면 404.
 * 기록 id(dataUserId)도 손님마다 새로 — 빈 값이면 토큰이 안 받아지고, 기기 쿠키를 쓰면 손님끼리 섞일 수 있다.
 * 투표·채팅 한도·알림은 계정 단위라 그대로 돈다. 도배 막기: 같은 IP에서 한 시간에 30개까지.
 */
export const dynamic = "force-dynamic";

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function POST(request: NextRequest) {
  if (!guestLoginOn()) return jsonWithCors(request, { error: "GUEST_OFF" }, { status: 404 });
  const disabled = authDisabled(request);
  if (disabled) return disabled;
  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  const hour = Math.floor(Date.now() / 3_600_000);
  if ((await kvIncrBy(`guest:v1:ip:${ip}:${hour}`, 1, 7200)) > 30) return jsonWithCors(request, { error: "TOO_MANY_POSTS" }, { status: 429 });
  const made = await createPasswordAccount(`guest_${randomBytes(6).toString("hex")}`, randomBytes(24).toString("hex"), `guest_${randomBytes(12).toString("hex")}`);
  if ("error" in made) return jsonWithCors(request, { error: made.error }, { status: 503 });
  const n = guestNameNumbered() ? await kvIncrBy("guest:v1:seq", 1) : 0;
  const account = await saveProfile(made.account, { nickname: guestNameOf(n), bio: "" });
  return loginResponse(request, account, true);
}
