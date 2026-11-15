/** 회차별 평균 숙달도 꺾은선(관리자 학생 화면·학부모 리포트 같이 씀). 토큰 색만. */
export function Trend({ sessions, values }: { sessions: string[]; values: (number | null)[] }) {
  const w = 320;
  const h = 140;
  const pad = 40;
  const step = sessions.length > 1 ? (w - pad * 2) / (sessions.length - 1) : 0;
  const x = (i: number) => (sessions.length > 1 ? pad + i * step : w / 2);
  const y = (v: number) => h - 24 - (v / 100) * (h - 44);
  const points = values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="회차별 평균 숙달도">
      {[50, 100].map((v) => (
        <line key={v} x1="20" x2={w - 8} y1={y(v)} y2={y(v)} stroke="var(--line)" />
      ))}
      <polyline fill="none" stroke="var(--marigold)" strokeWidth="2.5" points={points.join(" ")} />
      {values.map((v, i) =>
        v === null ? null : (
          <g key={i}>
            <circle cx={x(i)} cy={y(v)} r="3.5" fill="var(--marigold)" />
            <text x={x(i)} y={y(v) - 8} textAnchor="middle" fontSize="10" fill="var(--ink)">
              {v}
            </text>
          </g>
        ),
      )}
      {sessions.map((s, i) => (
        <text key={s} x={x(i)} y={h - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
          {s.length > 8 ? s.slice(0, 8) + "…" : s}
        </text>
      ))}
    </svg>
  );
}
