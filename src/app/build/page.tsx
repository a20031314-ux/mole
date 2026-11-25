import type { Metadata } from "next";
import { BuildScreen } from "@/components/manage/BuildScreen";

export const metadata: Metadata = { title: "앱 만들기", robots: { index: false, follow: false } };

export default function Page() {
  return <BuildScreen />;
}
