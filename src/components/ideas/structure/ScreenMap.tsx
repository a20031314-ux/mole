"use client";

import { useState } from "react";
import type { StructureScreenView } from "@/lib/ideas/room";
import { actionIndex, actionName, featureName } from "@/lib/ideas/structureView";
import { MapBar, NodeBar, OwnerDot, imageSrc, screenNode, type MapCtx } from "./common";

/**
 * 화면 구조도: 앱 지도(화면 캡처) → 화면(캡처 크게 + 구역) → 요소(그 구역이 부르는 동작) → 기능 구조도로.
 * focus = "screen.<화면>"이면 그 화면을 열고 시작.
 * 화면 그림을 누르면 데모가 그 탭으로 열린다(데모가 있고 화면에 open이 있을 때). 이름을 누르면 화면 안 구역.
 */
export function ScreenMap({ ctx, focus }: { ctx: MapCtx; focus: string | null }) {
  const { view } = ctx;
  const screens = view.structure?.screens ?? [];
  const features = view.structure?.features ?? [];
  const index = actionIndex(features);
  const [openId, setOpenId] = useState<string | null>(focus?.startsWith("screen.") ? focus.slice(7) : null);
  const [picked, setPicked] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const open = screens.find((s) => s.id === openId) ?? null;
  const mine = (s: StructureScreenView) => view.room.owners[screenNode(s.id)] === view.me;
  const mineToggle = { on: mineOnly, toggle: () => setMineOnly(!mineOnly) };

  if (!open) {
    return (
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
        <MapBar ctx={ctx} trail={[{ label: view.card.title }]} mine={mineToggle} />
        <ul className="grid grid-cols-2 gap-3">
          {screens.map((s) => (
            <li key={s.id} className={`relative ${mineOnly && !mine(s) ? "opacity-30" : ""}`}>
              <button
                aria-label={ctx.demo && s.open ? `${s.label} 데모로 열기` : s.label}
                className="block w-full text-left"
                onClick={() => (ctx.demo && s.open ? ctx.demo(s) : setOpenId(s.id))}
              >
                <span className={`block aspect-[3/4] overflow-hidden rounded-2xl border bg-surface ${mine(s) ? "border-marigold/70" : "border-line"}`}>
                  {s.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
                    <img src={imageSrc(view, s.image)} alt="" className="h-full w-full object-cover object-top" />
                  ) : (
                    <span className="flex h-full items-center justify-center text-[13px] text-muted">캡처 없음</span>
                  )}
                </span>
              </button>
              <button className="mt-1.5 flex w-full items-center gap-1 text-left text-[15px] font-semibold" onClick={() => setOpenId(s.id)}>
                <span className="truncate">{s.label}</span>
                <span className="text-muted">›</span>
              </button>
              <OwnerDot view={view} nodeId={screenNode(s.id)} />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const screenRef = { kind: "screen" as const, id: screenNode(open.id), label: open.label };
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
      <MapBar ctx={ctx} trail={[{ label: view.card.title, onClick: () => setOpenId(null) }, { label: open.label }]} />
      <section className="rounded-2xl border border-line bg-surface p-3">
        <div className="flex gap-3">
          {open.image && (
            // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
            <img src={imageSrc(view, open.image)} alt="" className="w-[44%] shrink-0 rounded-xl border border-line" />
          )}
          <div className="flex min-w-0 flex-1 flex-col">
            <h3 className="truncate text-[18px] font-semibold">{open.label}</h3>
            <p className="mt-1 text-[12px] text-muted">
              구역 {open.parts.length} · 요소 {open.parts.reduce((n, p) => n + p.actions.length, 0)}
            </p>
          </div>
        </div>
        <NodeBar ctx={ctx} nodeRef={screenRef} jump={[...(ctx.demo && open.open ? [{ label: "데모로 열기", onClick: () => ctx.demo?.(open) }] : []), { label: "전체에서 보기", onClick: () => ctx.go("whole", `screen:${open.id}`) }]} />
      </section>

      {open.parts.map((part) => (
        <section key={part.id} className="space-y-2">
          <h4 className="flex items-center gap-2 text-[13px] text-muted">
            <span className="text-ink">{part.label}</span>
            <span>{part.actions.length}</span>
          </h4>
          {part.actions.length === 0 ? (
            <p className="ml-2 border-l-2 border-line pl-4 text-[13px] text-muted">표시만</p>
          ) : (
            <ul className="ml-2 space-y-2 border-l-2 border-line pl-4">
              {part.actions.map((actionId) => {
                const hit = index.get(actionId);
                const key = `${part.id}:${actionId}`;
                const label = hit ? actionName(hit.action) : actionId;
                const isPicked = picked === key;
                return (
                  <li key={key} className={`relative rounded-xl border bg-surface px-3 py-2.5 ${isPicked ? "border-marigold" : "border-line"}`}>
                    <span aria-hidden="true" className="absolute -left-[18px] top-5 h-0.5 w-4 bg-line" />
                    <button className="flex w-full items-center gap-2 text-left" onClick={() => setPicked(isPicked ? null : key)}>
                      <span className="min-w-0 flex-1 truncate text-[14px]">{label}</span>
                      {hit?.action.admin && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">관리</span>}
                      <span className="shrink-0 text-[12px] text-muted">{hit ? featureName(hit.feature).name : "공용"}</span>
                    </button>
                    {isPicked && (
                      <NodeBar
                        ctx={ctx}
                        nodeRef={{ kind: "action", id: actionId, label }}
                        jump={hit ? [{ label: "기능에서 보기", onClick: () => ctx.go("features", actionId) }] : []}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
