"use client";

import { useEffect, useState } from "react";
import { profileRef, spaceApi, type ProfileHead } from "@/lib/ideas/spaceClient";
import { Icon } from "../../ui";
import { SpacePane } from "./Space";

/**
 * 프로필 — 머리(이름 · 기술 태그)는 고정, 그 아래는 프로젝트 공간과 같은 엔진으로 자유롭게(블록 편집·캔버스·직접 코드·✦ 만들기).
 * 주인은 편집, 다른 사람은 공개 공간의 "누구나" 블록만(방명록 채팅은 쓰고, 소개 메모는 읽기만).
 * 어디서나 openProfile(계정)으로 연다 — App이 ProfileHost를 한 번 띄워 둔다.
 */

const EVENT = "mole:open-profile";

export function openProfile(account: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: account }));
}

export function ProfileHost() {
  const [account, setAccount] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setAccount((e as CustomEvent<string>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return account ? <ProfileScreen key={account} account={account} onClose={() => setAccount(null)} /> : null;
}

function ProfileScreen({ account, onClose }: { account: string; onClose: () => void }) {
  const ref = profileRef(account);
  const [head, setHead] = useState<ProfileHead | null>(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    let alive = true;
    spaceApi.publicView(ref).then(
      (r) => {
        if (!alive) return;
        setHead(r.head);
        setEmpty(!r.space);
      },
      () => alive && setEmpty(true),
    );
    return () => {
      alive = false;
    };
  }, [ref]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-center bg-night">
      <div className="flex h-dvh w-full max-w-3xl flex-col">
        <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
        </header>
        {head && (
          <div className="flex shrink-0 items-center gap-4 px-4 pb-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-[26px] font-semibold">{head.name.slice(0, 1)}</span>
            <div className="min-w-0 space-y-1.5">
              <p className="truncate font-serif text-[24px] leading-tight">{head.name}</p>
              {head.skills.length > 0 && (
                <p className="flex flex-wrap gap-1.5">
                  {head.skills.map((t) => (
                    <span key={t} className="rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted">
                      #{t}
                    </span>
                  ))}
                </p>
              )}
            </div>
          </div>
        )}
        {head && (head.own || !empty) && <SpacePane cardId={ref} visitor={!head.own} profile />}
      </div>
    </div>
  );
}
