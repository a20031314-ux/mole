"use client";

import { useEffect, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { requestApi, roomApi, type RoomView } from "@/lib/ideas/client";
import { demoAddress } from "@/lib/ideas/structureView";
import { Button, Icon, inputClass } from "../../ui";

/**
 * 데모: 방 안에서 앱을 휴대폰 크기 창으로 띄워 같이 눌러 본다.
 * 주소는 "self"(이 서비스 — 지금 가게 그대로) 또는 https 주소(미리보기 배포 등). 서버는 그 주소를 가져오지 않는다.
 * 데모를 띄우면 "써 본 사람"으로 남는다(요청 공감 무게).
 * screen = 구조도에서 누른 화면: 그 화면의 open 쿼리(`?tab=…`)를 붙여 그 탭으로 연다.
 */
export function DemoPane({ view, busy, run, screen }: { view: RoomView; busy: boolean; run: (work: () => Promise<unknown>) => void; screen?: { open: string; label: string } | null }) {
  const saved = view.room.demoUrl;
  const [editing, setEditing] = useState(!saved);
  const [url, setUrl] = useState(saved === "self" ? "" : saved);
  const [reloadKey, setReloadKey] = useState(0);
  const base = saved === "self" ? (typeof window === "undefined" ? "" : withTenantQuery(`${window.location.origin}/`)) : saved;
  const src = screen ? demoAddress(base, screen.open) : base;
  const cardId = view.card.id;
  useEffect(() => {
    if (src) requestApi.tried(cardId).catch(() => {});
  }, [cardId, src]);
  const save = (next: string) => run(async () => {
    await roomApi.demo(view.card.id, next);
    setEditing(false);
  });

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-8">
      {saved && !editing && (
        <>
          <div className="flex items-center gap-3 text-[13px]">
            <span className="min-w-0 flex-1 truncate text-muted">{saved === "self" ? view.card.title : saved}
              {screen ? ` · ${screen.label}` : ""}
            </span>
            <button aria-label="다시 불러오기" className="text-muted" onClick={() => setReloadKey((k) => k + 1)}>
              <Icon.refresh className="h-5 w-5" />
            </button>
            {src && (
              <a className="text-marigold" href={src} target="_blank" rel="noreferrer">
                새 창
              </a>
            )}
            <button className="text-muted" onClick={() => setEditing(true)}>
              바꾸기
            </button>
          </div>
          <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-[28px] border-4 border-line bg-night" style={{ aspectRatio: "390 / 780" }}>
            {src && <iframe key={reloadKey} title="데모" src={src} className="h-full w-full" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />}
          </div>
        </>
      )}
      {editing && (
        <div className="space-y-3">
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" />
          <div className="flex gap-2">
            <Button className="h-11 flex-1" disabled={busy || !url.trim()} onClick={() => save(url.trim())}>
              저장
            </Button>
            <Button tone="quiet" className="h-11" disabled={busy} onClick={() => save("self")}>
              이 서비스
            </Button>
            {saved && (
              <Button tone="quiet" className="h-11" onClick={() => setEditing(false)}>
                취소
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
