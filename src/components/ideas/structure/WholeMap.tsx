"use client";

import { useState } from "react";
import { featureName, layoutWhole, neighbors } from "@/lib/ideas/structureView";
import { Button } from "../../ui";
import { MapBar, NodeBar, OwnerDot, screenNode, type MapCtx } from "./common";

/**
 * 전체 구조도: 화면 → 기능 → 함께 쓰는 기능을 한 장에. 하나를 고르면 이어진 것만 밝게, 아래에서 그 구조도로 들어간다.
 * focus = "screen:<화면>" · "feature:<모듈>" · "shared:<모듈>".
 */
export function WholeMap({ ctx, focus }: { ctx: MapCtx; focus: string | null }) {
  const { view } = ctx;
  const screens = view.structure?.screens ?? [];
  const features = view.structure?.features ?? [];
  const layout = layoutWhole(screens, features);
  const [selected, setSelected] = useState<string | null>(focus && layout.nodes.some((n) => n.id === focus) ? focus : null);
  const near = selected ? neighbors(layout.edges, selected) : null;
  const sel = layout.nodes.find((n) => n.id === selected) ?? null;
  const ownerId = (n: { kind: string; ref: string }) => (n.kind === "screen" ? screenNode(n.ref) : n.ref);
  const selFeature = sel && sel.kind !== "screen" ? features.find((f) => f.id === sel.ref) : undefined;

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
      <MapBar ctx={ctx} trail={[{ label: view.card.title }]} />
      <div className="relative w-full" style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox={`0 0 ${layout.width} ${layout.height}`} fill="none">
          {layout.edges.map((e, i) => {
            const lit = selected !== null && (e.from === selected || e.to === selected);
            return <path key={i} d={e.d} className={lit ? "stroke-marigold" : "stroke-line"} strokeWidth={lit ? 2 : 1.2} opacity={selected && !lit ? 0.25 : 1} />;
          })}
        </svg>
        {layout.columns.map((c) => (
          <span key={c.label} className="absolute truncate text-[12px] text-muted" style={{ left: `${(c.x / layout.width) * 100}%`, top: 0, width: `${(c.w / layout.width) * 100}%` }}>
            {c.label}
          </span>
        ))}
        {layout.nodes.map((n) => {
          const isSel = n.id === selected;
          const dim = near !== null && !near.has(n.id);
          const shape = n.kind === "screen" ? "rounded-lg" : n.kind === "feature" ? "rounded-2xl" : "rounded-full border-dashed";
          return (
            <button
              key={n.id}
              className={`absolute flex items-center justify-center border bg-surface px-2 transition-opacity ${shape} ${isSel ? "border-marigold" : "border-line"} ${dim ? "opacity-25" : ""}`}
              style={{ left: `${(n.x / layout.width) * 100}%`, top: `${(n.y / layout.height) * 100}%`, width: `${(n.w / layout.width) * 100}%`, height: `${(n.h / layout.height) * 100}%` }}
              onClick={() => setSelected(isSel ? null : n.id)}
            >
              <span className={`line-clamp-2 break-keep text-center text-[12px] leading-tight ${n.kind === "shared" ? "text-muted" : "font-semibold"}`}>{n.name}</span>
              {n.kind !== "shared" && <OwnerDot view={view} nodeId={ownerId(n)} />}
            </button>
          );
        })}
      </div>
      {sel && (
        <section className="space-y-2 rounded-2xl border border-marigold/60 bg-surface p-4">
          <h3 className="truncate text-[17px] font-semibold">{sel.name}</h3>
          {selFeature && featureName(selFeature).sub && <p className="truncate text-[12px] text-muted">{featureName(selFeature).sub}</p>}
          {(sel.kind === "screen" || selFeature) && (
            <Button className="h-11 w-full" onClick={() => (sel.kind === "screen" ? ctx.go("screens", screenNode(sel.ref)) : ctx.go("features", sel.ref))}>
              {sel.kind === "screen" ? "화면 구조도에서 열기" : "기능 구조도에서 열기"}
            </Button>
          )}
          {sel.kind !== "shared" && (
            <NodeBar ctx={ctx} nodeRef={{ kind: sel.kind === "screen" ? "screen" : "feature", id: ownerId(sel), label: sel.name }} />
          )}
        </section>
      )}
    </div>
  );
}
