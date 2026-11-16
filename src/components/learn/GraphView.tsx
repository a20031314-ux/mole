import type { ReactNode, SVGProps } from "react";
import { drawGraph, parseGraph, type GraphDraw } from "@/lib/learn/graph";

/**
 * 문제 그래프 — 글로 적은 설명(`src/lib/learn/graph.ts`)을 좌표평면으로 그린다.
 * 색은 글자색(currentColor)만 써서 화면에서는 토큰 색, 인쇄에서는 검정으로 나온다.
 * 못 읽는 설명이면 아무것도 그리지 않는다(저장할 때 이미 막는다).
 */
export function GraphView({ source, width = 320, className = "" }: { source: string | undefined; width?: number; className?: string }) {
  if (!source) return null;
  const { spec } = parseGraph(source);
  if (!spec) return null;
  return <GraphPicture draw={drawGraph(spec, width)} className={className} />;
}

/** 계산된 그림(drawGraph 결과) → SVG. 그래프 도구도 같은 그림에 손가락 처리만 얹는다. */
export function GraphPicture({ draw: g, className = "", children, ...props }: { draw: GraphDraw; className?: string; children?: ReactNode } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox={`0 0 ${g.width} ${g.height}`}
      width={g.width}
      height={g.height}
      className={`block h-auto max-w-full text-ink ${className}`}
      role="img"
      aria-label="그래프"
      {...props}
    >
      <defs>
        <marker id="graph-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M2 1L8 5L2 9" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </marker>
      </defs>
      <g fill="currentColor" fillOpacity={0.16}>
        {g.shades.map((d, i) => (
          <path key={i} d={d} stroke="none" />
        ))}
      </g>
      <g stroke="currentColor" strokeOpacity={0.55} strokeWidth={1}>
        {g.axes.map((a, i) => (
          <line key={i} x1={a.x1} y1={a.y1} x2={a.x2} y2={a.y2} markerEnd="url(#graph-arrow)" />
        ))}
      </g>
      <g fill="currentColor" fillOpacity={0.7} fontSize={10}>
        {g.ticks.map((t, i) => (
          <text key={i} x={t.x} y={t.y} textAnchor={t.anchor}>
            {t.text}
          </text>
        ))}
        {g.axes.map((a, i) => (
          <text key={`l${i}`} x={a.lx} y={a.ly} fontSize={12} fontStyle="italic" textAnchor="middle">
            {a.label}
          </text>
        ))}
        {g.origin && (
          <text x={g.origin.x} y={g.origin.y} textAnchor="end" fontSize={11} fontStyle="italic">
            O
          </text>
        )}
      </g>
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        {g.lines.map((l, i) => (
          <path key={i} d={l.d} strokeWidth={l.strong ? 1.8 : 1.1} strokeDasharray={l.dashed ? "4 3" : undefined} strokeOpacity={l.strong ? 1 : 0.75} className={l.accent ? "text-marigold" : undefined} />
        ))}
      </g>
      <g fill="currentColor">
        {g.points.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.accent ? 4 : 3} className={p.accent ? "text-marigold" : undefined} />
        ))}
        {g.labels.map((l, i) => (
          <text key={i} x={l.x} y={l.y} textAnchor={l.anchor} className={l.accent ? "text-marigold" : undefined} fontSize={l.strong ? 13 : 11} fontWeight={l.strong ? 600 : 400} fontStyle={l.strong ? "italic" : undefined}>
            {l.text}
          </text>
        ))}
      </g>
      {children}
    </svg>
  );
}
