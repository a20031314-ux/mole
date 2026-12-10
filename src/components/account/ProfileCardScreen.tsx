"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { lookupHandle, type HandleCard } from "@community/core/account/client.ts";
import { normalizeHandle } from "@community/core/account/shared.ts";

/** 주소(/@핸들 또는 ?h=)에서 핸들을 읽는다 — 주소 바꾸기(rewrite)는 브라우저 주소를 그대로 두므로 둘 다 본다. */
function handleFromLocation(): string | null {
  const path = decodeURIComponent(window.location.pathname);
  if (path.startsWith("/@")) return normalizeHandle(path.slice(2).split("/")[0]);
  return normalizeHandle(new URLSearchParams(window.location.search).get("h"));
}

/** 공개 프로필 카드: 사진 · 이름 · @핸들 · 소개. 없거나 숨긴 사람이면 "없는 아이디예요". */
export function ProfileCardScreen() {
  const [card, setCard] = useState<HandleCard | null | undefined>(undefined);

  useEffect(() => {
    const handle = handleFromLocation();
    if (!handle) {
      queueMicrotask(() => setCard(null));
      return;
    }
    void lookupHandle(handle).then(setCard).catch(() => setCard(null));
  }, []);

  if (card === undefined) return <div className="flex min-h-dvh items-center justify-center font-serif text-[22px] text-muted">…</div>;
  if (card === null) return <div className="flex min-h-dvh items-center justify-center font-serif text-[22px] text-muted">없는 아이디예요</div>;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center px-6 pt-[16vh] text-center">
      {card.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={card.photo} alt="" className="h-28 w-28 rounded-full object-cover" />
      ) : (
        <div className="flex h-28 w-28 items-center justify-center rounded-full bg-surface font-serif text-[40px] text-muted">{(card.nickname || card.handle).slice(0, 1)}</div>
      )}
      <h1 className="mt-6 font-serif text-[30px] text-ink">{card.nickname || `@${card.handle}`}</h1>
      <p className="mt-1 text-[15px] text-muted">@{card.handle}</p>
      {card.bio && <p className="mt-6 whitespace-pre-line text-[15px] text-ink">{card.bio}</p>}
      <Link href="/" className="mt-12 text-[14px] text-marigold">
        열기
      </Link>
    </main>
  );
}
