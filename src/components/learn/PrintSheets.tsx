"use client";

import { useEffect, useState } from "react";
import { learnApi, type SheetDetail } from "@/lib/learn/client";
import { errorText } from "../ui";
import { GraphView } from "./GraphView";

/**
 * 시험지 인쇄 화면. 한 장 = 한 쪽(학생마다 쪽 나눔), answers=1이면 시험지마다 정답·해설 쪽을 붙인다.
 * 화면에서는 토큰 색, 종이에서는 검정 글씨·흰 바탕(인쇄 전용 규칙만 색을 직접 쓴다).
 */
const CHOICE = "①②③④⑤⑥⑦⑧";

export function PrintSheets() {
  const [data, setData] = useState<{ academy: string; sheets: SheetDetail[] } | null>(null);
  // 데이터가 오기 전에는 "…"만 그리므로 서버·브라우저 첫 화면이 같다.
  const [answers] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("answers") === "1");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const batch = query.get("batch") ?? undefined;
    const ids = (query.get("ids") ?? "").split(",").filter(Boolean);
    learnApi.getSheets(batch ? { batch } : { ids }).then(setData, (e) => setError(errorText(e)));
  }, []);

  if (error) return <p className="p-8 text-muted">{error}</p>;
  if (!data) return <p className="p-8 text-muted">…</p>;
  if (data.sheets.length === 0) return <p className="p-8 text-muted">시험지 없음</p>;

  return (
    <div className="print-root mx-auto max-w-[210mm] px-6 py-8">
      <style>{`
        @page { size: A4; margin: 14mm 14mm 16mm; }
        @media print {
          .no-print { display: none !important; }
          .print-root { max-width: none; padding: 0; }
          .print-root, .print-root * { color: #000 !important; background: transparent !important; border-color: #999 !important; }
          body { background: #fff !important; }
        }
        .sheet-page { break-after: page; }
        .sheet-page:last-child { break-after: auto; }
        .q { break-inside: avoid; }
      `}</style>
      <div className="no-print mb-6 flex items-center gap-3">
        <button className="h-11 rounded-full bg-marigold px-6 font-semibold text-night" onClick={() => window.print()}>
          인쇄 · PDF 저장
        </button>
        <span className="text-[14px] text-muted">
          {data.sheets.length}장{answers ? " · 정답지 포함" : ""}
        </span>
      </div>
      {data.sheets.map((sheet) => (
        <div key={sheet.id}>
          <section className="sheet-page space-y-5 pb-8">
            <header className="flex items-end justify-between gap-4 border-b-2 border-line pb-3">
              <div>
                <p className="text-[13px] text-muted">{data.academy}</p>
                <h1 className="font-serif text-[24px]">{sheet.title}</h1>
              </div>
              <div className="text-right text-[15px]">
                <p>
                  이름 <b className="inline-block min-w-24 border-b border-line">{sheet.studentName}</b>
                </p>
                <p className="mt-1 text-[13px] text-muted">
                  {new Date(sheet.at).toLocaleDateString("ko-KR")} · {sheet.items.length}문항
                </p>
              </div>
            </header>
            <ol className="space-y-6">
              {sheet.items.map((item, i) => {
                const p = sheet.problems[item.problem];
                return (
                  <li key={item.problem} className="q flex gap-3">
                    <span className="w-7 shrink-0 text-[16px] font-semibold">{i + 1}.</span>
                    <div className="flex-1 space-y-2">
                      <p className="whitespace-pre-wrap text-[16px] leading-relaxed">{p.text}</p>
                      <GraphView source={p.graph} width={260} />
                      {p.choices.length > 0 ? (
                        <p className="flex flex-wrap gap-x-6 gap-y-1 text-[15px]">
                          {p.choices.map((c, j) => (
                            <span key={j}>
                              {CHOICE[j]} {c}
                            </span>
                          ))}
                        </p>
                      ) : (
                        <div className="h-16 border-b border-dashed border-line" aria-hidden />
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
          {answers && (
            <section className="sheet-page space-y-4 pb-8">
              <header className="border-b-2 border-line pb-3">
                <p className="text-[13px] text-muted">{data.academy}</p>
                <h1 className="font-serif text-[22px]">
                  {sheet.title} 정답·해설 {sheet.studentName && <span className="text-[16px] text-muted">· {sheet.studentName}</span>}
                </h1>
              </header>
              <ol className="space-y-3">
                {sheet.items.map((item, i) => {
                  const p = sheet.problems[item.problem];
                  return (
                    <li key={item.problem} className="q flex gap-3 text-[14px]">
                      <span className="w-7 shrink-0 font-semibold">{i + 1}.</span>
                      <div className="flex-1">
                        <p>
                          정답 <b>{p.answer}</b>
                        </p>
                        {p.steps.length > 0 && <p className="mt-0.5 text-muted">{p.steps.map((step, j) => (j === 0 ? step : step.startsWith("=") ? ` ${step}` : ` → ${step}`)).join("")}</p>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>
      ))}
    </div>
  );
}
