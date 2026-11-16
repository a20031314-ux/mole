import { ATTEND_LABELS, monthLabel, type AttendStatus } from "@/lib/record/attend";
import type { StudentAttendance } from "@/lib/record/client";

/** 상태별 칸 모양(토큰 색만). */
export const ATTEND_CELL: Record<AttendStatus, string> = {
  in: "bg-marigold text-night",
  late: "bg-marigold/40",
  out: "border border-muted text-muted",
  excused: "bg-line text-muted",
};

/**
 * 한 학생 이번 달 출석 — 관리자 학생 화면과 학부모 리포트가 같이 쓴다.
 * 출석률(큰 숫자) · 상태별 횟수 · 지난달 출석률 · 달력(날마다 상태 색).
 */
export function AttendCard({ attendance }: { attendance: StudentAttendance }) {
  const { month, today, days, stats, prev } = attendance;
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(4, 6));
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const counts = (["in", "late", "out", "excused"] as const).filter((s) => stats[s] > 0).map((s) => `${ATTEND_LABELS[s]} ${stats[s]}`);

  return (
    <section className="space-y-3 rounded-2xl border border-line p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] text-muted">{monthLabel(month)} 출석</h3>
        <p>
          <span className="text-[30px] font-semibold leading-none">{stats.rate ?? "-"}</span>
          <span className="text-[15px] text-muted">%</span>
        </p>
      </div>
      <p className="text-[13px] text-muted">
        {counts.join(" · ") || "기록 없음"}
        {prev.stats.rate !== null && ` · ${monthLabel(prev.month)} ${prev.stats.rate}%`}
      </p>
      <ol className="grid grid-cols-7 gap-1 text-center text-[12px]">
        {"일월화수목금토".split("").map((w) => (
          <li key={w} className="text-muted">
            {w}
          </li>
        ))}
        {Array.from({ length: first }, (_, i) => (
          <li key={`blank-${i}`} />
        ))}
        {Array.from({ length }, (_, i) => {
          const day = `${month}${String(i + 1).padStart(2, "0")}`;
          const status = days[day];
          return (
            <li
              key={day}
              title={status ? ATTEND_LABELS[status] : undefined}
              className={`flex aspect-square items-center justify-center rounded-lg ${status ? ATTEND_CELL[status] : day > today ? "text-line" : "text-muted"} ${day === today ? "ring-1 ring-ink" : ""}`}
            >
              {i + 1}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
