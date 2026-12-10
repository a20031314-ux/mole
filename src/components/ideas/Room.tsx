"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { ideasApi, lookSrc, requestApi, roomApi, type PublicView, type RoomMessageView, type RoomView } from "@/lib/ideas/client";
import type { RoomRef, TaskStatus, TimelineEntry } from "@/lib/ideas/room";
import { Button, Chip, ErrorLine, Field, Icon, Sheet, inputClass } from "../ui";
import { CardLookEditor } from "./CardLookEditor";
import { ProjectTile } from "./ProjectTile";
import { REF_KIND, RequestForm, RequestList } from "./Requests";
import { MeetPane, MeetingScreen } from "./Meeting";
import { DemoPane } from "./structure/DemoPane";
import { FeatureMap } from "./structure/FeatureMap";
import { ScreenMap } from "./structure/ScreenMap";
import { WholeMap } from "./structure/WholeMap";
import { NoStructure, type MapCtx, type MapSection } from "./structure/common";

/**
 * 프로젝트 방(카드 멤버): 데모 · 화면 구조도 · 기능 구조도 · 전체 구조도 | 대화 · 할 일 · 기록(결정·타임라인·기여) · 설정(링크·구조도·GitHub·영역·CODEOWNERS).
 * 앞의 네 칸은 소프트웨어 프로젝트만 — 설정에서 구조도(코드에서 뽑은 structure.json)나 데모 주소를 연결한 방에만 보인다.
 * 앱(네이티브)은 사람을 잇는 데 집중: 구조도 세 칸 대신 "작업실" 링크(웹에서 같은 방)를 둔다. 데모는 앱에서도.
 * 구조도에서 고른 대상은 "고치자"로 요청에 붙여 남긴다(ref). 요청·대화의 ref를 누르면 그 대상으로 돌아간다.
 * 요청: 누구나 남기고 공감, 멤버가 맡아 작업 요청서를 자기 에이전트에 붙인다(Requests.tsx).
 * 회의: 공개회의실 열기·들어가기·지난 기록(Meeting.tsx). 멤버가 아니어도 공개 화면의 "회의 중"으로 들어온다.
 * 공개 페이지(누구나): 역할 자리 · 타임라인 · 써보고 싶어요 · 기여.
 */

type Section = "demo" | MapSection | "chat" | "requests" | "meet" | "tasks" | "log" | "setup";
const SOFTWARE_ONLY: Section[] = ["demo", "screens", "features", "whole"];
/** 웹 작업실에서만(앱에서는 웹 링크로). */
const WEB_ONLY: Section[] = ["screens", "features", "whole"];
const SECTIONS: { id: Section; label: string }[] = [
  { id: "demo", label: "데모" },
  { id: "screens", label: "화면" },
  { id: "features", label: "기능" },
  { id: "whole", label: "전체" },
  { id: "chat", label: "대화" },
  { id: "requests", label: "요청" },
  { id: "meet", label: "회의" },
  { id: "tasks", label: "할 일" },
  { id: "log", label: "기록" },
  { id: "setup", label: "설정" },
];
const STATUS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "할 일" },
  { id: "doing", label: "진행 중" },
  { id: "done", label: "끝냄" },
];
const KIND_LABEL: Record<TimelineEntry["kind"], string> = { start: "시작", task: "끝냄", decision: "결정", merge: "반영됨", note: "소식" };

const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const time = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });

function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex justify-center bg-night">
      <div className="flex h-dvh w-full max-w-md flex-col">
        <header className="flex items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
          <h2 className="min-w-0 flex-1 truncate font-serif text-[22px]">{title}</h2>
        </header>
        {children}
      </div>
    </div>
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

export function RoomScreen({ id, onClose }: { id: string; onClose: () => void }) {
  const [picked, setSection] = useState<Section | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [asking, setAsking] = useState<RoomRef | null>(null);
  const [view, setView] = useState<RoomView | null>(null);
  // 구조도·데모는 소프트웨어 프로젝트(연결한 방)만. 처음 열면 그런 방은 데모, 아니면 대화.
  const software = Boolean(view && (view.room.structureUrl || view.room.demoUrl));
  const native = Capacitor.isNativePlatform();
  const allowed = (s: Section) => (software || !SOFTWARE_ONLY.includes(s)) && !(native && WEB_ONLY.includes(s));
  const section: Section = picked && allowed(picked) ? picked : software ? "demo" : "chat";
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

  // 대화는 5초마다 새 것만.
  const lastAt = messages.at(-1)?.at ?? 0;
  useEffect(() => {
    if (section !== "chat") return;
    const timer = setInterval(() => {
      roomApi.messages(id, lastAt).then(
        (r) => r.messages.length > 0 && setMessages((old) => [...old, ...r.messages.filter((m) => !old.some((o) => o.id === m.id))]),
        () => {},
      );
    }, 5000);
    return () => clearInterval(timer);
  }, [id, section, lastAt]);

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
    setSection(next);
    setFocus(target);
  };
  const ctx: MapCtx | null = view ? { view, busy, run, go, ask: setAsking } : null;
  const openRef = (ref: RoomRef) => {
    if (ref.kind === "screen") go("screens", ref.id);
    else go("features", ref.id);
  };
  const isMap = section === "screens" || section === "features" || section === "whole";
  const hasMap = Boolean(view?.structure && (view.structure.features.length > 0 || view.structure.screens.length > 0));

  return (
    <Overlay title={view?.card.title ?? ""} onClose={onClose}>
      <nav className="flex items-center gap-2 overflow-x-auto px-4 pb-3 [&_button]:shrink-0 [&_button]:whitespace-nowrap">
        {SECTIONS.filter((s) => allowed(s.id)).map((s) => (
          <span key={s.id} className="contents">
            {s.id === "chat" && software && native && (
              <a className="shrink-0 whitespace-nowrap rounded-full border border-line px-4 py-2 text-[14px]" href={workshopLink(id)} target="_blank" rel="noreferrer">
                작업실 ↗
              </a>
            )}
            {s.id === "chat" && software && <span aria-hidden="true" className="h-5 w-px shrink-0 bg-line" />}
            <Chip on={section === s.id} onClick={() => go(s.id, null)}>
              {s.label}
            </Chip>
          </span>
        ))}
      </nav>
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
      {view && section === "demo" && <DemoPane view={view} busy={busy} run={run} />}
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
  const [structure, setStructure] = useState(view.room.structureUrl === "self" ? "" : view.room.structureUrl);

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
        {view.room.structureUrl ? (
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-[14px]">{view.room.structureUrl === "self" ? view.card.title : view.room.structureUrl}</span>
            <button className="shrink-0 text-[13px] text-muted" disabled={busy} onClick={() => run(() => roomApi.structureUrl(id, ""))}>
              끊기
            </button>
          </div>
        ) : (
          <>
            <input className={inputClass} value={structure} onChange={(e) => setStructure(e.target.value)} placeholder="https://raw.githubusercontent.com/…/structure.json" />
            <div className="flex gap-2">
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
            <span className="flex-1">Pull requests · Deployment statuses</span>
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

/** 멤버가 아닌 사람이 보는 카드(웹 공개 페이지의 "자리 잡기"로도 온다): 데모 써보기 · 써보고 싶어요 · 빈 자리에 합류 → 방으로 · 요청 남기기·공감. */
export function PublicScreen({ id, onClose, onJoined }: { id: string; onClose: () => void; onJoined: () => void }) {
  const [view, setView] = useState<PublicView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [meeting, setMeeting] = useState(false);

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
  const demo = !view?.demoUrl ? "" : view.demoUrl === "self" ? (typeof window === "undefined" ? "" : withTenantQuery(`${window.location.origin}/`)) : view.demoUrl;
  return (
    <Overlay title={card?.title ?? ""} onClose={onClose}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-10">
        <ErrorLine error={error} />
        {card && view && (
          <>
            <div className="flex items-center gap-4">
              <ProjectTile kind={card.look?.kind ?? "icon"} src={lookSrc(card.id, card.look)} title={card.title} size={72} className="shrink-0 rounded-[20px]" />
              <div className="min-w-0">
                <p className="text-[19px] font-semibold leading-snug">{card.title}</p>
                {card.look?.line && <p className="mt-0.5 text-[14px] text-muted">{card.look.line}</p>}
              </div>
            </div>
            {view.meeting && (
              <button className="flex w-full items-center gap-3 rounded-2xl border border-marigold px-4 py-3 text-left" onClick={() => setMeeting(true)}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
                <span className="min-w-0 flex-1 truncate text-[15px]">{view.meeting.title}</span>
                <span className="shrink-0 text-[14px] text-marigold">회의 중</span>
              </button>
            )}
            {card.problem && <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{card.problem}</p>}
            {card.joined ? (
              <Button className="h-12 w-full" onClick={onJoined}>
                방 열기
              </Button>
            ) : (
              <Button tone={view.waiting ? "quiet" : "primary"} className="h-12 w-full" disabled={busy} onClick={wait}>
                써보고 싶어요 {view.waitlist > 0 ? view.waitlist : ""}
              </Button>
            )}
            {demo && (
              <a
                className="flex h-12 w-full items-center justify-center rounded-full border border-line text-[15px]"
                href={demo}
                target="_blank"
                rel="noreferrer"
                onClick={() => void requestApi.tried(id).catch(() => {})}
              >
                데모 써보기
              </a>
            )}
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {card.roles.map((r) => (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3 text-[14px]">
                  <span className="w-24 shrink-0 truncate">{r.name}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{r.names.join(", ")}</span>
                  <span className="text-muted">
                    {r.members.length}/{r.need}
                  </span>
                  {card.status === "forming" && !card.joined && r.members.length < r.need && (
                    <button className="shrink-0 rounded-full bg-marigold px-3 py-1 text-[13px] font-semibold text-night" disabled={busy} onClick={() => join(r.id)}>
                      합류
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {view.contributions.length > 0 && (
              <ul className="divide-y divide-line rounded-2xl border border-line">
                {view.contributions.map((c) => (
                  <li key={c.account} className="flex items-center gap-3 px-4 py-3 text-[14px]">
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="text-muted">
                      반영 {c.merge} · 끝냄 {c.task} · 결정 {c.decision}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <section className="space-y-2">
              <h3 className="text-[13px] text-muted">요청</h3>
              <RequestList cardId={id} />
            </section>
            <Timeline entries={view.timeline} />
          </>
        )}
      </div>
      {meeting && <MeetingScreen cardId={id} onClose={() => setMeeting(false)} />}
    </Overlay>
  );
}
