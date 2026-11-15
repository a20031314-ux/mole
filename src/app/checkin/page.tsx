import type { Metadata } from "next";
import { CheckinScreen } from "@/components/CheckinScreen";

export const metadata: Metadata = { title: "출석", robots: { index: false } };

export default function Page() {
  return <CheckinScreen />;
}
