"use client";

import { useState } from "react";
import type { StructureFeatureView } from "@/lib/ideas/room";
import { actionName, featureName, groupActions, layoutMap, screensUsing } from "@/lib/ideas/structureView";
import { Button } from "../../ui";
import { MapBar, NodeBar, OwnerDot, OwnerTag, screenNode, type MapCtx } from "./common";

/**
 * 기능 구조도: 층 1 기능(모듈) · 층 2 함께 쓰는 기능 → 기능 안: 회원/관리자 동작 → 연결 기능 → 코드 파일.
 * focus = 모듈 id면 그 기능을, "모듈.동작"이면 그 기능을 열고 동작을 골라 둔다.
 */

const FILE_LABEL: Record<string, string> = { screen: "화면", api: "API", rules: "규칙", store: "저장", test: "테스트" };

export function FeatureMap({ ctx, focus }: { ctx: MapCtx; focus: string | null }) {
  const { view } = ctx;
  const features = view.structure?.features ?? [];
  const screens = view.structure?.screens ?? [];
  const owners = view.room.owners;
  const focusFeature = focus ? features.find((f) => f.id === focus.split(".")[0]) : undefined;
  const [openId, setOpenId] = useState<string | null>(focusFeature?.id ?? null);
  const [picked, setPicked] = useState<string | null>(focus && focus !== focusFeature?.id ? focus : null);
  const [selected, setSelected] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const [expanded, setExpanded] = useState<string[]>(() => (focus && focusFeature && focus.split(".").length > 2 ? [focus.split(".")[1]] : []));
  const mineIn = (f: StructureFeatureView) => owners[f.id] === view.me || f.actions.some((a) => owners[a.id] === view.me);
  const open = features.find((f) => f.id === openId) ?? null;
  const layout = layoutMap(features, view.card.title);
  const mineToggle = { on: mineOnly, toggle: () => setMineOnly(!mineOnly) };

  if (!open) {
    const sharedId = selected?.startsWith("shared:") ? selected.slice(7) : selected;
    const selFeature = features.find((f) => f.id === sharedId) ?? null;
    const selNode = layout.nodes.find((n) => n.id === selected);
    const uses = features.filter((f) => f.links.some((l) => l.to === sharedId)).map((f) => featureName(f).name);
    return (
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
        <MapBar ctx={ctx} trail={[{ label: view.card.title }]} mine={mineToggle} />
        <div className="relative w-full" style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
          <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox={`0 0 ${layout.width} ${layout.height}`} fill="none">
            {layout.edges.map((e, i) => {
              const lit = Boolean(selected) && (e.from === sharedId || e.to === selected);
              return (
                <path
                  key={i}
                  d={e.d}
                  className={e.kind === "link" && lit ? "stroke-marigold" : "stroke-line"}
                  strokeWidth={e.kind === "tree" ? 2 : lit ? 2 : 1.2}
                  strokeDasharray={e.kind === "link" ? "5 5" : undefined}
                  opacity={e.kind === "link" ? (lit ? 1 : 0) : 1}
                />
              );
            })}
          </svg>
          <span className="absolute text-[12px] text-muted" style={{ left: `${(8 / layout.width) * 100}%`, top: `${(layout.sharedTop / layout.height) * 100}%` }}>
            함께 쓰는 기능
          </span>
          {layout.nodes.map((n) => {
            const f = n.featureId ? features.find((x) => x.id === n.featureId) : null;
            const style = { left: `${(n.x / layout.width) * 100}%`, top: `${(n.y / layout.height) * 100}%`, width: `${(n.w / layout.width) * 100}%`, height: `${(n.h / layout.height) * 100}%` };
            if (n.layer === 0)
              return (
                <div key={n.id} className="absolute flex items-center justify-center rounded-2xl bg-marigold px-2 text-center text-[13px] font-semibold leading-tight text-night" style={style}>
                  {n.name}
                </div>
              );
            const isSel = selected === n.id;
            const lit = Boolean(selected) && !isSel && layout.edges.some((e) => e.kind === "link" && ((e.from === sharedId && e.to === n.id) || (e.from === n.featureId && e.to === selected)));
            const dim = (mineOnly && n.layer === 1 && !(f && mineIn(f))) || (Boolean(selected) && !isSel && !lit);
            return (
              <button
                key={n.id}
                className={`absolute flex items-center justify-center border bg-surface transition-opacity ${isSel ? "border-marigold" : f && mineIn(f) ? "border-marigold/60" : "border-line"} ${n.layer === 2 ? "rounded-full border-dashed px-3" : "rounded-2xl px-4"} ${dim ? "opacity-30" : ""}`}
                style={style}
                onClick={() => (isSel && n.layer === 1 && n.featureId ? setOpenId(n.featureId) : setSelected(isSel ? null : n.id))}
              >
                <span className={`w-full ${n.layer === 1 ? "line-clamp-2 break-keep pr-4 text-left text-[15px] font-semibold leading-tight" : "truncate text-center text-[13px] text-muted"}`}>{n.name}</span>
                {n.layer === 1 && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[16px] text-muted">›</span>}
                {n.layer === 1 && f && <OwnerDot view={view} nodeId={f.id} />}
              </button>
            );
          })}
        </div>
        {selNode && (
          <section className="space-y-3 rounded-2xl border border-marigold/60 bg-surface p-4">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[17px] font-semibold">{selNode.name}</h3>
                {selFeature && featureName(selFeature).sub && <p className="mt-0.5 truncate text-[12px] text-muted">{featureName(selFeature).sub}</p>}
              </div>
              {selFeature && <OwnerTag ctx={ctx} nodeId={selFeature.id} />}
            </div>
            {selFeature && (
              <dl className="grid grid-cols-3 gap-2 text-center">
                {(
                  [
                    ["동작", selFeature.actions.length],
                    ["연결", selFeature.links.length],
                    ["화면", screens.filter((s) => s.parts.some((p) => p.actions.some((a) => a.startsWith(`${selFeature.id}.`)))).length],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k} className="rounded-xl border border-line py-2">
                    <dd className="text-[16px] font-semibold">{v}</dd>
                    <dt className="text-[11px] text-muted">{k}</dt>
                  </div>
                ))}
              </dl>
            )}
            {uses.length > 0 && <p className="text-[13px] text-muted">쓰는 곳 · {uses.join(", ")}</p>}
            {selFeature && (
              <Button className="h-11 w-full" onClick={() => setOpenId(selFeature.id)}>
                들어가기
              </Button>
            )}
          </section>
        )}
      </div>
    );
  }

  const { name, sub } = featureName(open);
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-10">
      <MapBar
        ctx={ctx}
        trail={[
          {
            label: view.card.title,
            onClick: () => {
              setOpenId(null);
              setSelected(null);
            },
          },
          { label: name },
        ]}
        mine={mineToggle}
      />
      <section className="space-y-1 rounded-2xl border border-line bg-surface p-4">
        <h3 className="text-[18px] font-semibold">{name}</h3>
        {sub && <p className="text-[12px] text-muted">{sub}</p>}
        {open.description && (
          <details>
            <summary className="cursor-pointer text-[12px] text-muted">설명</summary>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{open.description}</p>
          </details>
        )}
        <NodeBar ctx={ctx} nodeRef={{ kind: "feature", id: open.id, label: name }} jump={[{ label: "전체에서 보기", onClick: () => ctx.go("whole", `feature:${open.id}`) }]} />
      </section>

      {[
        { title: "회원이 쓰는 것", list: open.actions.filter((a) => !a.admin) },
        { title: "관리자", list: open.actions.filter((a) => a.admin) },
      ]
        .filter((g) => g.list.length > 0)
        .map((g) => (
          <section key={g.title} className="space-y-2">
            <h4 className="text-[13px] text-muted">
              {g.title} {g.list.length}
            </h4>
            <ul className="ml-2 space-y-2 border-l-2 border-line pl-4">
              {groupActions(g.list.filter((a) => !mineOnly || owners[a.id] === view.me)).map((grp) => {
                const gid = grp.key;
                const isOpen = grp.key === "" || expanded.includes(gid) || grp.list.some((a) => a.id === picked);
                const items = (
                  <ul className={grp.key ? "ml-2 mt-2 space-y-2 border-l-2 border-line/60 pl-4" : "space-y-2"}>
                    {grp.list.map((a) => {
                      const isPicked = picked === a.id;
                      const label = actionName(a);
                      const used = screensUsing(a.id, screens);
                      return (
                        <li key={a.id} className={`relative rounded-xl border bg-surface px-3 py-2.5 ${isPicked ? "border-marigold" : "border-line"}`}>
                          <span aria-hidden="true" className="absolute -left-[18px] top-5 h-0.5 w-4 bg-line" />
                          <button className="relative flex w-full items-center gap-2 text-left" onClick={() => setPicked(isPicked ? null : a.id)}>
                            <span className="min-w-0 flex-1 truncate text-[14px]">{label}</span>
                            <code className="shrink-0 text-[11px] text-muted">{a.name}</code>
                          </button>
                          {owners[a.id] && !isPicked && <OwnerDot view={view} nodeId={a.id} />}
                          {isPicked && (
                            <NodeBar
                              ctx={ctx}
                              nodeRef={{ kind: "action", id: a.id, label }}
                              jump={used.slice(0, 2).map((u) => ({ label: `화면 · ${u.screen.label}`, onClick: () => ctx.go("screens", screenNode(u.screen.id)) }))}
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                );
                if (!grp.key) return <li key={`${g.title}:base`}>{items}</li>;
                return (
                  <li key={`${g.title}:${gid}`} className="relative">
                    <span aria-hidden="true" className="absolute -left-[18px] top-6 h-0.5 w-4 bg-line" />
                    <button
                      className="flex w-full items-center gap-2 rounded-xl border border-line bg-surface px-3 py-3 text-left"
                      onClick={() => setExpanded((x) => (x.includes(gid) ? x.filter((y) => y !== gid) : [...x, gid]))}
                    >
                      <span className="flex-1 text-[15px] font-semibold">{grp.label}</span>
                      <span className="text-[12px] text-muted">{grp.list.length}</span>
                      <span className={`text-muted transition-transform ${isOpen ? "rotate-90" : ""}`}>›</span>
                    </button>
                    {isOpen && items}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

      {open.links.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-[13px] text-muted">연결 기능</h4>
          <div className="flex flex-wrap gap-2">
            {open.links.map((l) => {
              const target = features.find((f) => f.id === l.to);
              return target ? (
                <button
                  key={l.to}
                  className="rounded-xl border border-dashed border-marigold px-3 py-1.5 text-[13px] text-marigold"
                  onClick={() => {
                    setOpenId(target.id);
                    setPicked(null);
                  }}
                >
                  {featureName(target).name} · {l.label}
                </button>
              ) : (
                <span key={l.to} className="rounded-xl border border-dashed border-line px-3 py-1.5 text-[13px] text-muted">
                  {l.label}
                </span>
              );
            })}
          </div>
        </section>
      )}

      {open.files.length > 0 && (
        <details className="space-y-2">
          <summary className="cursor-pointer text-[13px] text-muted">코드 {open.files.length}</summary>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {open.files.map((file) => (
              <li key={file.path} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className="w-12 shrink-0 text-muted">{FILE_LABEL[file.kind] ?? file.kind}</span>
                <code className="min-w-0 flex-1 truncate">{file.path}</code>
                {view.room.repo && (
                  <a className="shrink-0 text-marigold" href={`https://github.com/${view.room.repo}/blob/main/${file.path}`} target="_blank" rel="noreferrer">
                    열기
                  </a>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
