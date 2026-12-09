"use client";

import { useState } from "react";
import { roomApi, type RoomView } from "@/lib/ideas/client";
import type { StructureFeatureView } from "@/lib/ideas/room";
import { actionName, featureName, groupActions, layoutMap } from "@/lib/ideas/structureView";
import { Button, Chip, ErrorLine, Icon, inputClass } from "../ui";

/**
 * 프로젝트 방의 구조도 — 코드에서 뽑은 구조(public/structure.json, scripts/structure.ts)를 한 층씩 들어가며 본다.
 * 층 1: 기능(모듈) · 층 2: 하위 기능(동작) · 연결 기능 · 파일(코드 열기). 블록마다 맡은 사람, 내 것만 걸러 보기.
 */

const FILE_LABEL: Record<string, string> = { screen: "화면", api: "API", rules: "규칙", store: "저장", test: "테스트" };

export function StructureMap({ view, busy, run }: { view: RoomView; busy: boolean; run: (work: () => Promise<unknown>) => void }) {
  const id = view.card.id;
  const features = view.structure?.features ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const [url, setUrl] = useState(view.room.structureUrl);
  const [error, setError] = useState<unknown>(null);
  const names = new Map(view.members.map((m) => [m.id, m.name]));
  const owners = view.room.owners;
  const ownerOf = (nodeId: string) => (owners[nodeId] ? (names.get(owners[nodeId]) ?? "알 수 없음") : null);
  const mineIn = (f: StructureFeatureView) => owners[f.id] === view.me || f.actions.some((a) => owners[a.id] === view.me);
  const open = features.find((f) => f.id === openId) ?? null;
  const [selected, setSelected] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string[]>([]);
  const layout = layoutMap(features, view.card.title);
  const selectedInfo = (() => {
    if (!selected) return null;
    const sharedId = selected.startsWith("shared:") ? selected.slice(7) : selected;
    const feature = features.find((f) => f.id === sharedId) ?? null;
    const node = layout.nodes.find((n) => n.id === selected || n.id === `shared:${selected}` || n.featureId === selected);
    const uses = features.filter((f) => f.links.some((l) => l.to === sharedId)).map((f) => featureName(f).name);
    return { name: node?.name ?? selected, feature, uses };
  })();

  if (features.length === 0) {
    return (
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-8">
        <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://raw.githubusercontent.com/…/structure.json" />
        <div className="flex gap-2">
          <Button className="h-11 flex-1" disabled={busy || !url.trim()} onClick={() => run(() => roomApi.structureUrl(id, url))}>
            가져오기
          </Button>
          <Button tone="quiet" className="h-11" disabled={busy} onClick={() => run(() => roomApi.structureUrl(id, "self"))}>
            이 서비스
          </Button>
        </div>
        <ErrorLine error={error} />
      </div>
    );
  }

  const claim = (nodeId: string, on: boolean) =>
    run(async () => {
      try {
        await roomApi.owner(id, nodeId, on);
        setError(null);
      } catch (caught) {
        setError(caught);
        throw caught;
      }
    });

  const ownerTag = (nodeId: string) => {
    const owner = ownerOf(nodeId);
    const mine = owners[nodeId] === view.me;
    if (mine)
      return (
        <button className="shrink-0 rounded-full border border-marigold px-2.5 py-0.5 text-[12px] text-marigold" disabled={busy} onClick={() => claim(nodeId, false)}>
          내 것 · 놓기
        </button>
      );
    if (owner) return <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted">{owner}</span>;
    return (
      <button className="shrink-0 rounded-full border border-dashed border-line px-2.5 py-0.5 text-[12px] text-muted" disabled={busy} onClick={() => claim(nodeId, true)}>
        맡기
      </button>
    );
  };

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
      <div className="flex items-center gap-2 text-[15px]">
        <button
          className={open ? "text-muted" : "font-semibold"}
          onClick={() => {
            setOpenId(null);
            setSelected(null);
          }}
        >
          전체
        </button>
        {open && (
          <>
            <span className="text-muted">›</span>
            <span className="truncate font-semibold">{featureName(open).name}</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Chip on={mineOnly} onClick={() => setMineOnly(!mineOnly)}>
            내 것만
          </Chip>
          <button aria-label="다시 가져오기" className="text-muted" disabled={busy} onClick={() => run(() => roomApi.refreshStructure(id))}>
            <Icon.refresh className="h-5 w-5" />
          </button>
        </div>
      </div>
      <ErrorLine error={error} />

      {!open && (
        <>
          <div className="relative w-full" style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
            <svg aria-hidden="true" className="absolute inset-0 h-full w-full" viewBox={`0 0 ${layout.width} ${layout.height}`} fill="none">
              {layout.edges.map((e, i) => {
                const lit = Boolean(selected) && (e.from === selected || e.to === selected || e.to === `shared:${selected}`);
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
              const mine = f ? mineIn(f) : false;
              const key = n.layer === 2 && !n.featureId ? n.id : (n.featureId ?? n.id);
              const isSel = selected === key;
              const lit =
                Boolean(selected) &&
                !isSel &&
                layout.edges.some((e) => e.kind === "link" && ((e.from === selected && e.to === n.id) || (e.from === n.featureId && (e.to === selected || e.to === `shared:${selected}`))));
              const dim = (mineOnly && n.layer === 1 && !mine) || (Boolean(selected) && n.layer > 0 && !isSel && !lit);
              const style = { left: `${(n.x / layout.width) * 100}%`, top: `${(n.y / layout.height) * 100}%`, width: `${(n.w / layout.width) * 100}%`, height: `${(n.h / layout.height) * 100}%` };
              if (n.layer === 0)
                return (
                  <div key={n.id} className="absolute flex items-center justify-center rounded-2xl bg-marigold px-2 text-center text-[13px] font-semibold leading-tight text-night" style={style}>
                    {n.name}
                  </div>
                );
              return (
                <button
                  key={n.id}
                  className={`absolute flex flex-col justify-center rounded-2xl border px-4 text-left transition-opacity ${isSel ? "border-marigold bg-surface" : mine ? "border-marigold/60 bg-surface" : "border-line bg-surface"} ${n.layer === 2 ? "rounded-full border-dashed px-3" : ""} ${dim ? "opacity-30" : ""}`}
                  style={style}
                  onClick={() => (isSel && n.featureId ? setOpenId(n.featureId) : setSelected(key))}
                >
                  <span className={`truncate ${n.layer === 1 ? "pr-6 text-[16px] font-semibold" : "text-center text-[13px] text-muted"}`}>{n.name}</span>
                  {n.layer === 1 && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[16px] text-muted">›</span>}
                  {n.layer === 1 && f && owners[f.id] && (
                    <span
                      aria-label={`담당 ${ownerOf(f.id)}`}
                      className={`absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-night ${owners[f.id] === view.me ? "bg-marigold" : "bg-ink"}`}
                    >
                      {(ownerOf(f.id) ?? "?").slice(0, 1)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {selectedInfo && (
            <section className="space-y-3 rounded-2xl border border-marigold/60 bg-surface p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[17px] font-semibold">{selectedInfo.name}</h3>
                  {selectedInfo.feature && <p className="mt-0.5 truncate text-[12px] text-muted">{featureName(selectedInfo.feature).sub}</p>}
                </div>
                {selectedInfo.feature && ownerTag(selectedInfo.feature.id)}
              </div>
              {selectedInfo.feature && (
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {[
                    ["하위", selectedInfo.feature.actions.length],
                    ["연결", selectedInfo.feature.links.length],
                    ["파일", selectedInfo.feature.files.length],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl border border-line py-2">
                      <dd className="text-[16px] font-semibold">{v}</dd>
                      <dt className="text-[11px] text-muted">{k}</dt>
                    </div>
                  ))}
                </dl>
              )}
              {selectedInfo.uses.length > 0 && <p className="text-[13px] text-muted">쓰는 곳 · {selectedInfo.uses.join(", ")}</p>}
              {selectedInfo.feature && (
                <Button className="h-11 w-full" onClick={() => setOpenId(selectedInfo.feature!.id)}>
                  들어가기
                </Button>
              )}
            </section>
          )}
        </>
      )}
      {open && (
        <div className="space-y-5">
          <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-[17px] font-semibold">{featureName(open).name}</h3>
              {ownerTag(open.id)}
            </div>
            <p className="text-[12px] text-muted">{featureName(open).sub}</p>
            {open.description && (
              <details>
                <summary className="cursor-pointer text-[12px] text-muted">설명</summary>
                <p className="mt-1 text-[13px] leading-relaxed text-muted">{open.description}</p>
              </details>
            )}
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
                    const gid = `${g.title}:${grp.key}`;
                    const isOpen = grp.key === "" || expanded.includes(gid);
                    const items = (
                      <ul className={grp.key ? "ml-2 mt-2 space-y-2 border-l-2 border-line/60 pl-4" : "space-y-2"}>
                        {grp.list.map((a) => (
                          <li key={a.id} className="relative flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
                            <span aria-hidden="true" className="absolute -left-[18px] top-1/2 h-0.5 w-4 bg-line" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[14px]">{actionName(a)}</span>
                              <code className="text-[11px] text-muted">{a.name}</code>
                            </span>
                            {ownerTag(a.id)}
                          </li>
                        ))}
                      </ul>
                    );
                    if (!grp.key) return <li key={gid}>{items}</li>;
                    return (
                      <li key={gid} className="relative">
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
                    <button key={l.to} className="rounded-xl border border-dashed border-marigold px-3 py-1.5 text-[13px] text-marigold" onClick={() => setOpenId(target.id)}>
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
              <summary className="cursor-pointer text-[13px] text-muted">파일 {open.files.length}</summary>
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {open.files.map((file) => (
                  <li key={file.path} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                    <span className="w-12 shrink-0 text-muted">{FILE_LABEL[file.kind] ?? file.kind}</span>
                    <code className="min-w-0 flex-1 truncate">{file.path}</code>
                    {view.room.repo && (
                      <a className="shrink-0 text-marigold" href={`https://github.com/${view.room.repo}/blob/main/${file.path}`} target="_blank" rel="noreferrer">
                        코드
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
