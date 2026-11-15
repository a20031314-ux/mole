import { formatValue, type EventSummary, type RecordEvent, type ScoreCard } from "@/lib/record/rules";
import { EventChart } from "./EventChart";

/**
 * 학생 기록 리포트 본문 — 관리자 학생 화면과 학부모 리포트가 같이 쓴다.
 * 문장 → 목표 점수(종목별 점수 막대·다음 줄까지) → 종목 카드(최근·최고·변화, 추이, 반 평균·목표 점선).
 */
export function RecordReport({
  events,
  sessions,
  summaries,
  classAverages,
  score,
  standardName,
  goals,
  sentence,
  wide,
}: {
  events: RecordEvent[];
  sessions: string[];
  summaries: EventSummary[];
  classAverages: Record<string, number | null>;
  score: ScoreCard | null;
  standardName: string | null;
  /** 종목 → 목표 점선 값. */
  goals: Record<string, number | null>;
  sentence: string;
  wide?: boolean;
}) {
  const byId = new Map(events.map((e) => [e.id, e]));
  const measured = summaries.filter((s) => s.latest !== null);

  return (
    <div className="space-y-4">
      <p className="rounded-2xl bg-surface p-4 text-[16px] leading-relaxed">{sentence}</p>

      {score && (
        <section className="space-y-3 rounded-2xl border border-line p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-[15px] text-muted">{standardName}</h3>
            <p>
              <span className="text-[30px] font-semibold leading-none">{score.total}</span>
              <span className="text-[15px] text-muted"> / {score.max}</span>
            </p>
          </div>
          <ul className={`grid gap-x-6 gap-y-2.5 ${wide ? "sm:grid-cols-2" : ""}`}>
            {score.events.map((row) => {
              const event = byId.get(row.event);
              if (!event) return null;
              const focus = score.focus.includes(row.event);
              return (
                <li key={row.event} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[14px]">
                    <span className={focus ? "font-semibold text-marigold" : ""}>
                      {event.name}
                      {focus && <span className="ml-1.5 rounded-full border border-marigold px-1.5 text-[11px]">집중</span>}
                    </span>
                    <span className="text-muted">
                      {formatValue(row.value, event)} · <span className="text-ink">{row.points}</span>/{row.max}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-surface">
                    <div className="h-full rounded-full bg-marigold" style={{ width: `${row.max ? Math.round((row.points / row.max) * 100) : 0}%` }} />
                  </div>
                  {row.next && Number.isFinite(row.next.gap) && (
                    <p className="text-[12px] text-muted">
                      {formatValue(row.next.value, event)}이면 {row.next.points}점 · {formatValue(row.next.gap, event)} 남음
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {measured.length > 0 && (
        <div className={`grid gap-3 ${wide ? "sm:grid-cols-2 lg:grid-cols-3" : ""}`}>
          {summaries.map((s) => {
            const event = byId.get(s.event);
            if (!event || s.latest === null) return null;
            return (
              <section key={s.event} className="space-y-1 rounded-2xl border border-line p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="truncate text-[15px] font-semibold">{event.name}</h3>
                  {s.change !== null && s.change !== 0 && (
                    <span className={`text-[13px] ${s.change > 0 ? "text-marigold" : "text-muted"}`}>
                      {s.change > 0 ? "▲" : "▼"} {formatValue(Math.abs(s.change), event)}
                    </span>
                  )}
                </div>
                <p className="text-[13px] text-muted">
                  최근 <span className="text-ink">{formatValue(s.latest, event)}</span> · 최고 {formatValue(s.best, event)}
                </p>
                <EventChart event={event} sessions={sessions} values={s.series} goal={goals[s.event]} average={classAverages[s.event]} />
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
