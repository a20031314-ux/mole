"use client";

import { useState } from "react";
import { roomApi, type RoomView } from "@/lib/ideas/client";
import type { RoomRef } from "@/lib/ideas/room";
import { Button, Icon, inputClass } from "../../ui";

/**
 * 구조도 세 장(화면·기능·전체)이 같이 쓰는 것: 문맥(방·이동·고치자), 담당 표시, 구조도 없을 때 가져오기.
 * 노드 id: 화면 "screen.<화면>", 기능 "<모듈>", 동작 "<모듈>.<동작>" — 맡기(owners)와 대화 ref가 같은 id를 쓴다.
 */

export type MapSection = "screens" | "features" | "whole";

export type MapCtx = {
  view: RoomView;
  busy: boolean;
  run: (work: () => Promise<unknown>) => void;
  /** 다른 구조도로 옮겨 가며 그 노드를 연다. */
  go: (section: MapSection, focus: string | null) => void;
  /** 이 대상을 붙여 고치자고 말한다(대화로). */
  ask: (ref: RoomRef) => void;
  /** 데모를 이 화면(탭)으로 연다. 데모가 없거나 화면에 열 주소가 없으면 null. */
  demo: ((screen: { open: string; label: string }) => void) | null;
};

export const screenNode = (id: string) => `screen.${id}`;

/** 화면 캡처 주소: 이 서비스면 같은 앱 안의 /structure/…, GitHub 원본이면 structure.json 옆. */
export function imageSrc(view: RoomView, image: string): string {
  if (!image) return "";
  const source = view.room.structureUrl;
  if (source === "self") return `/${image}`;
  return source.slice(0, source.lastIndexOf("/") + 1) + image;
}

export function ownerName(view: RoomView, nodeId: string): string | null {
  const account = view.room.owners[nodeId];
  if (!account) return null;
  return view.members.find((m) => m.id === account)?.name ?? "알 수 없음";
}

/** 카드 모서리의 담당 이니셜(내 것이면 강조색). */
export function OwnerDot({ view, nodeId }: { view: RoomView; nodeId: string }) {
  const name = ownerName(view, nodeId);
  if (!name) return null;
  return (
    <span
      aria-label={`담당 ${name}`}
      className={`absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-night ${view.room.owners[nodeId] === view.me ? "bg-marigold" : "bg-ink"}`}
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** 맡기 · 내 것(놓기) · 남의 이름. */
export function OwnerTag({ ctx, nodeId }: { ctx: MapCtx; nodeId: string }) {
  const { view, busy, run } = ctx;
  const name = ownerName(view, nodeId);
  const claim = (on: boolean) => run(() => roomApi.owner(view.card.id, nodeId, on));
  if (view.room.owners[nodeId] === view.me)
    return (
      <button className="shrink-0 rounded-full border border-marigold px-2.5 py-1 text-[12px] text-marigold" disabled={busy} onClick={() => claim(false)}>
        내 것 · 놓기
      </button>
    );
  if (name) return <span className="shrink-0 rounded-full border border-line px-2.5 py-1 text-[12px] text-muted">{name}</span>;
  return (
    <button className="shrink-0 rounded-full border border-dashed border-line px-2.5 py-1 text-[12px] text-muted" disabled={busy} onClick={() => claim(true)}>
      맡기
    </button>
  );
}

/** 고른 대상 아래에 펼치는 버튼 줄: 다른 구조도에서 보기 · 맡기 · 고치자. */
export function NodeBar({ ctx, nodeRef, jump }: { ctx: MapCtx; nodeRef: RoomRef; jump?: { label: string; onClick: () => void }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      {jump?.map((j) => (
        <button key={j.label} className="rounded-full border border-line px-3 py-1 text-[12px]" onClick={j.onClick}>
          {j.label}
        </button>
      ))}
      <span className="ml-auto" />
      <OwnerTag ctx={ctx} nodeId={nodeRef.id} />
      <button className="shrink-0 rounded-full bg-marigold px-3 py-1 text-[12px] font-semibold text-night" onClick={() => ctx.ask(nodeRef)}>
        고치자
      </button>
    </div>
  );
}

/** 맨 위 줄: 이동 경로 · (내 것만) · 다시 가져오기. */
export function MapBar({ ctx, trail, mine }: { ctx: MapCtx; trail: { label: string; onClick?: () => void }[]; mine?: { on: boolean; toggle: () => void } }) {
  return (
    <div className="flex items-center gap-2 text-[15px]">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {trail.map((t, i) => (
          <span key={i} className="flex min-w-0 items-center gap-2">
            {i > 0 && <span className="text-muted">›</span>}
            {t.onClick ? (
              <button className="shrink-0 text-muted" onClick={t.onClick}>
                {t.label}
              </button>
            ) : (
              <span className="truncate font-semibold">{t.label}</span>
            )}
          </span>
        ))}
      </div>
      {mine && (
        <button aria-pressed={mine.on} className={`shrink-0 rounded-full border px-3 py-1 text-[13px] ${mine.on ? "border-marigold text-marigold" : "border-line text-muted"}`} onClick={mine.toggle}>
          내 것만
        </button>
      )}
      <button aria-label="다시 가져오기" className="shrink-0 text-muted" disabled={ctx.busy} onClick={() => ctx.run(() => (ctx.view.room.structureUrl === "auto" ? roomApi.auto(ctx.view.card.id, true) : roomApi.refreshStructure(ctx.view.card.id)))}>
        <Icon.refresh className="h-5 w-5" />
      </button>
    </div>
  );
}

/** 구조도가 아직 없을 때: GitHub의 structure.json 주소 또는 이 서비스. */
export function NoStructure({ ctx }: { ctx: MapCtx }) {
  const [url, setUrl] = useState(ctx.view.room.structureUrl);
  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-8">
      <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://raw.githubusercontent.com/…/structure.json" />
      <div className="flex gap-2">
        <Button className="h-11 flex-1" disabled={ctx.busy || !url.trim()} onClick={() => ctx.run(() => roomApi.structureUrl(ctx.view.card.id, url))}>
          가져오기
        </Button>
        <Button tone="quiet" className="h-11" disabled={ctx.busy} onClick={() => ctx.run(() => roomApi.structureUrl(ctx.view.card.id, "self"))}>
          이 서비스
        </Button>
      </div>
    </div>
  );
}
