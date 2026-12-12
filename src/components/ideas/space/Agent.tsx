"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { workbenchApi, type ThreadView, type WorkbenchView } from "@/lib/ideas/workbenchClient";
import { STATUS_LABEL, statusChips, type ProjectStatus, type ThreadStatus, type ThreadSummary } from "@/lib/ideas/workbench";
import { Button, ErrorLine, inputClass } from "../../ui";

/**
 * 에이전트 작업 공간 블록 — 상태창 · 코디네이터 · 스레드 목록 · 스레드 · 결과물(lib/ideas/workbench.ts).
 * 블록이 몇 개든 카드마다 엔진 읽기 하나(3초마다)를 같이 쓰고, 고른 스레드도 같이 본다(목록·칸반에서 고르면 스레드 블록이 연다).
 */

type Store = { view: WorkbenchView | null; error: unknown; selected: string; subs: Set<() => void>; timer: ReturnType<typeof setInterval> | null; users: number };
const stores = new Map<string, Store>();

function storeOf(cardId: string): Store {
  let s = stores.get(cardId);
  if (!s) {
    s = { view: null, error: null, selected: "", subs: new Set(), timer: null, users: 0 };
    stores.set(cardId, s);
  }
  return s;
}

function emit(s: Store) {
  s.subs.forEach((f) => f());
}

export function refreshWorkbench(cardId: string) {
  const s = storeOf(cardId);
  return workbenchApi.get(cardId).then(
    (view) => {
      s.view = view;
      s.error = null;
      if (!s.selected && view.threads[0]) s.selected = view.threads[0].id;
      emit(s);
    },
    (error) => {
      s.error = error;
      emit(s);
    },
  );
}

/** 스레드 블록에 그 스레드를 연다(목록·칸반·결과물·직접 코드 mole.open). */
export function openThread(cardId: string, id: string) {
  const s = storeOf(cardId);
  s.selected = id;
  emit(s);
}

/** 블록 하나가 붙으면 읽기를 돌리고, 마지막 블록이 떨어지면 멈춘다. */
function attach(cardId: string) {
  const s = storeOf(cardId);
  s.users += 1;
  if (!s.timer) {
    refreshWorkbench(cardId);
    s.timer = setInterval(() => refreshWorkbench(cardId), 3000);
  }
  return () => {
    s.users -= 1;
    if (s.users === 0 && s.timer) {
      clearInterval(s.timer);
      s.timer = null;
    }
  };
}

function subscribe(cardId: string, f: () => void) {
  const s = storeOf(cardId);
  s.subs.add(f);
  return () => {
    s.subs.delete(f);
  };
}

function snapshot(cardId: string) {
  const s = storeOf(cardId);
  const v = s.view;
  return `${v ? v.threads.map((t) => t.updated + t.status).join() + v.coord.length + JSON.stringify(v.status) : ""}|${s.selected}|${s.error ? 1 : 0}`;
}

function useWorkbench(cardId: string) {
  useEffect(() => {
    const detach = attach(cardId);
    return detach;
  }, [cardId]);
  useSyncExternalStore(
    (f) => subscribe(cardId, f),
    () => snapshot(cardId),
    () => "",
  );
  const s = storeOf(cardId);
  return { view: s.view, error: s.error, selected: s.selected };
}

const roleName = (view: WorkbenchView | null, id: string) => view?.workflow.roles.find((r) => r.id === id)?.name ?? id;

const DOT: Record<ThreadStatus, string> = {
  working: "bg-marigold animate-pulse",
  asking: "bg-marigold",
  review: "bg-ink",
  done: "bg-muted/50",
};

function Face({ name }: { name: string }) {
  return (
    <span title={name} className="-ml-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-surface bg-line text-[12px] font-semibold first:ml-0">
      {name.slice(0, 1)}
    </span>
  );
}

/** 상태창 — 작업 중 · 확인 필요 · 회의 중 · 참여(얼굴) · 구경(숫자) · 업무 시간. */
export function StatusBlock({ cardId }: { cardId: string }) {
  const { view, error } = useWorkbench(cardId);
  if (!view) return <ErrorLine error={error} />;
  return <StatusRow status={view.status} />;
}

export function StatusRow({ status }: { status: ProjectStatus }) {
  const pill = "inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[14px]";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`${pill} ${status.working > 0 ? "border-marigold/60" : ""}`}>
        <span className={`h-2 w-2 rounded-full ${status.working > 0 ? "animate-pulse bg-marigold" : "bg-muted/50"}`} />
        {status.working > 0 ? `작업 중 ${status.working}` : "쉬는 중"}
      </span>
      {status.asking > 0 && <span className={`${pill} border-marigold text-marigold`}>확인 필요 {status.asking}</span>}
      {status.meeting && (
        <span className={pill}>
          <span className="h-2 w-2 rounded-full bg-ink" />
          회의 중
        </span>
      )}
      <span className={pill}>
        {status.participants.length > 0 && (
          <span className="flex">
            {status.participants.slice(0, 5).map((p) => (
              <Face key={p.id} name={p.name} />
            ))}
          </span>
        )}
        참여 {status.participants.length}명
      </span>
      <span className={pill} title={status.viewerNames.join(", ")}>
        구경 {status.viewers}명
      </span>
      {status.onDuty > 0 && <span className={`${pill} text-muted`}>업무 시간 {status.onDuty}명</span>}
      {status.runner === "mock" && <span className="ml-auto text-[12px] text-muted">연습 실행기</span>}
      {status.runner === "claude" && <span className="ml-auto text-[12px] text-muted">Claude Code</span>}
    </div>
  );
}

/** 카드 목록 한 줄(작은 글자) — 아무 일도 없으면 안 보임. */
export function StatusLine({ status }: { status: ProjectStatus | undefined }) {
  if (!status) return null;
  const chips = statusChips(status);
  if (chips.length === 0) return null;
  return (
    <p className="flex items-center gap-1.5 text-[12px] text-muted">
      {status.working > 0 && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-marigold" />}
      <span>{chips.join(" · ")}</span>
    </p>
  );
}

/** 코디네이터 — 말하면 일을 스레드로 나눠 역할에게 맡기고, 아니면 지금 상황을 답한다. */
export function CoordinatorBlock({ cardId }: { cardId: string }) {
  const { view, error } = useWorkbench(cardId);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = view?.coord.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [count]);
  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await workbenchApi.coordSay(cardId, text.trim());
      setText("");
      setErr(null);
      await refreshWorkbench(cardId);
      if (r.threads[0]) openThread(cardId, r.threads[0]);
    } catch (caught) {
      setErr(caught);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {view?.coord.map((c) => (
          <div key={c.id} className={c.who === "me" ? "flex justify-end" : ""}>
            <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-[14px] leading-snug ${c.who === "me" ? "bg-line" : "border border-line"}`}>
              {c.who === "coord" && <p className="mb-0.5 text-[12px] text-marigold">코디네이터</p>}
              {c.text}
              {c.threads && c.threads.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {c.threads.map((id) => {
                    const t = view.threads.find((x) => x.id === id);
                    return t ? (
                      <button key={id} className="rounded-full border border-line px-2.5 py-0.5 text-[12px]" onClick={() => openThread(cardId, id)}>
                        {t.title}
                      </button>
                    ) : null;
                  })}
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <ErrorLine error={err ?? error} />
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <input className={`${inputClass} h-11 min-w-0 flex-1`} aria-label="코디네이터에게" placeholder="할 일을 말하기" value={text} onChange={(e) => setText(e.target.value)} />
        <Button className="h-11 px-4 text-[14px]" disabled={busy || !text.trim()}>
          보내기
        </Button>
      </form>
    </div>
  );
}

/** 스레드 목록 — 확인 필요 · 작업 중 먼저, + 스레드(이름·역할). */
export function ThreadsBlock({ cardId }: { cardId: string }) {
  const { view, error, selected } = useWorkbench(cardId);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [role, setRole] = useState("");
  const order: ThreadStatus[] = ["asking", "working", "review", "done"];
  const list = [...(view?.threads ?? [])].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.updated - a.updated);
  return (
    <div className="flex h-full flex-col">
      <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
        {list.map((t) => (
          <li key={t.id}>
            <button
              className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left ${t.id === selected ? "border-marigold/70" : "border-line"}`}
              onClick={() => openThread(cardId, t.id)}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[t.status]}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">{t.title}</span>
                <span className="block truncate text-[12px] text-muted">
                  {roleName(view, t.role)} · {STATUS_LABEL[t.status]}
                  {t.outputs.length > 0 ? ` · 결과물 ${t.outputs.length}` : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
        {view && list.length === 0 && <li className="py-6 text-center text-[14px] text-muted">스레드 없음</li>}
      </ul>
      <ErrorLine error={error} />
      {adding ? (
        <form
          className="mt-2 flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const r = await workbenchApi.newThread(cardId, title.trim(), role || view?.workflow.roles[0]?.id || "dev");
            setTitle("");
            setAdding(false);
            await refreshWorkbench(cardId);
            openThread(cardId, r.thread.id);
          }}
        >
          <input autoFocus className={`${inputClass} h-10 min-w-0 flex-1`} aria-label="스레드 이름" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className={`${inputClass} h-10`} aria-label="역할" value={role} onChange={(e) => setRole(e.target.value)}>
            {view?.workflow.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <Button className="h-10 px-4 text-[13px]">만들기</Button>
        </form>
      ) : (
        <button className="mt-2 rounded-xl border border-dashed border-line py-2 text-[14px] text-muted" onClick={() => setAdding(true)}>
          + 스레드
        </button>
      )}
    </div>
  );
}

/** 스레드 — 고른 스레드의 차례·결과물·확인 요청, 이어서 말하기·끝내기. */
export function ThreadBlock({ cardId }: { cardId: string }) {
  const { view, selected } = useWorkbench(cardId);
  const summary = view?.threads.find((t) => t.id === selected) ?? null;
  const [thread, setThread] = useState<ThreadView | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const stamp = summary ? `${summary.id}:${summary.updated}:${summary.status}` : "";
  const bottom = useRef<HTMLDivElement>(null);
  const shown = thread ? `${thread.id}:${thread.items.length}:${thread.outputs.length}` : "";
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    workbenchApi.thread(cardId, selected).then(
      (r) => {
        if (!alive) return;
        setThread(r.thread);
        setNames(r.names);
      },
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [cardId, selected, stamp]);
  if (!summary || !thread || thread.id !== selected) return <p className="py-6 text-center text-[14px] text-muted">{view ? "스레드를 고르기" : ""}</p>;

  async function act(work: () => Promise<{ thread: ThreadView }>) {
    setBusy(true);
    try {
      const r = await work();
      setThread(r.thread);
      setError(null);
      await refreshWorkbench(cardId);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex items-center gap-2">
        <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[thread.status]}`} />
        <p className="min-w-0 flex-1 truncate text-[15px] font-semibold">{thread.title}</p>
        <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]">{roleName(view, thread.role)}</span>
        <span className="shrink-0 text-[12px] text-muted">{STATUS_LABEL[thread.status]}</span>
        {thread.status !== "done" && (
          <button className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]" disabled={busy} onClick={() => act(() => workbenchApi.close(cardId, thread.id))}>
            끝내기
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {thread.items.map((x) =>
          x.who === "system" ? (
            <p key={x.id} className="text-center text-[12px] text-muted">
              {x.text}
            </p>
          ) : (
            <div key={x.id} className={x.who === "me" ? "flex justify-end" : ""}>
              <div className={`max-w-[88%] rounded-2xl px-3 py-2 text-[14px] leading-snug ${x.who === "me" ? "bg-line" : "border border-line"}`}>
                <p className="mb-0.5 text-[12px] text-muted">{x.who === "me" ? (names[x.by] ?? "") : roleName(view, x.by)}</p>
                {x.text}
              </div>
            </div>
          ),
        )}
        {thread.pending && (
          <p className="flex items-center gap-2 text-[13px] text-muted">
            <span className="h-2 w-2 animate-pulse rounded-full bg-marigold" />
            {roleName(view, thread.role)} 작업 중…
          </p>
        )}
        {thread.outputs.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {thread.outputs.map((o) => (
              <OutputChip key={o.id} kind={o.kind} title={o.title} url={o.url} />
            ))}
          </div>
        )}
        <div ref={bottom} />
      </div>
      {thread.status === "asking" && (
        <div className="mt-2 flex items-center gap-2 rounded-xl border border-marigold/70 px-3 py-2">
          <p className="min-w-0 flex-1 text-[14px]">{thread.ask}</p>
          <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={() => act(() => workbenchApi.decide(cardId, thread.id, false))}>
            아니요
          </Button>
          <Button className="h-9 px-4 text-[13px]" disabled={busy} onClick={() => act(() => workbenchApi.decide(cardId, thread.id, true))}>
            예
          </Button>
        </div>
      )}
      <ErrorLine error={error} />
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const said = text.trim();
          setText("");
          act(() => workbenchApi.say(cardId, thread.id, said));
        }}
      >
        <input className={`${inputClass} h-11 min-w-0 flex-1`} aria-label="스레드에 말하기" value={text} disabled={Boolean(thread.pending)} onChange={(e) => setText(e.target.value)} />
        <Button className="h-11 px-4 text-[14px]" disabled={busy || Boolean(thread.pending) || !text.trim()}>
          보내기
        </Button>
      </form>
    </div>
  );
}

const KIND_LABEL = { pr: "PR", demo: "데모", file: "파일" } as const;

function OutputChip({ kind, title, url }: { kind: keyof typeof KIND_LABEL; title: string; url: string }) {
  const inner = (
    <>
      <span className="text-[11px] text-marigold">{KIND_LABEL[kind]}</span>
      <span className="truncate">{title}</span>
    </>
  );
  const cls = "inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-[13px]";
  return url ? (
    <a className={cls} href={url} target="_blank" rel="noreferrer">
      {inner}
    </a>
  ) : (
    <span className={cls}>{inner}</span>
  );
}

/** 결과물 — 모든 스레드의 PR·데모·파일, 새것 먼저. 누르면 그 스레드. */
export function OutputsBlock({ cardId }: { cardId: string }) {
  const { view, error } = useWorkbench(cardId);
  const rows = (view?.threads ?? []).flatMap((t: ThreadSummary) => t.outputs.map((o) => ({ ...o, thread: t }))).sort((a, b) => b.at - a.at);
  if (!view) return <ErrorLine error={error} />;
  if (rows.length === 0) return <p className="py-4 text-center text-[14px] text-muted">결과물 없음</p>;
  return (
    <ul className="grid h-full grid-cols-1 content-start gap-2 overflow-y-auto sm:grid-cols-2">
      {rows.map((o) => (
        <li key={o.id} className="flex items-center gap-2 rounded-xl border border-line px-3 py-2">
          <span className="w-10 shrink-0 text-[12px] text-marigold">{KIND_LABEL[o.kind]}</span>
          <button className="min-w-0 flex-1 text-left" onClick={() => openThread(cardId, o.thread.id)}>
            <span className="block truncate text-[14px]">{o.title}</span>
            <span className="block truncate text-[12px] text-muted">{roleName(view, o.thread.role)}</span>
          </button>
          {o.url && (
            <a className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]" href={o.url} target="_blank" rel="noreferrer">
              열기
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** 직접 코드의 mole.threads() — 엔진의 같은 읽기를 쓴다(읽기만). */
export async function threadsForFrame(cardId: string) {
  const s = storeOf(cardId);
  if (!s.view) await refreshWorkbench(cardId);
  return (s.view?.threads ?? []).map((t) => ({ id: t.id, title: t.title, role: t.role, status: t.status, last: t.last, outputs: t.outputs.length }));
}
