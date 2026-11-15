import type { Metadata } from "next";
import { PrintSheets } from "@/components/learn/PrintSheets";

export const metadata: Metadata = { title: "시험지 인쇄", robots: { index: false, follow: false } };

/** 시험지 인쇄(관리자 '학습' 탭에서 새 창으로): ?t=<가게>&ids=a,b | &batch=<묶음> [&answers=1] */
export default function Page() {
  return <PrintSheets />;
}
