"use client";

import { useState } from "react";
import { roomApi, type RoomView } from "@/lib/ideas/client";
import type { StructureFeatureView } from "@/lib/ideas/room";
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
        <button className={open ? "text-muted" : "font-semibold"} onClick={() => setOpenId(null)}>
          전체
        </button>
        {open && (
          <>
            <span className="text-muted">›</span>
            <span className="truncate font-semibold">{open.label}</span>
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
        <ul className="grid grid-cols-1 gap-3">
          {features.map((f) => {
            const mine = mineIn(f);
            const dim = mineOnly && !mine;
            return (
              <li key={f.id}>
                <button
                  className={`w-full space-y-2 rounded-2xl border bg-surface p-4 text-left ${mine ? "border-marigold" : "border-line"} ${dim ? "opacity-35" : ""}`}
                  onClick={() => setOpenId(f.id)}
                >
                  <span className="flex items-center gap-2">
                    <span className="flex-1 truncate text-[16px] font-semibold">{f.label}</span>
                    {ownerOf(f.id) && <span className="text-[12px] text-muted">{ownerOf(f.id)}</span>}
                  </span>
                  {f.summary && <span className="line-clamp-2 block text-[13px] text-muted">{f.summary}</span>}
                  <span className="flex flex-wrap gap-1.5 text-[12px] text-muted">
                    {f.tabs.map((t) => (
                      <span key={t.id} className="rounded-md border border-line px-2 py-0.5">
                        탭 {t.label}
                      </span>
                    ))}
                    <span className="rounded-md border border-line px-2 py-0.5">하위 {f.actions.length}</span>
                    {f.links.length > 0 && <span className="rounded-md border border-line px-2 py-0.5">연결 {f.links.length}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <div className="space-y-5">
          <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              <h3 className="flex-1 text-[17px] font-semibold">{open.label}</h3>
              {ownerTag(open.id)}
            </div>
            {open.description && <p className="text-[13px] leading-relaxed text-muted">{open.description}</p>}
          </section>

          <section className="space-y-2">
            <h4 className="text-[13px] text-muted">하위 기능 {open.actions.length}</h4>
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {open.actions
                .filter((a) => !mineOnly || owners[a.id] === view.me)
                .map((a) => (
                  <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[14px]">
                        <code>{a.name}</code>
                        {a.admin && <span className="text-[11px] text-muted">관리자</span>}
                      </span>
                      {a.note && <span className="mt-0.5 block text-[12px] text-muted">{a.note}</span>}
                    </span>
                    {ownerTag(a.id)}
                  </li>
                ))}
            </ul>
          </section>

          {open.links.length > 0 && (
            <section className="space-y-2">
              <h4 className="text-[13px] text-muted">연결 기능</h4>
              <div className="flex flex-wrap gap-2">
                {open.links.map((l) => {
                  const target = features.find((f) => f.id === l.to);
                  return target ? (
                    <button key={l.to} className="rounded-xl border border-dashed border-marigold px-3 py-1.5 text-[13px] text-marigold" onClick={() => setOpenId(target.id)}>
                      {target.label} · {l.label}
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
            <section className="space-y-2">
              <h4 className="text-[13px] text-muted">파일</h4>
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
            </section>
          )}
        </div>
      )}
    </div>
  );
}
