import type { Metadata } from "next";
import { RecordParent } from "@/components/record/RecordParent";

export const metadata: Metadata = { title: "기록 리포트", robots: { index: false, follow: false } };

/** 기록 학부모 리포트: ?t=<가게>&k=<링크 열쇠>. */
export default function Page() {
  return <RecordParent />;
}
