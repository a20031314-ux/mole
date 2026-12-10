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
