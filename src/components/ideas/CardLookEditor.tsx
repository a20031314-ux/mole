"use client";

import { useState, useSyncExternalStore } from "react";
import { readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { ideasApi, lookSrc, type CardView } from "@/lib/ideas/client";
import { lookImageOf } from "@/lib/ideas/lookImage";
import { CARD_CATEGORIES, LOOK_KINDS, LOOK_LIMITS, type CardCategory, type CardLookKind } from "@/lib/ideas/rules";
import { Button, Chip, ErrorLine, inputClass } from "../ui";
import { ProjectTile } from "./ProjectTile";

const KIND_LABEL: Record<CardLookKind, string> = { icon: "아이콘", image: "대표 이미지", card: "카드 통째로" };
const KIND_SPEC: Record<CardLookKind, string> = { icon: "1:1 · 1024px", image: "1:1 · 가운데 80%에 주인공", card: "1:1 · 글자까지 직접" };

/**
 * 카드 꾸미기(만든 사람만): 종류 · 그림(정사각형으로 잘라 줄임) · 한 줄 · 분류(가게가 분류를 켰을 때만). 오른쪽은 둘러보기·앱에서 보일 모양.
 * 이름은 카드 이름 그대로, 그림 밖에 따로 보인다.
 */
export function CardLookEditor({ card, onSaved }: { card: CardView; onSaved: () => void }) {
  const [kind, setKind] = useState<CardLookKind>(card.look?.kind ?? "icon");
  const [line, setLine] = useState(card.look?.line ?? "");
  const [category, setCategory] = useState<CardCategory>(card.look?.category ?? "etc");
  const categories = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState).config.ideasCategories;
  // undefined = 그대로, "" = 지움, data URL = 새 그림
  const [image, setImage] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const src = image === undefined ? lookSrc(card.id, card.look) : image;

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      setImage(await lookImageOf(file, kind));
    } catch (caught) {
      setError(caught);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await ideasApi.look(card.id, { kind, line, category, ...(image !== undefined ? { image } : {}) });
      setImage(undefined);
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="카드 종류" className="flex gap-2">
        {LOOK_KINDS.map((k) => (
          <button
            key={k}
            aria-pressed={kind === k}
            className={`h-11 flex-1 rounded-xl border text-[14px] ${kind === k ? "border-marigold bg-marigold/10 text-marigold" : "border-line"}`}
            onClick={() => setKind(k)}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="flex items-start gap-4">
        <label className="flex h-32 w-32 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-[22px] border border-dashed border-line bg-surface text-[13px] text-muted">
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => void pick(e.target.files?.[0])} />
          {src ? <ProjectTile kind={kind} src={src} title={card.title} size={128} className="rounded-[22px] border-0" /> : "그림 올리기"}
        </label>
        <div className="min-w-0 space-y-2 text-[13px] text-muted">
          <p>{KIND_SPEC[kind]}</p>
          {src && (
            <button className="text-muted underline" onClick={() => setImage("")}>
              그림 빼기
            </button>
          )}
        </div>
      </div>
      <label className="block space-y-1.5 text-[13px] text-muted">
        <span className="flex">
          한 줄 소개
          <span className="ml-auto">
            {line.length} / {LOOK_LIMITS.line}
          </span>
        </span>
        <input className={inputClass} value={line} maxLength={LOOK_LIMITS.line} onChange={(e) => setLine(e.target.value)} />
      </label>
      {categories && (
        <div role="group" aria-label="분류" className="flex flex-wrap gap-2">
          {CARD_CATEGORIES.map((c) => (
            <Chip key={c.id} on={category === c.id} onClick={() => setCategory(c.id)}>
              {c.label}
            </Chip>
          ))}
        </div>
      )}
      <div className="flex items-start gap-4 rounded-2xl border border-line p-4">
        <div className="w-36 shrink-0 space-y-1">
          <ProjectTile kind={kind} src={src} title={card.title} className="w-full rounded-[18px]" />
          <p className="truncate pt-1 text-[14px] font-semibold">{card.title}</p>
          <p className="line-clamp-2 text-[12px] text-muted">{line || card.problem}</p>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-line bg-surface p-3">
          <ProjectTile kind={kind} src={src} title={card.title} size={48} className="shrink-0 rounded-[14px]" />
          <span className="min-w-0 truncate text-[14px] font-semibold">{card.title}</span>
        </div>
      </div>
      <ErrorLine error={error} />
      <Button className="h-12 w-full" disabled={busy} onClick={save}>
        카드 저장
      </Button>
    </div>
  );
}
