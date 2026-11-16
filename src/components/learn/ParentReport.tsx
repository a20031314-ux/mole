"use client";

import { useEffect, useMemo, useState } from "react";
import { shareApi, type ParentView } from "@/lib/learn/client";
import { parentPushTarget } from "@/lib/record/client";
import { AttendCard } from "../record/AttendCard";
import { ParentPushRow } from "../record/ParentPushRow";
import { loadTenantConfig } from "@/lib/tenant/client";
import { errorText } from "../ui";
import { Trend } from "./Trend";

/**
 * 학부모 리포트(/learn/report?t=<가게>&k=<열쇠>): 출석 알림 켜기, 이번 달 출석, 문장 리포트, 회차별 추이, 약점(반 평균), 개념 숙달도, 회차별 맞힌 수.
 * 로그인 없음. 문제 본문·답은 보이지 않는다.
 */
export function ParentReport() {
  const [data, setData] = useState<ParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const pushTarget = useMemo(() => (key ? parentPushTarget(key, "/api/learn/share") : null), [key]);

  useEffect(() => {
    void loadTenantConfig({ install: false }); // 가게 색·창 제목(설치 안내는 띄우지 않음)
    const found = new URLSearchParams(window.location.search).get("k") ?? "";
    shareApi.report(found).then(
      (report) => {
        setKey(found);
        setData(report);
      },
      (e) => setError(errorText(e)),
    );
  }, []);

  if (error) return <p className="p-8 text-center text-muted">{error}</p>;
  if (!data) return <p className="p-8 text-center text-muted">…</p>;
  const { report, concepts } = data;
  const ref = (id: string) => concepts.find((c) => c.id === id);
  const now = concepts.filter((c) => report.now[c.id] !== undefined);

  return (
    <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <header>
        <p className="text-[13px] text-muted">{data.academy}</p>
        <h1 className="font-serif text-[26px]">
          {data.name}
          {data.className && <span className="ml-2 text-[15px] text-muted">{data.className}</span>}
        </h1>
      </header>
      {pushTarget && <ParentPushRow target={pushTarget} />}
      {(data.attendance.stats.rate !== null || data.attendance.prev.stats.rate !== null || data.attendance.stats.excused > 0) && <AttendCard attendance={data.attendance} />}
      <p className="rounded-2xl bg-surface p-4 text-[16px] leading-relaxed">{report.sentence}</p>
      <p className="text-[13px] text-muted">
        풀이 {report.attempts} · 정답률 {report.correctRate ?? "-"}% · 회차 {report.sessions.length}
      </p>
      {report.sessions.length > 0 && (
        <section className="rounded-2xl border border-line p-3">
          <Trend sessions={report.sessions} values={report.trend} />
        </section>
      )}
      {report.weak.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-semibold">보충할 개념</h2>
          <ul className="space-y-1.5">
            {report.weak.map((w) => (
              <li key={w.concept} className="flex justify-between rounded-xl bg-surface px-4 py-2.5 text-[15px]">
                <span>
                  {ref(w.concept)?.name} <span className="text-[12px] text-muted">{ref(w.concept)?.unit}</span>
                </span>
                <span>
                  <b className="text-marigold">{w.mastery}</b>
                  {w.classAvg !== null && <span className="text-muted"> · 반 {w.classAvg}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {now.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-semibold">개념별 숙달도</h2>
          <ul className="space-y-2">
            {now.map((c) => (
              <li key={c.id} className="space-y-1">
                <div className="flex justify-between text-[14px]">
                  <span>
                    {c.name} <span className="text-[12px] text-muted">{c.unit}</span>
                  </span>
                  <b>{report.now[c.id]}</b>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
                  <div className="h-full bg-marigold" style={{ width: `${report.now[c.id]}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.scores.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-semibold">회차</h2>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {data.scores.map((s) => (
              <li key={s.session} className="flex justify-between px-4 py-2.5 text-[15px]">
                <span>{s.session}</span>
                <span className="text-muted">
                  {s.right}/{s.total}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
