import type { Metadata } from "next";
import { StudentApp } from "@/components/learn/StudentApp";

export const metadata: Metadata = { title: "학습", robots: { index: false, follow: false } };

/** 학생 풀기: ?t=<가게> — 입장 코드로 들어온다. */
export default function Page() {
  return <StudentApp />;
}
