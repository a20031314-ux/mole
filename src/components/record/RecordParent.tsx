"use client";

import { useEffect, useState } from "react";
import { recordShareApi, type RecordParentView } from "@/lib/record/client";
import { loadTenantConfig } from "@/lib/tenant/client";
import { errorText } from "../ui";
import { RecordReport } from "./RecordReport";

/**
 * 기록 학부모 리포트(/record/report?t=<가게>&k=<열쇠>): 문장, 목표 점수·집중 종목, 종목별 추이(반 평균·목표 점선), 코치 한 줄.
 * 로그인 없음. 다른 학생 이름은 보이지 않는다.
 */
export function RecordParent() {
  const [data, setData] = useState<RecordParentView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadTenantConfig(); // 가게 색·창 제목
    const key = new URLSearchParams(window.location.search).get("k") ?? "";
    recordShareApi.report(key).then(setData, (e) => setError(errorText(e)));
  }, []);

  if (error) return <p className="p-8 text-center text-muted">{error}</p>;
  if (!data) return <p className="p-8 text-center text-muted">…</p>;

  return (
    <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <header>
        <p className="text-[13px] text-muted">{data.place}</p>
        <h1 className="font-serif text-[26px]">
          {data.name}
          {data.className && <span className="ml-2 text-[15px] text-muted">{data.className}</span>}
        </h1>
        {data.sessions.length > 0 && (
          <p className="text-[13px] text-muted">
            {data.sessions[0]} ~ {data.sessions.at(-1)} · {data.sessions.length}회
          </p>
        )}
      </header>
      {data.note && (
        <section className="rounded-2xl border border-marigold/50 bg-marigold/10 p-4">
          <p className="text-[12px] text-muted">코치</p>
          <p className="text-[15px] leading-relaxed">{data.note.text}</p>
        </section>
      )}
      <RecordReport
        events={data.events}
        sessions={data.sessions}
        summaries={data.summaries}
        classAverages={data.classAverages}
        score={data.score}
        standardName={data.standardName}
        goals={data.goals}
        sentence={data.sentence}
      />
    </main>
  );
}
