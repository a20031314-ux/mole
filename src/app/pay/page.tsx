import type { Metadata } from "next";
import { PayScreen } from "@/components/PayScreen";

export const metadata: Metadata = { title: "결제", robots: { index: false } };

export default function Page() {
  return <PayScreen />;
}
