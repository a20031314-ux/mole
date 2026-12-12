"use client";

import { readCachedAccount } from "@community/core/account/session.ts";
import { moleApi } from "@/lib/ideas/moleClient";
import { JobsPane } from "./JobsPane";
import { useEffect, useRef, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { chatApi, ideasApi, lookSrc, requestApi, roomApi, type ChatMessageView, type ChatState, type PublicScreenView, type PublicView } from "@/lib/ideas/client";
import type { RoomRef } from "@/lib/ideas/room";
import { Button, Chip, ErrorLine, Icon, Sheet, inputClass } from "../ui";
import { GroupTabs } from "./GroupTabs";
import { IntroPane, introTree } from "./Intro";
import { MeetingScreen } from "./Meeting";
import { ProjectTile } from "./ProjectTile";
import { RoundPane } from "./Round";
import { StructureTree } from "./structure/Tree";
import { RAIL_W, useWide } from "@/lib/wide";
import { SpacePane } from "./space/Space";
import { spaceApi } from "@/lib/ideas/spaceClient";
import { workbenchApi } from "@/lib/ideas/workbenchClient";
import type { ProjectStatus } from "@/lib/ideas/workbench";

/**
 * 사용자 화면 = 멤버가 아닌 사람이 보는 공개회의실 — 두 층:
 *   머리(앱스토어 한 줄처럼): 아이콘(누르면 데모 열림) · 이름 · 상태(회의 중 · 써보고 싶어요 N) · [열기|받기]
 *                              상태 줄에 작게 써보고 싶어요(멤버면 방 열기) · 함께하기(빈 자리가 있으면 — 역할 고르기 시트)
 *   칸: 무대(구조도 화면 하나를 크게 — 멤버가 띄운 화면 · 공감 많은 의견 고정 · 실시간 채팅, 회의 중이면 회의실 먼저)
 *       · 소개(개요·기능 사용샷·데모·구조도 — Intro.tsx, 보기만) · 업데이트(후보 투표 · 최근 반영·결정·회의) · 구조도(보기 전용, 화면·구역마다 "고치자" → 채팅에 건의)
 *       · 공간(멤버가 공간을 공개로 켰고 "누구나" 블록이 있을 때만 — space/Space.tsx visitor)
 * 멤버는 같은 공개회의실을 방 안 "공개회의실" 공간에서 본다(Updates·PublicChat을 같이 쓰고 회의 열기·요청이 더해짐).
 * 자리 목록·요청·기록은 멤버 방에서만. 처음 칸: 고르는 중인 후보가 있고 회의가 없으면 업데이트, 그 밖 → 무대.
 * 넓은 화면(PC 웹, lib/wide.ts): 왼쪽 메뉴는 남기고 머리 한 줄 · 가운데 무대(구조도 화면)/업데이트/구조도(여러 열) · 오른쪽 채팅 칸이 늘 열림.
 */

type Tab = "intro" | "updates" | "map" | "chat" | "space" | "jobs";
const UPDATE_LABEL: Record<string, string> = { merge: "반영됨", decision: "결정", note: "회의" };
const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const time = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });

/** 설치형 데모(스토어·TestFlight·APK)면 "받기", 아니면 "열기". */
export function demoAction(url: string): "열기" | "받기" {
  return /testflight\.apple\.com|apps\.apple\.com|play\.google\.com|\.apk(\?|$)/i.test(url) ? "받기" : "열기";
}

export function PublicScreen({ id, onClose, onJoined }: { id: string; onClose: () => void; onJoined: () => void }) {
  const [view, setView] = useState<PublicView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState(false);
  const [tab, setTab] = useState<Tab | null>(null);
  const [fixing, setFixing] = useState<RoomRef | null>(null);
  const [joining, setJoining] = useState(false);
  const wide = useWide();
  const [hasSpace, setHasSpace] = useState(false);
  // 상태창 숫자 — 이 화면을 보는 사람은 "구경"(이름은 본인이 켰을 때만), 멤버·기여 중인 사람은 "참여".
  const [live, setLive] = useState<ProjectStatus | null>(null);
  const [named, setNamed] = useState(false);
  useEffect(() => {
    const tick = () => {
      workbenchApi.seen(id, named).catch(() => {});
      workbenchApi.status([id]).then((r) => setLive(r.status[id] ?? null), () => {});
    };
    tick();
    const timer = setInterval(tick, 15_000);
    return () => clearInterval(timer);
  }, [id, named]);
  // 업무 입찰(모집 중인 할 일이 있을 때만 "모집" 칸).
  const [hasJobs, setHasJobs] = useState(false);
  const me = readCachedAccount()?.id ?? "";

  useEffect(() => {
    let alive = true;
    moleApi.jobs(id).then(
      (r) => alive && setHasJobs(r.jobs.some((j) => j.status === "open" || (j.status === "offered" && j.pick?.id === me))),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [id, me]);

  useEffect(() => {
    let alive = true;
    spaceApi.publicView(id).then(
      (r) => alive && setHasSpace(Boolean(r.space)),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    let alive = true;
    roomApi.public(id).then(
      (next) => alive && setView(next),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  async function wait() {
    setBusy(true);
    try {
      setView(await roomApi.wait(id));
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function join(roleId: string) {
    setBusy(true);
    try {
      await ideasApi.joinCard(id, roleId);
      onJoined();
    } catch (caught) {
      setError(caught);
      setBusy(false);
    }
  }

  const card = view?.card;
  const seats = card && card.status === "forming" && !card.joined ? card.roles.filter((r) => r.members.length < r.need) : [];
  const demo = !view?.demoUrl ? "" : view.demoUrl === "self" ? (typeof window === "undefined" ? "" : withTenantQuery(`${window.location.origin}/`)) : view.demoUrl;
  const openDemo = () => void requestApi.tried(id).catch(() => {});
  // 캡처가 있는 화면이 하나라도 있으면 캡처 있는 화면만(이 앱에서 켜지 않은 탭은 캡처가 없어 빈 칸으로 보이므로).
  const screens = view ? (view.screens.some((s) => s.image) ? view.screens.filter((s) => s.image) : view.screens) : [];
  const hasMap = screens.length > 0;
  // 넓은 화면에서는 채팅이 오른쪽 칸에 늘 있고 가운데 무대는 구조도 화면만.
  const tabs: { id: Tab; label: string }[] = [
    { id: "chat", label: "무대" },
    { id: "intro", label: "소개" },
    { id: "updates", label: "업데이트" },
    ...(hasMap ? [{ id: "map" as const, label: "구조도" }] : []),
    ...(hasSpace ? [{ id: "space" as const, label: "공간" }] : []),
    ...(hasJobs ? [{ id: "jobs" as const, label: "모집" }] : []),
  ];
  // 무대(구조도 화면 + 실시간 채팅)부터. 고르는 중인 후보가 있고 회의가 없으면 업데이트부터.
  const first: Tab = !view?.meeting && view?.round?.status === "open" ? "updates" : "chat";
  const current = tab && tabs.some((t) => t.id === tab) ? tab : first;

  return (
    <div style={wide ? { left: RAIL_W } : undefined} className={`fixed inset-y-0 right-0 z-40 flex bg-night ${wide ? "" : "left-0 justify-center"}`}>
      <div className={`flex h-dvh w-full flex-col ${wide ? "min-w-0 flex-1" : "max-w-md"}`}>
        <header className={`flex shrink-0 items-center pb-2 ${wide ? "px-8 pt-6" : "px-4 pt-[max(env(safe-area-inset-top),16px)]"}`}>
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
        </header>
        <div className="px-4">
          <ErrorLine error={error} />
        </div>
        {card && view && (
          <>
            {/* 머리 */}
            <div className={`flex shrink-0 items-center ${wide ? "gap-6 px-8 pb-2" : "gap-4 px-4"}`}>
              {demo ? (
                <a href={demo} target="_blank" rel="noreferrer" onClick={openDemo} aria-label={`${card.title} ${demoAction(demo)}`} className="shrink-0">
                  <ProjectTile kind={card.look?.kind ?? "icon"} src={lookSrc(card.id, card.look)} title={card.title} size={wide ? 96 : 64} className={wide ? "rounded-[24px]" : "rounded-[18px]"} />
                </a>
              ) : (
                <ProjectTile kind={card.look?.kind ?? "icon"} src={lookSrc(card.id, card.look)} title={card.title} size={wide ? 96 : 64} className={`shrink-0 ${wide ? "rounded-[24px]" : "rounded-[18px]"}`} />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <p className={`truncate font-semibold leading-snug ${wide ? "text-[28px]" : "text-[19px]"}`}>{card.title}</p>
                {wide && card.look?.line && <p className="truncate text-[15px] text-muted">{card.look.line}</p>}
                <p className="flex flex-wrap items-center gap-x-3 text-[13px]">
                  {view.meeting && (
                    <button className="flex items-center gap-1.5 text-marigold" onClick={() => setTab("chat")}>
                      <span className="h-2 w-2 rounded-full bg-marigold" />
                      회의 중
                    </button>
                  )}
                  {card.joined ? (
                    <button className="text-marigold" onClick={onJoined}>
                      방 열기
                    </button>
                  ) : (
                    <button className={view.waiting ? "text-marigold" : "text-muted"} disabled={busy} onClick={wait}>
                      써보고 싶어요{view.waiting ? " ✓" : ""}
                      {view.waitlist > 0 ? ` ${view.waitlist}` : ""}
                    </button>
                  )}
                  {seats.length > 0 && (
                    <button className="text-muted" onClick={() => setJoining(true)}>
                      함께하기
                    </button>
                  )}
                  {live && live.working > 0 && (
                    <span className="flex items-center gap-1.5 text-muted">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-marigold" />
                      작업 중
                    </span>
                  )}
                  {live && (
                    <span className="text-muted">
                      참여 {live.participants.length} · 구경 {live.viewers}
                    </span>
                  )}
                  {!card.joined && (
                    <button aria-pressed={named} className={named ? "text-marigold" : "text-muted"} onClick={() => setNamed(!named)}>
                      이름 보이기{named ? " ✓" : ""}
                    </button>
                  )}
                </p>
              </div>
              {demo && (
                <a href={demo} target="_blank" rel="noreferrer" onClick={openDemo} className="shrink-0 rounded-full bg-marigold px-5 py-2 text-[15px] font-semibold text-night">
                  {demoAction(demo)}
                </a>
              )}
            </div>

            {/* 칸 */}
            <div className={`shrink-0 pt-4 ${wide ? "px-4" : ""}`}>
              {/* 넓은 화면은 업데이트·구조도만(채팅은 오른쪽 칸) — 칸이 하나면 머리줄 선만. */}
              {tabs.length > 1 ? <GroupTabs items={tabs} value={current} onPick={setTab} /> : <div className="border-b border-line" />}
            </div>
            {current === "jobs" && (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
                <JobsPane cardId={id} me={me} />
              </div>
            )}
            {current === "intro" && <IntroPane intro={view.intro} screens={introTree(view.intro, view.screens)} demoBase={demo} />}
            {current === "updates" && <Updates cardId={id} view={view} round={Boolean(view.round)} />}
            {current === "map" && (
              <PublicMap
                title={card.title}
                screens={screens}
                wide={wide}
                onFix={(ref) => {
                  setFixing(ref);
                  if (!wide) setTab("chat");
                }}
              />
            )}
            {current === "space" && (
              <div className="flex min-h-0 flex-1 flex-col pt-4">
                <SpacePane cardId={id} visitor />
              </div>
            )}
            {current === "chat" && <PublicChat cardId={id} fixing={fixing} onFixed={() => setFixing(null)} onFix={setFixing} onMeeting={() => setMeeting(true)} screens={view.screens} chat={!wide} />}
          </>
        )}
      </div>
      {wide && card && view && <aside className="flex h-dvh w-[400px] shrink-0 flex-col border-l border-line pt-6"><PublicChat cardId={id} fixing={fixing} onFixed={() => setFixing(null)} onMeeting={() => setMeeting(true)} /></aside>}
      {meeting && <MeetingScreen cardId={id} onClose={() => setMeeting(false)} />}
      {joining && (
        <Sheet open onClose={() => setJoining(false)}>
          <ul className="space-y-2">
            {seats.map((r) => (
              <li key={r.id}>
                <button className="flex w-full items-center gap-3 rounded-2xl border border-line px-4 py-3 text-left text-[15px]" disabled={busy} onClick={() => join(r.id)}>
                  <span className="flex-1">{r.name}</span>
                  <span className="text-[13px] text-muted">
                    {r.members.length}/{r.need}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}

/** 업데이트: 후보 투표 + 최근 반영·결정·회의. 방의 공개회의실(멤버)에서도 쓴다 — 멤버는 후보를 열 수 있어 늘 보인다. */
export function Updates({ cardId, view, round }: { cardId: string; view: Pick<PublicView, "updates">; round: boolean }) {
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-10 pt-4">
      {round && <RoundPane cardId={cardId} />}
      {view.updates.length > 0 ? (
        <ul className="divide-y divide-line">
          {view.updates.map((u, i) => (
            <li key={i} className="flex items-baseline gap-3 py-3 text-[15px]">
              <span className="w-14 shrink-0 text-[13px] text-marigold">{UPDATE_LABEL[u.kind] ?? "소식"}</span>
              <span className="min-w-0 flex-1">{u.text}</span>
              <span className="shrink-0 text-[12px] text-muted">{day(u.at)}</span>
            </li>
          ))}
        </ul>
      ) : (
        !round && <p className="py-10 text-center text-[14px] text-muted">업데이트 없음</p>
      )}
    </div>
  );
}

/** 구조도(보기 전용): 나무(앱 → 화면 → 구역 트리, 구역마다 "고치자") → "열기"로 큰 캡처 + 구역. */
function PublicMap({ title, screens, wide = false, onFix }: { title: string; screens: PublicScreenView[]; wide?: boolean; onFix: (ref: RoomRef) => void }) {
  const [open, setOpen] = useState<PublicScreenView | null>(null);
  if (open) {
    return (
      <div className={`min-h-0 flex-1 space-y-4 overflow-y-auto pb-10 ${wide ? "px-8 pt-6" : "px-4 pt-4"}`}>
        <div className="flex items-center gap-2">
          <button aria-label="화면 목록" onClick={() => setOpen(null)}>
            <Icon.back className="h-5 w-5" />
          </button>
          <p className="min-w-0 flex-1 truncate text-[17px] font-semibold">{open.label}</p>
          <button className="shrink-0 text-[14px] text-marigold" onClick={() => onFix({ kind: "screen", id: open.id, label: open.label })}>
            고치자
          </button>
        </div>
        {/* 넓은 화면: 큰 캡처 옆에 구역 목록. */}
        <div className={wide ? "flex items-start gap-8" : "space-y-4"}>
        {open.image && (
          // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
          <img src={open.image} alt="" className={`w-full rounded-2xl border border-line ${wide ? "max-w-[340px] shrink-0" : "mx-auto max-w-[300px]"}`} />
        )}
        <ul className={`divide-y divide-line rounded-2xl border border-line ${wide ? "min-w-0 max-w-xl flex-1" : ""}`}>
          {open.parts.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-[15px]">
              <span className="min-w-0 flex-1 truncate">{p.label}</span>
              <button className="shrink-0 text-[13px] text-marigold" onClick={() => onFix({ kind: "part", id: p.id, label: `${open.label} · ${p.label}` })}>
                고치자
              </button>
            </li>
          ))}
        </ul>
        </div>
      </div>
    );
  }
  return (
    <div className={`min-h-0 flex-1 overflow-y-auto pb-10 ${wide ? "px-8 pt-6" : "px-4 pt-4"}`}>
      <StructureTree
        root={title}
        screens={screens}
        screenEnd={(t) => (
          <button
            className="shrink-0 rounded-full border border-line px-3 py-1 text-[12px] text-muted"
            onClick={(e) => {
              e.preventDefault();
              setOpen(screens.find((x) => x.id === t.id) ?? null);
            }}
          >
            열기
          </button>
        )}
        partEnd={(t, p) => (
          <button
            className="shrink-0 text-[13px] text-marigold"
            onClick={(e) => {
              e.preventDefault();
              onFix({ kind: "part", id: p.id, label: `${t.label} · ${p.label}` });
            }}
          >
            고치자
          </button>
        )}
      />
    </div>
  );
}

/** 무대: 구조도 화면 하나를 크게. 멤버가 띄운 화면을 따라가다가, 넘기면 내 것만 바뀐다. 멤버는 지금 화면을 "띄우기". */
function Stage({ cardId, screens, stage, isHost, big, onFix, onStaged }: { cardId: string; screens: PublicScreenView[]; stage: string; isHost: boolean; big: boolean; onFix: (ref: RoomRef) => void; onStaged: () => void }) {
  const [own, setOwn] = useState<string | null>(null);
  const shownId = own ?? (screens.some((x) => x.id === stage) ? stage : screens[0]?.id);
  const index = Math.max(0, screens.findIndex((x) => x.id === shownId));
  const shown = screens[index];
  if (!shown) return null;
  const step = (d: number) => setOwn(screens[(index + d + screens.length) % screens.length].id);
  const staged = shown.id === stage;
  return (
    <section aria-label="무대" className={`flex flex-col items-center justify-center gap-2 bg-surface px-1 py-3 ${big ? "min-h-0 flex-1" : "shrink-0 border-y border-line"}`}>
      <div className="flex w-full items-center">
        <button aria-label="이전 화면" className="flex h-11 w-11 items-center justify-center text-muted" onClick={() => step(-1)}>
          <Icon.back className="h-5 w-5" />
        </button>
        <div className="flex min-w-0 flex-1 justify-center">
          <span className={`block aspect-[9/16] overflow-hidden rounded-2xl border border-line bg-night ${big ? "h-[min(72dvh,760px)]" : "h-[min(26dvh,420px)]"}`}>
            {shown.image && (
              // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
              <img src={shown.image} alt={shown.label} className="h-full w-full object-cover object-top" />
            )}
          </span>
        </div>
        <button aria-label="다음 화면" className="flex h-11 w-11 rotate-180 items-center justify-center text-muted" onClick={() => step(1)}>
          <Icon.back className="h-5 w-5" />
        </button>
      </div>
      <div className="flex items-center gap-3 text-[13px]">
        {staged && <span className="h-1.5 w-1.5 rounded-full bg-marigold" aria-label="띄움" />}
        <span>{shown.label}</span>
        <button className="rounded-full border border-marigold px-3 py-1 text-[12px] text-marigold" onClick={() => onFix({ kind: "screen", id: shown.id, label: shown.label })}>
          고치자
        </button>
        {isHost && !staged && (
          <button className="rounded-full border border-line px-3 py-1 text-[12px]" onClick={() => void chatApi.stage(cardId, shown.id).then(() => (setOwn(null), onStaged()), () => {})}>
            띄우기
          </button>
        )}
      </div>
    </section>
  );
}

/** 무대에 띄울 화면이 없을 때(구조도 없음) — 빈 검은 칸 대신 상태 한 줄과 다음 단추. */
function EmptyStage({ big, actions }: { big: boolean; actions: { label: string; run: () => void }[] }) {
  return (
    <section aria-label="무대" className={`flex flex-col items-center justify-center gap-3 px-4 py-6 ${big ? "min-h-0 flex-1" : "shrink-0 border-y border-line bg-surface"}`}>
      {big && (
        <span aria-hidden className="block aspect-[9/16] h-[min(40dvh,360px)] rounded-2xl border border-dashed border-line" />
      )}
      <p className="text-[14px] text-muted">띄운 화면 없음</p>
      {actions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {actions.map((a, i) => (
            <Button key={a.label} tone={i === 0 ? undefined : "quiet"} className="h-11" onClick={a.run}>
              {a.label}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}

/** 공감 버튼(남의 글에만). */
function Like({ count, on, own, onClick }: { count: number; on: boolean; own: boolean; onClick: () => void }) {
  if (own) return count > 0 ? <span className="shrink-0 px-2 text-[12px] tabular-nums text-muted">공감 {count}</span> : null;
  return (
    <button aria-label="공감" aria-pressed={on} className={`flex h-9 min-w-11 shrink-0 items-center justify-end gap-1 text-[12px] tabular-nums ${on ? "text-marigold" : "text-muted"}`} onClick={onClick}>
      <Icon.agree className="h-4 w-4" />
      {count > 0 ? count : ""}
    </button>
  );
}

/** 공감 많은 의견(위에 고정, 많은 순 3개). 멤버는 눌러 요청으로. 작업실에서도 쓴다. */
function TopList({ top, isHost, onPick, onCommand }: { top: ChatState["top"]; isHost: boolean; onPick: (m: ChatMessageView) => void; onCommand?: (m: ChatMessageView) => void }) {
  if (top.length === 0) return null;
  const line = (m: ChatState["top"][number]) => (
    <>
      <span className="flex w-10 shrink-0 items-center gap-1 text-[12px] tabular-nums text-marigold">
        <Icon.agree className="h-4 w-4" />
        {m.likes}
      </span>
      <span className="line-clamp-1 min-w-0 flex-1">
        {m.ref && <span className="mr-1.5 text-[12px] text-muted">{m.ref.label} ·</span>}
        {m.text}
      </span>
    </>
  );
  return (
    <ul aria-label="공감 많은 의견" className="mx-4 mt-3 shrink-0 divide-y divide-line rounded-2xl border border-marigold px-3">
      {top.map((m) => (
        <li key={m.id}>
          {onCommand && isHost ? (
            <div className="flex min-h-10 w-full items-center gap-3 py-1 text-[14px]">
              {line(m)}
              <button className="h-9 shrink-0 px-1 text-[13px] text-muted" onClick={() => onPick(m)}>
                요청으로
              </button>
              <button className="h-9 shrink-0 rounded-full bg-marigold px-3 text-[13px] font-semibold text-night" onClick={() => onCommand(m)}>
                명령
              </button>
            </div>
          ) : (
            <button className="flex min-h-10 w-full items-center gap-3 py-1 text-left text-[14px]" disabled={!isHost} onClick={() => onPick(m)}>
              {line(m)}
              {isHost && <span className="shrink-0 text-[13px] text-marigold">요청으로</span>}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 작업실 맨 위: 공개회의실에서 공감 많은 의견. 30초마다. 없으면 아무것도 안 보인다. onCommand를 주면 줄마다 "명령"(명령 초안으로). */
export function TopAgreed({ cardId, onCommand }: { cardId: string; onCommand?: (m: ChatMessageView) => void }) {
  const [state, setState] = useState<ChatState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => chatApi.get(cardId, Date.now()).then((next) => alive && setState(next), () => {});
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cardId, tick]);
  if (!state || state.top.length === 0) return null;
  return (
    <div className="shrink-0">
      <h3 className="px-4 pt-1 text-[13px] font-semibold text-marigold">공개회의실 의견</h3>
      <TopList
        top={state.top}
        isHost={state.isHost}
        onCommand={onCommand}
        onPick={(m) =>
          void chatApi.request(cardId, m.id).then(
            () => setTick((t) => t + 1),
            (caught) => setError(caught),
          )
        }
      />
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
    </div>
  );
}

/**
 * 공개회의실 가운데: 무대(구조도 화면) + 공감 많은 의견 + 실시간 채팅(3초마다 새 글).
 * screens를 주면 무대, chat=false면 무대만(넓은 화면 가운데), screens 없이 주면 채팅만(넓은 화면 옆 칸).
 * 회의 중이면 위에 회의실 들어가기. 멤버는 글을 눌러 요청으로·숨기기, 화면을 무대에 띄우기.
 */
export function PublicChat({
  cardId,
  fixing,
  onFixed,
  onFix,
  onMeeting,
  screens,
  chat = true,
  empty,
}: {
  cardId: string;
  fixing: RoomRef | null;
  onFixed: () => void;
  onFix?: (ref: RoomRef) => void;
  onMeeting: () => void;
  screens?: PublicScreenView[];
  chat?: boolean;
  /** 무대에 띄울 화면이 없을 때 보일 단추(멤버 — 구조도 만들기·회의 열기 등). 없으면 상태 한 줄만. */
  empty?: { label: string; run: () => void }[];
}) {
  const [state, setState] = useState<ChatState | null>(null);
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [picked, setPicked] = useState<ChatMessageView | null>(null);
  const [text, setText] = useState("");
  const [suggest, setSuggest] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const lastAt = messages.at(-1)?.at ?? 0;

  useEffect(() => {
    let alive = true;
    const load = () =>
      chatApi.get(cardId, chat ? lastAt : Date.now()).then(
        (next) => {
          if (!alive) return;
          setState(next);
          if (!chat) return;
          setMessages((old) => {
            const hidden = new Set(next.hiddenIds);
            const merged = [...old, ...next.messages.filter((m) => !old.some((o) => o.id === m.id))];
            return merged.flatMap((m) => (hidden.has(m.id) && !next.isHost ? [] : [{ ...m, hidden: hidden.has(m.id) }]));
          });
          setError(null);
        },
        (caught) => alive && setError(caught),
      );
    void load();
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cardId, lastAt, tick, chat]);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    try {
      await chatApi.say(cardId, body, suggest || fixing ? "suggest" : "chat", fixing);
      setText("");
      setSuggest(false);
      onFixed();
      setTick((t) => t + 1);
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }

  async function host(work: () => Promise<unknown>) {
    try {
      await work();
      setPicked(null);
      setMessages([]);
      setTick((t) => t + 1);
    } catch (caught) {
      setError(caught);
    }
  }

  async function like(m: ChatMessageView) {
    try {
      await chatApi.like(cardId, m.id);
      setTick((t) => t + 1);
    } catch (caught) {
      setError(caught);
    }
  }

  const liked = new Set(state?.liked ?? []);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {chat && state?.meeting && (
        <button className="mx-4 mb-3 mt-1 flex shrink-0 items-center gap-3 rounded-2xl border border-marigold px-4 py-3 text-left" onClick={onMeeting}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
          <span className="min-w-0 flex-1 truncate text-[15px]">{state.meeting.title}</span>
          <span className="shrink-0 text-[14px] text-marigold">들어가기</span>
        </button>
      )}
      {screens && screens.length > 0 && state && (
        <Stage cardId={cardId} screens={screens} stage={state.stage} isHost={state.isHost} big={!chat} onFix={onFix ?? (() => {})} onStaged={() => setTick((t) => t + 1)} />
      )}
      {screens && screens.length === 0 && state && <EmptyStage big={!chat} actions={empty ?? []} />}
      {!chat && <ErrorLine error={error} />}
      {chat && (
        <>
          {state && <TopList top={state.top} isHost={state.isHost} onPick={setPicked} />}
          <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
            {messages.map((m) => (
              <li key={m.id} className={`flex items-start gap-2 ${m.hidden ? "opacity-40" : ""}`}>
                <div className="flex min-w-0 flex-1 flex-col items-start">
                  <span className="mb-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                    {m.name}
                    {m.host && <span className="text-marigold">멤버</span>}
                    <span>{time(m.at)}</span>
                  </span>
                  <button
                    className={`max-w-full whitespace-pre-wrap rounded-2xl px-3 py-2 text-left text-[15px] ${m.kind === "suggest" ? "border border-marigold" : m.own ? "bg-marigold/20" : "bg-surface"}`}
                    disabled={!state?.isHost}
                    onClick={() => setPicked(m)}
                  >
                    {m.kind === "suggest" && <span className="mr-1.5 text-[12px] font-semibold text-marigold">건의</span>}
                    {m.ref && <span className="mr-1.5 text-[12px] text-muted">{m.ref.label} ·</span>}
                    {m.text}
                    {m.requestId && <span className="ml-1.5 text-[12px] text-marigold">요청됨</span>}
                  </button>
                </div>
                {!m.hidden && <Like count={state?.likes[m.id] ?? 0} on={liked.has(m.id)} own={m.own} onClick={() => void like(m)} />}
              </li>
            ))}
            <div ref={end} />
          </ul>
          <div className="shrink-0 space-y-2 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
            <ErrorLine error={error} />
            {fixing && (
              <p className="flex items-center gap-2 text-[13px] text-marigold">
                <span className="min-w-0 flex-1 truncate">고치자 · {fixing.label}</span>
                <button aria-label="대상 빼기" onClick={onFixed}>
                  <Icon.close className="h-4 w-4" />
                </button>
              </p>
            )}
            <div className="flex gap-2">
              {!fixing && (
                <Chip on={suggest} onClick={() => setSuggest((v) => !v)}>
                  건의
                </Chip>
              )}
              <input className={`${inputClass} flex-1`} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()} />
              <Button className="h-12" disabled={!text.trim()} onClick={send}>
                보내기
              </Button>
            </div>
          </div>
        </>
      )}
      {picked && (
        <Sheet open onClose={() => setPicked(null)}>
          <div className="space-y-2">
            <p className="line-clamp-3 text-[14px] text-muted">{picked.text}</p>
            {!picked.requestId && (
              <Button className="h-11 w-full" onClick={() => host(() => chatApi.request(cardId, picked.id))}>
                요청으로
              </Button>
            )}
            <Button tone="quiet" className="h-11 w-full" onClick={() => host(() => chatApi.hide(cardId, picked.id, !picked.hidden))}>
              {picked.hidden ? "다시 보이기" : "숨기기"}
            </Button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
