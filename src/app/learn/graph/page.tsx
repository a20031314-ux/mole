import type { Metadata } from "next";
import { GraphTool } from "@/components/learn/GraphTool";

export const metadata: Metadata = { title: "그래프", robots: { index: false, follow: false } };

/** 그래프 도구만(수업 중 화면에 띄우기·학생 연습): /learn/graph. 저장하지 않는다. */
export default function Page() {
  return (
    <main className="mx-auto max-w-[680px] px-4 py-6">
      <GraphTool width={640} className="mx-auto" />
    </main>
  );
}
