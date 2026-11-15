import type { Metadata } from "next";
import { InstallScreen } from "@/components/InstallScreen";

export const metadata: Metadata = { title: "앱 설치" };

export default function Page() {
  return <InstallScreen />;
}
