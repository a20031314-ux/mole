import { formatValue, type RecordEvent } from "@/lib/record/rules";

/**
 * 한 종목 회차별 꺾은선. 좋은 방향이 늘 위(작을수록 좋은 종목은 축을 뒤집음). goal = 목표 기준(만점 줄) 점선.
 * 관리자 학생 화면·학부모 리포트가 같이 쓴다. 토큰 색만.
 */
export function EventChart({ event, sessions, values, goal, average }: { event: RecordEvent; sessions: string[]; values: (number | null)[]; goal?: number | null; average?: number | null }) {
  const w = 320;
  const h = 150;
  const left = 22;
  const right = 22;
  const top = 22;
  const bottom = 24;
  const shown = values.filter((v): v is number => v !== null);
  const refs = [...shown, ...(goal !== null && goal !== undefined ? [goal] : []), ...(average !== null && average !== undefined ? [average] : [])];
  if (shown.length === 0) return <p className="py-8 text-center text-[13px] text-muted">-</p>;
  let lo = Math.min(...refs);
  let hi = Math.max(...refs);
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const padY = (hi - lo) * 0.12;
  lo -= padY;
  hi += padY;
  const step = sessions.length > 1 ? (w - left - right) / (sessions.length - 1) : 0;
  const x = (i: number) => (sessions.length > 1 ? left + i * step : w / 2);
  const t = (v: number) => (v - lo) / (hi - lo);
  const y = (v: number) => top + (1 - (event.better === "up" ? t(v) : 1 - t(v))) * (h - top - bottom);
  const points = values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
  const every = Math.max(1, Math.ceil(sessions.length / 6));

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`${event.name} 회차별 기록`}>
      {goal !== null && goal !== undefined && (
        <g>
          <line x1={left} x2={w - right} y1={y(goal)} y2={y(goal)} stroke="var(--marigold)" strokeDasharray="4 4" opacity="0.6" />
          <text x={w - right} y={y(goal) - 4} textAnchor="end" fontSize="10" fill="var(--marigold)">
            목표 {formatValue(goal, event, false)}
          </text>
        </g>
      )}
      {average !== null && average !== undefined && (
        <g>
          <line x1={left} x2={w - right} y1={y(average)} y2={y(average)} stroke="var(--muted)" strokeDasharray="2 4" opacity="0.7" />
          <text x={left} y={y(average) - 4} fontSize="10" fill="var(--muted)">
            반 평균
          </text>
        </g>
      )}
      <polyline fill="none" stroke="var(--ink)" strokeWidth="2" points={points.join(" ")} />
      {values.map((v, i) =>
        v === null ? null : (
          <g key={i}>
            <circle cx={x(i)} cy={y(v)} r="3.5" fill={i === values.length - 1 || values.slice(i + 1).every((n) => n === null) ? "var(--marigold)" : "var(--ink)"} />
            {(i % every === 0 || i === values.length - 1) && (
              <text x={x(i)} y={y(v) - 8} textAnchor="middle" fontSize="10" fill="var(--ink)">
                {formatValue(v, event, false)}
              </text>
            )}
          </g>
        ),
      )}
      {sessions.map((s, i) =>
        i % every === 0 || i === sessions.length - 1 ? (
          <text key={s} x={x(i)} y={h - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
            {s.length > 7 ? s.slice(0, 7) + "…" : s}
          </text>
        ) : null,
      )}
    </svg>
  );
}
