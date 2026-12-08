/**
 * 달마다 꺾은선 둘(main = 강조색 실선, base = 흐린 점선). 공동창업 프로젝트의 내 지분 가치 ↔ 넣은 돈, 순자산 추이.
 * 값은 원, 축 글자는 만 원. 토큰 색만(text-marigold·text-muted·border-line).
 */
export function VentureChart({ labels, main, base }: { labels: string[]; main: number[]; base?: number[] }) {
  const w = 320;
  const h = 150;
  const left = 40;
  const right = 14;
  const top = 14;
  const bottom = 24;
  if (main.length === 0) return null;
  const all = [...main, ...(base ?? [])];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (hi - lo < 1) {
    lo -= 10_000;
    hi += 10_000;
  }
  const pad = (hi - lo) * 0.12;
  lo -= pad;
  hi += pad;
  const x = (i: number) => (labels.length > 1 ? left + (i * (w - left - right)) / (labels.length - 1) : (left + w - right) / 2);
  const y = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (h - top - bottom);
  const line = (values: number[]) => values.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const man = (v: number) => `${Math.round(v / 10_000).toLocaleString("ko-KR")}`;
  const lastLabelEvery = labels.length > 6 ? 2 : 1;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`${labels[0]}부터 ${labels[labels.length - 1]}까지`}>
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={left} x2={w - right} y1={y(t)} y2={y(t)} className="stroke-line" strokeWidth={1} />
          <text x={left - 6} y={y(t) + 4} textAnchor="end" className="fill-muted" fontSize={10}>
            {man(t)}
          </text>
        </g>
      ))}
      {labels.map((label, i) =>
        i % lastLabelEvery === 0 || i === labels.length - 1 ? (
          <text key={label + i} x={x(i)} y={h - 6} textAnchor="middle" className="fill-muted" fontSize={10}>
            {label}
          </text>
        ) : null,
      )}
      {base && base.length > 0 && <path d={line(base)} fill="none" className="stroke-muted" strokeWidth={1.5} strokeDasharray="4 4" />}
      <path d={line(main)} fill="none" className="stroke-marigold" strokeWidth={2.5} strokeLinejoin="round" />
      <circle cx={x(main.length - 1)} cy={y(main[main.length - 1])} r={3.5} className="fill-marigold" />
    </svg>
  );
}
