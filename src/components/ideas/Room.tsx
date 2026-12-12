"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { ideasApi, roomApi, type RoomMessageView, type RoomView } from "@/lib/ideas/client";
import type { RoomRef, TaskStatus, TimelineEntry } from "@/lib/ideas/room";
import { Button, Chip, ErrorLine, Field, Icon, Sheet, inputClass } from "../ui";
import { CardLookEditor } from "./CardLookEditor";
import { REF_KIND, RequestForm, RequestList } from "./Requests";
import { MeetPane, MeetingScreen } from "./Meeting";
import { RoundPane } from "./Round";
import { GroupTabs } from "./GroupTabs";
import { HelpButton } from "../Help";
import { LaunchPane } from "./LaunchPane";
import { useNaviSubject } from "@/lib/navi/context";
import { SetupPane } from "./SetupPane";
import { SETUP_STEPS, setupState, showSetup } from "@/lib/ideas/setup";
import { DemoPane } from "./structure/DemoPane";
import { FeatureMap } from "./structure/FeatureMap";
import { ScreenMap } from "./structure/ScreenMap";
import { WholeMap } from "./structure/WholeMap";
import { NoStructure, type MapCtx, type MapSection } from "./structure/common";
import { RAIL_W, useWide } from "@/lib/wide";

/**
 * 프로젝트 방(카드 멤버) — 층위 두 단: 위 큰 칸 4개(무엇을 하러 왔나) → 아래 세부 칩.
 *   써보기: 데모 · 후보(써 보고 고르기)          — 소프트웨어 프로젝트만(구조도나 데모 주소를 연결한 방)
 *   의견:   요청 · 회의 · 대화
 *   만들기: 할 일 · 화면 · 기능 · 전체(구조도) · 출시   — 구조도는 소프트웨어만, 앱(네이티브)에서는 "작업실 ↗"(웹에서 같은 방)
 *           출시(LaunchPane)는 저장소를 적은 방만 — 진단(구상·제작 중·웹만·앱) → 길 → 출시 체크리스트
 *   기록:   결정·기여·타임라인
 * 설정(링크·구조도·GitHub·영역·CODEOWNERS·웹 공개·카드 꾸미기)은 머리 오른쪽 버튼. 그 왼쪽 "?"는 도움말(public/help/ideas.room.md, 지금 칸부터).
 * 시작 단계(편집 환경 → 저장소 → 데모 → 구조도, SetupPane)가 남은 방은 처음 열면 "시작"부터, 큰 칸 위에 "시작 n/4" 줄.
 * "코드 없는 프로젝트"로 접으면 설정에서 다시 켤 수 있다.
 * 구조도에서 고른 대상은 "고치자"로 요청에 붙여 남긴다(ref). 요청·대화의 ref를 누르면 그 대상으로 돌아간다.
 * 요청(Requests.tsx) · 회의(Meeting.tsx) · 후보(Round.tsx)는 공개 화면에서도 쓴다.
 * 공개 화면(멤버가 아닌 사람): 위 큰 칸 소개 · 후보 · 요청.
 * 넓은 화면(PC 웹, lib/wide.ts): 왼쪽 내 프로젝트 목록 · 가운데 써보기/만들기/기록 · 오른쪽 옆 칸 의견(대화·요청·회의).
 *   데모·구조도를 쓰면서 옆에서 바로 말한다. 휴대폰·앱은 위 구조 그대로.
 */

type Section = "start" | "demo" | "round" | MapSection | "chat" | "requests" | "meet" | "tasks" | "launch" | "log" | "setup";
type Group = "try" | "talk" | "make" | "log";
const SOFTWARE_ONLY: Section[] = ["demo", "round", "screens", "features", "whole"];
/** 웹 작업실에서만(앱에서는 웹 링크로). */
const WEB_ONLY: Section[] = ["screens", "features", "whole"];
const GROUPS: { id: Group; label: string; subs: Section[] }[] = [
  { id: "try", label: "써보기", subs: ["demo", "round"] },
  { id: "talk", label: "의견", subs: ["requests", "meet", "chat"] },
  { id: "make", label: "만들기", subs: ["tasks", "screens", "features", "whole", "launch"] },
  { id: "log", label: "기록", subs: ["log"] },
];
const SUB_LABEL: Record<Section, string> = {
  demo: "데모",
  round: "후보",
  requests: "요청",
  meet: "회의",
  chat: "대화",
  tasks: "할 일",
  launch: "출시",
  screens: "화면",
  features: "기능",
  whole: "전체",
  log: "기록",
  setup: "설정",
  start: "시작",
};
/** 넓은 화면에서 오른쪽 옆 칸으로 가는 것(의견). */
const TALK: Section[] = ["chat", "requests", "meet"];
const groupOf = (s: Section): Group | null => GROUPS.find((g) => g.subs.includes(s))?.id ?? null;

const STATUS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "할 일" },
  { id: "doing", label: "진행 중" },
  { id: "done", label: "끝냄" },
];
const KIND_LABEL: Record<TimelineEntry["kind"], string> = { start: "시작", task: "끝냄", decision: "결정", merge: "반영됨", note: "소식" };

/** 바뀐 만큼 구조도 고치기 실패 이유. */
const SYNC_ERROR: Record<string, string> = { SYNC_BASE_LOST: "커밋 기록이 바뀜 · 다시 만들기 필요", SYNC_READ_FAILED: "저장소를 읽을 수 없음", AI_NOT_SET: "AI 키 없음", AI_LIMIT: "오늘 고치기 한도 다 씀", AI_FAILED: "고치기 실패" };

const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const time = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });

function Overlay({
  title,
  onClose,
  action,
  children,
  wide = false,
  list,
  side,
}: {
  title: string;
  onClose: () => void;
  action?: React.ReactNode;
  children: React.ReactNode;
  /** 넓은 화면: 왼쪽 메뉴(App)는 남기고 목록 · 가운데 · 옆 칸. */
  wide?: boolean;
  list?: React.ReactNode;
  side?: React.ReactNode;
}) {
  return (
    <div style={wide ? { left: RAIL_W } : undefined} className={`fixed inset-y-0 right-0 z-40 flex bg-night ${wide ? "" : "left-0 justify-center"}`}>
      {wide && list}
      <div className={`flex h-dvh w-full flex-col ${wide ? "min-w-0 flex-1" : "max-w-md"}`}>
        <header className="flex items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
          <h2 className="min-w-0 flex-1 truncate font-serif text-[22px]">{title}</h2>
          {action}
        </header>
        {children}
      </div>
      {wide && side && <aside className="flex h-dvh w-[380px] shrink-0 flex-col border-l border-line">{side}</aside>}
    </div>
  );
}

/** 넓은 화면 왼쪽: 내가 들어간 프로젝트 방 목록 — 방을 오가도 남는다. */
function RoomList({ current, onPick }: { current: string; onPick: (id: string) => void }) {
  const [cards, setCards] = useState<{ id: string; title: string }[] | null>(null);
  useEffect(() => {
    let alive = true;
    ideasApi.cards().then(
      (r) => alive && setCards(r.cards.filter((c) => c.joined)),
      () => alive && setCards([]),
    );
    return () => {
      alive = false;
    };
  }, []);
  return (
    <nav aria-label="내 프로젝트" className="flex h-dvh w-[248px] shrink-0 flex-col border-r border-line">
      <h2 className="px-5 pb-3 pt-[max(env(safe-area-inset-top),20px)] font-serif text-[20px]">내 프로젝트</h2>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {cards?.map((c) => (
          <li key={c.id}>
            <button
              aria-current={c.id === current ? "page" : undefined}
              className={`block w-full truncate px-5 py-3 text-left text-[15px] ${c.id === current ? "bg-surface text-ink" : "text-muted"}`}
              onClick={() => onPick(c.id)}
            >
              {c.title}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Copy({ text, label = "복사" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="shrink-0 text-[13px] text-marigold"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? "복사됨" : label}
    </button>
  );
}

export function RoomScreen({ id, onClose, onSwitch }: { id: string; onClose: () => void; onSwitch?: (id: string) => void }) {
  const wide = useWide();
  const [picked, setSection] = useState<Section | null>(null);
  const [side, setSide] = useState<Section>("chat");
  const [focus, setFocus] = useState<string | null>(null);
  // 구조도에서 누른 화면 — 데모를 그 탭으로 연다.
  const [demoScreen, setDemoScreen] = useState<{ open: string; label: string } | null>(null);
  const [asking, setAsking] = useState<RoomRef | null>(null);
  const [view, setView] = useState<RoomView | null>(null);
  // 구조도·데모는 소프트웨어 프로젝트(연결한 방)만. 처음 열면 그런 방은 데모, 아니면 대화.
  const software = Boolean(view && (view.room.structureUrl || view.room.demoUrl));
  const native = Capacitor.isNativePlatform();
  // 넓은 화면에서는 의견(대화·요청·회의)이 옆 칸에 늘 있으니 가운데에서 뺀다.
  const allowed = (s: Section) => (s !== "launch" || Boolean(view?.room.repo)) && (software || !SOFTWARE_ONLY.includes(s)) && !(native && WEB_ONLY.includes(s)) && !(wide && TALK.includes(s));
  const setupInput = view ? { ...view.room, hasStructure: Boolean(view.structure) } : null;
  const starting = Boolean(setupInput && showSetup(setupInput));
  const setupDone = setupInput ? SETUP_STEPS.filter((s) => setupState(setupInput)[s]).length : 0;
  const home: Section = starting ? "start" : software ? "demo" : wide ? "tasks" : "requests";
  const section: Section = picked && (picked === "setup" || (picked === "start" && starting) || allowed(picked)) ? picked : home;
  const group = groupOf(section);
  const groups = GROUPS.map((g) => ({ ...g, subs: g.subs.filter(allowed) })).filter((g) => g.subs.length > 0);
  const subs = groups.find((g) => g.id === group)?.subs ?? [];
  const [lastSub, setLastSub] = useState<Partial<Record<Group, Section>>>({});
  const [messages, setMessages] = useState<RoomMessageView[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [reqVersion, setReqVersion] = useState(0);
  const [meeting, setMeeting] = useState(false);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    roomApi.get(id).then(
      (next) => {
        if (!alive) return;
        setView(next);
        setMessages(next.messages);
        setError(null);
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  // 저장소 자동 준비(데모 찾기·구조도 만들기)가 도는 동안 5초마다 방을 다시 읽음.
  const autoRunning = view?.room.setup.auto.state === "running";
  useEffect(() => {
    if (!autoRunning) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [autoRunning, reload]);

  // 대화는 5초마다 새 것만.
  const lastAt = messages.at(-1)?.at ?? 0;
  const chatOpen = section === "chat" || (wide && side === "chat");
  useEffect(() => {
    if (!chatOpen) return;
    const timer = setInterval(() => {
      roomApi.messages(id, lastAt).then(
        (r) => r.messages.length > 0 && setMessages((old) => [...old, ...r.messages.filter((m) => !old.some((o) => o.id === m.id))]),
        () => {},
      );
    }, 5000);
    return () => clearInterval(timer);
  }, [id, chatOpen, lastAt]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setError(null);
      reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const go = (next: Section, target: string | null) => {
    if (wide && TALK.includes(next)) {
      setSide(next);
      return;
    }
    if (next !== "demo") setDemoScreen(null);
    setSection(next);
    setFocus(target);
    const g = groupOf(next);
    if (g) setLastSub((x) => ({ ...x, [g]: next }));
  };
  // 이동식 에이전트 비서에게 "여기 = 이 방"(lib/navi/context.ts) — 지금 칸과 열 수 있는 칸.
  const naviTargets: Section[] = view ? [...GROUPS.flatMap((g) => g.subs.filter((s) => allowed(s) || (wide && TALK.includes(s)))), "setup"] : [];
  useNaviSubject(view ? { kind: "room", id, label: view.card.title, section, targets: naviTargets.map((s) => ({ id: s, label: SUB_LABEL[s] })), open: (t) => go(t as Section, null) } : null);
  const openDemo = (screen: { open: string; label: string }) => {
    setDemoScreen(screen);
    go("demo", null);
  };
  const ctx: MapCtx | null = view ? { view, busy, run, go, ask: setAsking, demo: view.room.demoUrl ? openDemo : null } : null;
  const openRef = (ref: RoomRef) => {
    if (ref.kind === "screen") go("screens", ref.id);
    else go("features", ref.id);
  };
  const isMap = section === "screens" || section === "features" || section === "whole";
  const hasMap = Boolean(view?.structure && (view.structure.features.length > 0 || view.structure.screens.length > 0));

  return (
    <Overlay
      title={view?.card.title ?? ""}
      onClose={onClose}
      wide={wide}
      list={wide && <RoomList current={id} onPick={(next) => next !== id && onSwitch?.(next)} />}
      side={
        wide &&
        view && (
          <>
            <nav className="flex shrink-0 gap-2 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
              {TALK.map((s) => (
                <Chip key={s} on={side === s} onClick={() => setSide(s)}>
                  {SUB_LABEL[s]}
                </Chip>
              ))}
            </nav>
            {side === "chat" && <Chat id={id} messages={messages} onSent={(m) => setMessages((old) => [...old, m])} onRef={openRef} />}
            {side === "requests" && (
              <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
                <RequestList cardId={id} onRef={openRef} version={reqVersion} />
              </div>
            )}
            {side === "meet" && <MeetPane key={String(meeting)} cardId={id} onOpen={() => setMeeting(true)} />}
          </>
        )
      }
      action={
        <>
        <HelpButton screen="ideas.room" section={SUB_LABEL[section]} />
        <button aria-label="설정" aria-pressed={section === "setup"} className={section === "setup" ? "text-marigold" : "text-muted"} onClick={() => go(section === "setup" ? home : "setup", null)}>
          <Icon.more className="h-6 w-6" />
        </button>
        </>
      }
    >
      {section !== "setup" && (
        <>
          {starting && section !== "start" && (
            <button className="mx-4 mb-2 flex h-10 shrink-0 items-center justify-between rounded-xl border border-marigold/60 px-4 text-[14px]" onClick={() => go("start", null)}>
              <span className="font-semibold text-marigold">시작</span>
              <span className="tabular-nums text-muted">
                {setupDone} / {SETUP_STEPS.length}
              </span>
            </button>
          )}
          <GroupTabs
            items={groups}
            value={group}
            onPick={(g) => {
              const target = groups.find((x) => x.id === g)!;
              const remembered = lastSub[g];
              go(remembered && target.subs.includes(remembered) ? remembered : target.subs[0], null);
            }}
          />
          {(subs.length > 1 || (group === "make" && software && native)) && (
            <nav className="flex shrink-0 items-center gap-2 overflow-x-auto px-4 py-3 [&_button]:shrink-0 [&_button]:whitespace-nowrap">
              {subs.map((s) => (
                <Chip key={s} on={section === s} onClick={() => go(s, null)}>
                  {SUB_LABEL[s]}
                </Chip>
              ))}
              {group === "make" && software && native && (
                <a className="shrink-0 whitespace-nowrap rounded-full border border-line px-4 py-2 text-[14px]" href={workshopLink(id)} target="_blank" rel="noreferrer">
                  작업실 ↗
                </a>
              )}
            </nav>
          )}
          {subs.length <= 1 && !(group === "make" && software && native) && <div className="h-3 shrink-0" />}
        </>
      )}
      {section === "setup" && <h3 className="shrink-0 px-4 pb-3 text-[13px] text-muted">설정</h3>}
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
      {view && section === "start" && <SetupPane view={view} busy={busy} run={run} reload={reload} />}
      {view && section === "demo" && <DemoPane key={demoScreen?.open ?? "-"} view={view} busy={busy} run={run} screen={demoScreen} />}
      {view && section === "round" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
          <RoundPane cardId={id} />
        </div>
      )}
      {ctx && isMap && !hasMap && <NoStructure ctx={ctx} />}
      {ctx && hasMap && section === "screens" && <ScreenMap key={focus ?? "-"} ctx={ctx} focus={focus} />}
      {ctx && hasMap && section === "features" && <FeatureMap key={focus ?? "-"} ctx={ctx} focus={focus} />}
      {ctx && hasMap && section === "whole" && <WholeMap key={focus ?? "-"} ctx={ctx} focus={focus} />}
      {view && section === "chat" && <Chat id={id} messages={messages} onSent={(m) => setMessages((old) => [...old, m])} onRef={openRef} />}
      {view && section === "requests" && (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-8">
          <RequestList cardId={id} onRef={openRef} version={reqVersion} />
        </div>
      )}
      {view && section === "tasks" && <Tasks view={view} busy={busy} run={run} />}
      {view && section === "launch" && <LaunchPane view={view} busy={busy} run={run} reload={reload} onDemo={() => go("demo", null)} onStart={() => go(starting ? "start" : "setup", null)} />}
      {view && section === "log" && <Log view={view} busy={busy} run={run} />}
      {view && section === "setup" && <Setup view={view} busy={busy} run={run} onLeft={onClose} />}
      {view && section === "meet" && <MeetPane key={String(meeting)} cardId={id} onOpen={() => setMeeting(true)} />}
      {meeting && <MeetingScreen cardId={id} onClose={() => setMeeting(false)} />}
      {asking && (
        <Sheet open onClose={() => setAsking(null)}>
          <RequestForm
            key={asking.id}
            cardId={id}
            target={asking}
            onSaved={() => {
              setAsking(null);
              setReqVersion((v) => v + 1);
              go("requests", null);
            }}
          />
        </Sheet>
      )}
    </Overlay>
  );
}

/** 웹에서 같은 방(로그인 뒤 이 카드부터 — lib/ideas/pending.ts). */
function workshopLink(cardId: string): string {
  const url = new URL(withTenantQuery(apiUrl("/")), window.location.href);
  url.searchParams.set("card", cardId);
  return url.toString();
}

function Chat({ id, messages, onSent, onRef }: { id: string; messages: RoomMessageView[]; onSent: (m: RoomMessageView) => void; onRef: (ref: RoomRef) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<unknown>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    try {
      await roomApi.say(id, body);
      const r = await roomApi.messages(id, messages.at(-1)?.at ?? 0);
      r.messages.forEach(onSent);
      setText("");
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <>
      <ul className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
        {messages.map((m, i) => (
          <li key={m.id} className={`flex flex-col ${m.own ? "items-end" : "items-start"}`}>
            {!m.own && messages[i - 1]?.author !== m.author && <span className="mb-1 text-[12px] text-muted">{m.name}</span>}
            {m.ref && (
              <button className="mb-1 inline-flex max-w-[80%] items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted" onClick={() => onRef(m.ref!)}>
                <span className="shrink-0">{REF_KIND[m.ref.kind]}</span>
                <span className="truncate text-ink">{m.ref.label}</span>
              </button>
            )}
            <span className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[15px] ${m.own ? "bg-marigold text-night" : "bg-surface"}`}>{m.text}</span>
            <span className="mt-0.5 text-[11px] text-muted">{time(m.at)}</span>
          </li>
        ))}
        <div ref={end} />
      </ul>
      <div className="flex gap-2 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
        <input
          className={`${inputClass} flex-1`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
        />
        <Button className="h-12" disabled={!text.trim()} onClick={send}>
          보내기
        </Button>
      </div>
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
    </>
  );
}

type RunProps = { view: RoomView; busy: boolean; run: (work: () => Promise<unknown>) => void };

function Tasks({ view, busy, run }: RunProps) {
  const id = view.card.id;
  const areas = [{ id: "", name: "공용" }, ...view.card.roles.map((r) => ({ id: r.id, name: r.name }))];
  const [title, setTitle] = useState("");
  const [area, setArea] = useState(view.card.roles.find((r) => r.mine)?.id ?? "");
  const [assignee, setAssignee] = useState(view.me);
  const areaName = (areaId: string) => areas.find((a) => a.id === areaId)?.name ?? "공용";

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-8">
      <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="시간표 공유 기능" />
        <div className="flex gap-2">
          <select className={`${inputClass} flex-1`} value={area} onChange={(e) => setArea(e.target.value)} aria-label="영역">
            {areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select className={`${inputClass} flex-1`} value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="담당">
            <option value="">담당 없음</option>
            {view.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <Button
          className="h-11 w-full"
          disabled={busy || !title.trim()}
          onClick={() =>
            run(async () => {
              await roomApi.addTask(id, { title, area, assignee });
              setTitle("");
            })
          }
        >
          할 일 더하기
        </Button>
      </section>

      {STATUS.map((status) => {
        const tasks = view.room.tasks.filter((t) => t.status === status.id);
        if (tasks.length === 0) return null;
        return (
          <section key={status.id} className="space-y-2">
            <h3 className="text-[13px] text-muted">
              {status.label} {tasks.length}
            </h3>
            <ul className="space-y-2">
              {tasks.map((task) => (
                <li key={task.id} className="space-y-2 rounded-2xl border border-line bg-surface p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className={`text-[15px] ${task.status === "done" ? "text-muted line-through" : ""}`}>{task.title}</p>
                    <button aria-label="지우기" className="text-muted" disabled={busy} onClick={() => run(() => roomApi.removeTask(id, task.id))}>
                      <Icon.close className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="text-[13px] text-muted">
                    {areaName(task.area)} · {task.assigneeName ?? "담당 없음"}
                  </p>
                  <div className="flex items-center gap-2 text-[12px] text-muted">
                    <code className="min-w-0 flex-1 truncate">{task.branch}</code>
                    <Copy text={task.branch} />
                  </div>
                  {task.pr && (
                    <div className="flex gap-4 text-[13px]">
                      <a className="text-marigold" href={task.pr.url} target="_blank" rel="noreferrer">
                        PR #{task.pr.number} · {task.pr.state === "merged" ? "반영됨" : task.pr.state === "open" ? "열림" : "닫힘"}
                      </a>
                      {task.pr.preview && (
                        <a className="text-marigold" href={task.pr.preview} target="_blank" rel="noreferrer">
                          미리보기
                        </a>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {STATUS.filter((s) => s.id !== task.status).map((s) => (
                      <Button key={s.id} tone="quiet" className="h-8 text-[13px]" disabled={busy} onClick={() => run(() => roomApi.updateTask(id, task.id, { status: s.id }))}>
                        {s.label}
                      </Button>
                    ))}
                    {task.assignee !== view.me && (
                      <Button tone="quiet" className="h-8 text-[13px]" disabled={busy} onClick={() => run(() => roomApi.updateTask(id, task.id, { assignee: view.me }))}>
                        내가 맡기
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Log({ view, busy, run }: RunProps) {
  const id = view.card.id;
  const [text, setText] = useState("");
  const names = new Map(view.members.map((m) => [m.id, m.name]));
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-8">
      <section className="space-y-2">
        <textarea className={`${inputClass} min-h-20 py-3`} value={text} onChange={(e) => setText(e.target.value)} placeholder="로그인은 학교 이메일만 · 시간표가 먼저" />
        <Button
          className="h-11 w-full"
          disabled={busy || !text.trim()}
          onClick={() =>
            run(async () => {
              await roomApi.decide(id, text);
              setText("");
            })
          }
        >
          결정 남기기
        </Button>
      </section>

      <section className="space-y-2">
        <h3 className="text-[13px] text-muted">기여</h3>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {view.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3 text-[14px]">
              <span className="min-w-0 flex-1 truncate">{m.name}</span>
              <span className="text-muted">
                반영 {m.merge} · 끝냄 {m.task} · 결정 {m.decision}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <Timeline entries={view.room.timeline.map((e) => ({ ...e, name: e.account ? (names.get(e.account) ?? null) : null }))} />
    </div>
  );
}

function Timeline({ entries }: { entries: (TimelineEntry & { name: string | null })[] }) {
  if (entries.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] text-muted">타임라인</h3>
      <ol className="space-y-3 border-l border-line pl-4">
        {entries.map((e) => (
          <li key={e.id} className="space-y-0.5">
            <p className="text-[12px] text-muted">
              {day(e.at)} · <span className={e.kind === "merge" || e.kind === "start" ? "text-marigold" : ""}>{KIND_LABEL[e.kind]}</span>
              {e.name && ` · ${e.name}`}
            </p>
            <p className="text-[15px]">{e.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Setup({ view, busy, run, onLeft }: RunProps & { onLeft: () => void }) {
  const id = view.card.id;
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [login, setLogin] = useState(view.room.github[view.me] ?? "");
  const [repo, setRepo] = useState(view.room.repo);
  const [paths, setPaths] = useState<Record<string, string>>(Object.fromEntries(view.card.roles.map((r) => [r.id, (view.room.paths[r.id] ?? []).join("\n")])));
  const [structure, setStructure] = useState(view.room.structureUrl === "self" || view.room.structureUrl === "auto" ? "" : view.room.structureUrl);

  const webLink = typeof window === "undefined" ? "" : new URL(withTenantQuery(apiUrl(`/w/${id}`)), window.location.href).toString();
  const creator = view.card.creator === view.me;

  return (
    <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pb-10">
      {creator && (
        <section className="space-y-2">
          <h3 className="text-[13px] text-muted">카드 꾸미기</h3>
          <CardLookEditor card={view.card} onSaved={() => run(async () => {})} />
        </section>
      )}
      {!creator && view.card.status === "forming" && (
        <button
          className="text-[13px] text-muted underline"
          disabled={busy}
          onClick={() =>
            void ideasApi
              .leaveCard(id)
              .then(onLeft)
              .catch(() => run(async () => {}))
          }
        >
          이 프로젝트에서 빠지기
        </button>
      )}
      {view.room.setup.skip && (
        <Button tone="quiet" className="h-10 w-full" disabled={busy} onClick={() => run(() => roomApi.setup(id, { skip: false }))}>
          시작 단계 다시 보기
        </Button>
      )}
      <section className="space-y-2">
        <h3 className="text-[13px] text-muted">웹 공개</h3>
        {creator && (
          <button
            role="switch"
            aria-checked={view.room.web}
            className={`flex h-11 w-full items-center justify-between rounded-xl border px-4 text-[15px] ${view.room.web ? "border-marigold" : "border-line"}`}
            disabled={busy}
            onClick={() => run(() => roomApi.web(id, !view.room.web))}
          >
            <span>웹에 공개</span>
            <span className={`h-6 w-10 rounded-full p-0.5 transition-colors ${view.room.web ? "bg-marigold" : "bg-line"}`}>
              <span className={`block h-5 w-5 rounded-full bg-ink transition-transform ${view.room.web ? "translate-x-4" : ""}`} />
            </span>
          </button>
        )}
        {view.room.web ? (
          <div className="flex items-center gap-3">
            <a className="min-w-0 flex-1 truncate text-[13px] text-marigold" href={webLink} target="_blank" rel="noreferrer">
              {webLink}
            </a>
            <Copy text={webLink} />
          </div>
        ) : (
          !creator && <p className="text-[13px] text-muted">비공개</p>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-[13px] text-muted">구조도</h3>
        {view.room.structureUrl === "auto" && view.room.setup.auto.syncAt > 0 && (
          <p className="text-[13px] text-muted">
            {day(view.room.setup.auto.syncAt)} {time(view.room.setup.auto.syncAt)} · {SYNC_ERROR[view.room.setup.auto.syncError] ?? (view.room.setup.auto.syncNote || "바뀐 것 없음")}
          </p>
        )}
        {view.room.structureUrl ? (
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-[14px]">
              {view.room.structureUrl === "self" ? view.card.title : view.room.structureUrl === "auto" ? `${view.room.repo} · ${view.room.setup.auto.source === "ai" ? "AI" : view.room.setup.auto.source === "code" ? "코드" : "structure.json"}` : view.room.structureUrl}
            </span>
            {view.room.structureUrl === "auto" && (
              <button className="shrink-0 text-[13px] text-marigold" disabled={busy || view.room.setup.auto.state === "running"} onClick={() => run(() => roomApi.auto(id, true))}>
                {view.room.setup.auto.state === "running" ? "만드는 중" : "다시 만들기"}
              </button>
            )}
            <button className="shrink-0 text-[13px] text-muted" disabled={busy} onClick={() => run(() => roomApi.structureUrl(id, ""))}>
              끊기
            </button>
          </div>
        ) : (
          <>
            <input className={inputClass} value={structure} onChange={(e) => setStructure(e.target.value)} placeholder="https://raw.githubusercontent.com/…/structure.json" />
            <div className="flex gap-2">
              {view.room.repo && (
                <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => roomApi.auto(id, true))}>
                  저장소에서
                </Button>
              )}
              <Button tone="quiet" className="h-10 flex-1" disabled={busy || !structure.trim()} onClick={() => run(() => roomApi.structureUrl(id, structure))}>
                가져오기
              </Button>
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => roomApi.structureUrl(id, "self"))}>
                이 서비스
              </Button>
            </div>
          </>
        )}
      </section>
      <section className="space-y-2">
        <h3 className="text-[13px] text-muted">링크</h3>
        <ul className="space-y-2">
          {view.room.links.map((l) => (
            <li key={l.id} className="flex items-center gap-3">
              <a className="min-w-0 flex-1 truncate text-[15px] text-marigold" href={l.url} target="_blank" rel="noreferrer">
                {l.label}
              </a>
              <button aria-label="지우기" className="text-muted" disabled={busy} onClick={() => run(() => roomApi.removeLink(id, l.id))}>
                <Icon.close className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <input className={`${inputClass} w-28`} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Figma" />
          <input className={`${inputClass} flex-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </div>
        <Button
          tone="quiet"
          className="h-10 w-full"
          disabled={busy || !url.trim()}
          onClick={() =>
            run(async () => {
              await roomApi.addLink(id, label, url);
              setLabel("");
              setUrl("");
            })
          }
        >
          링크 더하기
        </Button>
      </section>

      <section className="space-y-3">
        <h3 className="text-[13px] text-muted">GitHub</h3>
        <Field label="내 GitHub 아이디">
          <div className="flex gap-2">
            <input className={`${inputClass} flex-1`} value={login} onChange={(e) => setLogin(e.target.value)} placeholder="octocat" />
            <Button tone="quiet" className="h-12" disabled={busy} onClick={() => run(() => roomApi.github(id, login))}>
              저장
            </Button>
          </div>
        </Field>
        <Field label="저장소">
          <div className="flex gap-2">
            <input className={`${inputClass} flex-1`} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" />
            <Button tone="quiet" className="h-12" disabled={busy} onClick={() => run(() => roomApi.repo(id, repo))}>
              저장
            </Button>
          </div>
        </Field>
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-4 text-[13px]">
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-muted">웹훅</span>
            <code className="min-w-0 flex-1 truncate">{view.room.webhookUrl}</code>
            <Copy text={view.room.webhookUrl} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-muted">비밀 값</span>
            <code className="min-w-0 flex-1 truncate">{view.room.secret}</code>
            <Copy text={view.room.secret} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-16 shrink-0 text-muted">이벤트</span>
            <span className="flex-1">Pushes · Pull requests · Deployment statuses</span>
          </div>
          <button className="text-muted" disabled={busy} onClick={() => run(() => roomApi.rotate(id))}>
            비밀 값 새로 만들기
          </button>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-[13px] text-muted">영역</h3>
        {view.card.roles.map((role) => (
          <Field key={role.id} label={`${role.name} · ${role.names.join(", ") || "비어 있음"}`}>
            <textarea
              className={`${inputClass} min-h-16 py-2 font-mono text-[13px]`}
              value={paths[role.id] ?? ""}
              onChange={(e) => setPaths((p) => ({ ...p, [role.id]: e.target.value }))}
              placeholder={"src/brand.css\nbrand.config.ts"}
            />
            <Button tone="quiet" className="mt-2 h-9 text-[13px]" disabled={busy} onClick={() => run(() => roomApi.paths(id, role.id, paths[role.id] ?? ""))}>
              저장
            </Button>
          </Field>
        ))}
        <div className="space-y-2 rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-muted">.github/CODEOWNERS</span>
            <Copy text={view.codeowners} />
          </div>
          <pre className="overflow-x-auto whitespace-pre text-[12px] leading-relaxed">{view.codeowners}</pre>
        </div>
      </section>
    </div>
  );
}
