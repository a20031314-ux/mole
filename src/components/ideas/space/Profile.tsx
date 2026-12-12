"use client";

import { useEffect, useState } from "react";
import { profileRef, spaceApi } from "@/lib/ideas/spaceClient";
import { profileApi, type PortfolioHead, type PortfolioMoles, type PortfolioRecord } from "@/lib/ideas/profileClient";
import { Button, Icon } from "../../ui";
import { PublicScreen } from "../PublicProject";
import { SpacePane } from "./Space";
import { ContactSheet, InboxSheet, RecordList, ShareSheet } from "./Portfolio";

/**
 * 프로필 — 머리(이름 · 기술 태그)는 고정, 그 아래는 프로젝트 공간과 같은 엔진으로 자유롭게(블록 편집·캔버스·직접 코드·✦ 만들기).
 * 주인은 편집, 다른 사람은 공개 공간의 "누구나" 블록만(방명록 채팅은 쓰고, 소개 메모는 읽기만).
 * 머리 아래 이력(기록에서 센 것 — 고칠 수 없음, 줄을 누르면 그 프로젝트 사용자 화면: 데모·구조도, 🐾 mole 칩을 누르면 그 프로젝트에서 받은 mole 기록) · 주인은 공유(주소·QR·명함 카드)·방문/받은 연락, 방문자는 연락하기.
 * 어디서나 openProfile(계정)으로 연다 — App이 ProfileHost를 한 번 띄워 둔다. 주소 ?profile=<계정|@주소 이름>(알림·웹 공개 프로필)도.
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
    // 알림·웹 공개 프로필에서 온 주소 ?profile=<계정|@주소 이름> — 한 번 열고 주소에서 지운다.
    const url = new URL(window.location.href);
    const asked = url.searchParams.get("profile");
    if (asked) {
      url.searchParams.delete("profile");
      window.history.replaceState(null, "", url.toString());
      if (asked.startsWith("@"))
        profileApi.resolve(asked).then(
          (r) => openProfile(r.account),
          () => {},
        );
      else openProfile(asked);
    }
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return account ? <ProfileScreen key={account} account={account} onClose={() => setAccount(null)} /> : null;
}

function ProfileScreen({ account, onClose }: { account: string; onClose: () => void }) {
  const ref = profileRef(account);
  const [head, setHead] = useState<PortfolioHead | null>(null);
  const [record, setRecord] = useState<PortfolioRecord | null>(null);
  const [moles, setMoles] = useState<PortfolioMoles | null>(null);
  const [empty, setEmpty] = useState(false);
  const [sheet, setSheet] = useState<"share" | "inbox" | "contact" | null>(null);
  const [project, setProject] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    profileApi.view(account).then(
      (r) => {
        if (!alive) return;
        setHead(r.head);
        setRecord(r.record);
        setMoles(r.moles ?? null);
      },
      () => {},
    );
    spaceApi.publicView(ref).then(
      (r) => alive && setEmpty(!r.space),
      () => alive && setEmpty(true),
    );
    return () => {
      alive = false;
    };
  }, [account, ref]);

  return (
    <div className="fixed inset-0 z-[60] flex justify-center bg-night">
      <div className="flex h-dvh w-full max-w-3xl flex-col overflow-y-auto">
        <header className="flex shrink-0 items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
        </header>
        {head && (
          <div className="flex shrink-0 flex-wrap items-center gap-4 px-4 pb-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-[26px] font-semibold">{head.name.slice(0, 1)}</span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="truncate font-serif text-[24px] leading-tight">{head.name}</p>
              {head.handle && <p className="truncate text-[13px] text-muted">@{head.handle}</p>}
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
            <div className="flex shrink-0 gap-2">
              {head.own ? (
                <>
                  <Button tone="quiet" onClick={() => setSheet("inbox")}>
                    방문·연락
                  </Button>
                  <Button onClick={() => setSheet("share")}>공유</Button>
                </>
              ) : (
                head.contact && <Button onClick={() => setSheet("contact")}>연락하기</Button>
              )}
            </div>
          </div>
        )}
        {record && <RecordList record={record} moles={moles} account={account} own={Boolean(head?.own)} onOpen={setProject} />}
        {head && (head.own || !empty) && <SpacePane cardId={ref} visitor={!head.own} profile />}
      </div>
      {head && sheet === "share" && <ShareSheet head={head} totals={record?.totals ?? null} onClose={() => setSheet(null)} onChanged={setHead} />}
      {head && sheet === "contact" && <ContactSheet account={account} name={head.name} onClose={() => setSheet(null)} />}
      {sheet === "inbox" && (
        <InboxSheet
          onClose={() => setSheet(null)}
          onOpenProfile={(id) => {
            setSheet(null);
            openProfile(id);
          }}
        />
      )}
      {project && <PublicScreen id={project} onClose={() => setProject(null)} onJoined={() => setProject(null)} />}
    </div>
  );
}
