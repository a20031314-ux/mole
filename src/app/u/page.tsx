import { ProfileCardScreen } from "@/components/account/ProfileCardScreen";

/** 프로필 주소 /@핸들(next.config.ts rewrites → /u?h=핸들). 앱 안에서도 /u?h=… 로 연다. */
export default function Page() {
  return <ProfileCardScreen />;
}
