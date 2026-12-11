"use client";

import { useEffect, useRef, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { chatApi, ideasApi, lookSrc, requestApi, roomApi, type ChatMessageView, type ChatState, type PublicScreenView, type PublicView } from "@/lib/ideas/client";
import type { RoomRef } from "@/lib/ideas/room";
import { Button, Chip, ErrorLine, Icon, Sheet, inputClass } from "../ui";
import { GroupTabs } from "./GroupTabs";
import { MeetingScreen } from "./Meeting";
import { ProjectTile } from "./ProjectTile";
import { RoundPane } from "./Round";
import { RAIL_W, useWide } from "@/lib/wide";

/**
 * 사용자 화면(멤버가 아닌 사람이 보는 프로젝트) — 두 층:
 *   머리(앱스토어 한 줄처럼): 아이콘(누르면 데모 열림) · 이름 · 상태(회의 중 · 써보고 싶어요 N) · [열기|받기]
 *                              상태 줄에 작게 써보고 싶어요(멤버면 방 열기) · 함께하기(빈 자리가 있으면 — 역할 고르기 시트)
 *   칸: 업데이트(후보 투표 · 최근 반영·결정·회의) · 구조도(보기 전용, 화면을 골라 "고치자" → 채팅에 건의) · 채팅(회의 중이면 회의실 먼저)
 * 자리 목록·요청·기록은 멤버 방에서만. 처음 칸: 회의 중 → 채팅, 고르는 중인 후보 → 업데이트, 그 밖 → 업데이트(없으면 채팅).
 * 넓은 화면(PC 웹, lib/wide.ts): 왼쪽 메뉴는 남기고 머리 한 줄 · 가운데 업데이트/구조도(여러 열) · 오른쪽 채팅 칸이 늘 열림.
 */

type Tab = "updates" | "map" | "chat";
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
  // 넓은 화면에서는 채팅이 오른쪽 칸에 늘 있으니 가운데 칸에서 뺀다.
  const tabs: { id: Tab; label: string }[] = [
    { id: "updates", label: "업데이트" },
    ...(hasMap ? [{ id: "map" as const, label: "구조도" }] : []),
    ...(wide ? [] : [{ id: "chat" as const, label: "채팅" }]),
  ];
  const first: Tab = wide
    ? view?.round || (view?.updates.length ?? 0) > 0 || !hasMap
      ? "updates"
      : "map"
    : view?.meeting
      ? "chat"
      : view?.round || (view?.updates.length ?? 0) > 0
        ? "updates"
        : "chat";
  const current = tab && tabs.some((t) => t.id === tab) ? tab : first;
  const chat = <PublicChat cardId={id} fixing={fixing} onFixed={() => setFixing(null)} onMeeting={() => setMeeting(true)} />;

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
            {current === "updates" && (
              <div className={`min-h-0 flex-1 space-y-5 overflow-y-auto pb-10 ${wide ? "px-8 pt-6" : "px-4 pt-4"}`}>
                <div className={wide ? "max-w-3xl space-y-5" : "space-y-5"}>
                {view.round && <RoundPane cardId={id} />}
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
                  !view.round && <p className="py-10 text-center text-[14px] text-muted">아직 업데이트 없음</p>
                )}
                </div>
              </div>
            )}
            {current === "map" && (
              <PublicMap
                screens={screens}
                wide={wide}
                onFix={(ref) => {
                  setFixing(ref);
                  if (!wide) setTab("chat");
                }}
              />
            )}
            {current === "chat" && !wide && chat}
          </>
        )}
      </div>
      {wide && card && view && <aside className="flex h-dvh w-[400px] shrink-0 flex-col border-l border-line pt-6">{chat}</aside>}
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

/** 구조도(보기 전용): 화면 캡처 2열 → 화면을 고르면 큰 캡처 + 구역, 구역마다 "고치자". */
function PublicMap({ screens, wide = false, onFix }: { screens: PublicScreenView[]; wide?: boolean; onFix: (ref: RoomRef) => void }) {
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
      <ul className={wide ? "grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-5" : "grid grid-cols-2 gap-3"}>
        {screens.map((s) => (
          <li key={s.id}>
            <button className="w-full space-y-1.5 text-left" onClick={() => setOpen(s)}>
              <span className="block aspect-[9/16] overflow-hidden rounded-2xl border border-line bg-surface">
                {s.image && (
                  // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
                  <img src={s.image} alt="" className="h-full w-full object-cover object-top" />
                )}
              </span>
              <span className="block truncate text-[14px]">{s.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 채팅: 회의 중이면 위에 회의실 들어가기, 아래는 늘 열린 공개 채팅(3초마다 새 글). 멤버는 글을 눌러 요청으로·숨기기. */
function PublicChat({ cardId, fixing, onFixed, onMeeting }: { cardId: string; fixing: RoomRef | null; onFixed: () => void; onMeeting: () => void }) {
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
      chatApi.get(cardId, lastAt).then(
        (next) => {
          if (!alive) return;
          setState(next);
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
  }, [cardId, lastAt, tick]);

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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {state?.meeting && (
        <button className="mx-4 mt-3 flex shrink-0 items-center gap-3 rounded-2xl border border-marigold px-4 py-3 text-left" onClick={onMeeting}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
          <span className="min-w-0 flex-1 truncate text-[15px]">{state.meeting.title}</span>
          <span className="shrink-0 text-[14px] text-marigold">들어가기</span>
        </button>
      )}
      <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {messages.map((m) => (
          <li key={m.id} className={`flex flex-col items-start ${m.hidden ? "opacity-40" : ""}`}>
            <span className="mb-0.5 flex items-center gap-1.5 text-[12px] text-muted">
              {m.name}
              {m.host && <span className="text-marigold">멤버</span>}
              <span>{time(m.at)}</span>
            </span>
            <button
              className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-left text-[15px] ${m.kind === "suggest" ? "border border-marigold" : m.own ? "bg-marigold/20" : "bg-surface"}`}
              disabled={!state?.isHost}
              onClick={() => setPicked(m)}
            >
              {m.kind === "suggest" && <span className="mr-1.5 text-[12px] font-semibold text-marigold">건의</span>}
              {m.ref && <span className="mr-1.5 text-[12px] text-muted">{m.ref.label} ·</span>}
              {m.text}
              {m.requestId && <span className="ml-1.5 text-[12px] text-marigold">요청됨</span>}
            </button>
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
