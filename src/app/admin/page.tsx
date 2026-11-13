import type { Metadata } from "next";
import { AdminScreen } from "@/components/manage/AdminScreen";

export const metadata: Metadata = { title: "가게 관리", robots: { index: false, follow: false } };

export default function Page() {
  return <AdminScreen />;
}
