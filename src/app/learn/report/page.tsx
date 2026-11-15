import type { Metadata } from "next";
import { ParentReport } from "@/components/learn/ParentReport";

export const metadata: Metadata = { title: "학습 리포트", robots: { index: false, follow: false } };

/** 학부모 리포트: ?t=<가게>&k=<링크 열쇠>. */
export default function Page() {
  return <ParentReport />;
}
