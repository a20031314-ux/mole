import type { Metadata } from "next";
import { CompPublicView } from "@/components/comp/CompPublicView";

export const metadata: Metadata = { title: "대회", robots: { index: false, follow: false } };

/** 대회 공개 보기: ?t=<가게>&k=<링크 열쇠>. */
export default function Page() {
  return <CompPublicView />;
}
