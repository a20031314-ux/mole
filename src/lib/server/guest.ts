import { brand } from "../../../brand.config.ts";

/**
 * 손님 모드(로그인 끔): 로그인 화면 없이 기기마다 손님 계정을 자동으로 만든다(/api/account/guest).
 * brand.config.ts의 guestLogin이 기본, 환경 변수 GUEST_LOGIN("1" 켬 · "0" 끔)이 있으면 그것이 이긴다.
 * 사용자가 없는 동안 기능을 다듬을 때 쓰고, 공개할 때 끈다(끄면 손님 계정은 그대로, 새로 오는 사람은 로그인).
 */
export function guestLoginOn(): boolean {
  const env = process.env.GUEST_LOGIN?.trim();
  if (env === "1") return true;
  if (env === "0") return false;
  return (brand as { guestLogin?: boolean }).guestLogin === true;
}

/**
 * 손님 계정의 처음 이름. brand.config.ts guestName의 "{n}"에 몇 번째 손님인지(1부터, 서비스 전체 하나의 차례)를 넣는다.
 * 없으면 "손님 1234"(무작위 네 자리). 이름은 내 정보·프로필에서 바꾼다.
 */
export function guestNameOf(n: number, template = (brand as { guestName?: string }).guestName): string {
  if (template && template.includes("{n}")) return template.replace("{n}", String(n));
  return `손님 ${1000 + Math.floor(Math.random() * 9000)}`;
}

/** 이 브랜드가 차례 번호를 쓰나(guestName에 {n}) — 쓰지 않으면 저장소에 차례를 세지 않는다. */
export function guestNameNumbered(): boolean {
  return ((brand as { guestName?: string }).guestName ?? "").includes("{n}");
}
