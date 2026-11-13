import type { Metadata } from "next";
import { OpsScreen } from "@/components/manage/OpsScreen";

export const metadata: Metadata = { title: "운영자", robots: { index: false, follow: false } };

export default function Page() {
  return <OpsScreen />;
}
