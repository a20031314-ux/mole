"use client";

import { useEffect, useRef, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { meetApi, requestApi, type MeetingMessageView, type MeetingState } from "@/lib/ideas/client";
import type { MeetingKind, MeetingRecord } from "@/lib/ideas/meeting";
import { Button, Chip, ErrorLine, Field, Icon, Sheet, inputClass } from "../ui";
import { CreditCost, CreditLeft } from "./Credits";

/**
 * 회의(공개회의실에서 여는 생방송): 외부 방송(유튜브는 끼워 넣기) + 채팅·건의(3초마다 새 것) + 띄운 데모.
 * 진행자(카드 멤버): 데모 띄우기 · AI 정리(요청 초안) · 글 → 요청 · 숨기기 · 막기 · 끝내기(요약).
 * 방의 "회의" 칸(MeetPane)과 공개 화면의 "회의 중" 배너에서 연다.
 */

const time = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });

function demoSrc(url: string): string {
  if (!url) return "";
  if (url !== "self") return url;
  return typeof window === "undefined" ? "" : withTenantQuery(`${window.location.origin}/`);
}

export function MeetingScreen({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const [state, setState] = useState<MeetingState | null>(null);
  const [messages, setMessages] = useState<MeetingMessageView[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<MeetingMessageView | null>(null);
  const [sheet, setSheet] = useState<"demo" | "close" | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastAt = messages.at(-1)?.at ?? 0;
  const live = Boolean(state?.meeting && state.meeting.endedAt === null);

  // 처음엔 전부(since 0), 그다음은 3초마다 새 글만. 숨김은 hiddenIds로 맞춘다.
  useEffect(() => {
    let alive = true;
    const load = () =>
      meetApi.get(cardId, lastAt).then(
        (next) => {
          if (!alive) return;
          setState((old) => ({ ...next, records: next.records ?? old?.records ?? null }));
          setMessages((old) => {
            const hidden = new Set(next.hiddenIds);
            const merged = [...old, ...next.messages.filter((m) => !old.some((o) => o.id === m.id))];
            return merged.flatMap((m) => {
              const fresh = next.messages.find((n) => n.id === m.id) ?? m;
              if (hidden.has(m.id) && !next.isHost) return [];
              return [{ ...fresh, hidden: hidden.has(m.id) }];
            });
          });
          setError(null);
        },
        (caught) => alive && setError(caught),
      );
    void load();
    const timer = live || !state ? setInterval(load, 3000) : null;
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
    // lastAt이 바뀔 때마다 since를 새로. tick = 진행자 동작 뒤 바로 다시.
  }, [cardId, lastAt, live, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setError(null);
      // 진행자 동작(요청됨·숨김·초안)은 옛 글에도 닿으니 처음부터 다시.
      setMessages([]);
      setTick((t) => t + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const meeting = state?.meeting ?? null;
  const host = Boolean(state?.isHost);
  const demo = demoSrc(meeting?.demoUrl ?? "");

  return (
    <div className="fixed inset-0 z-[45] flex justify-center bg-night">
      <div className="flex h-dvh w-full max-w-md flex-col">
        <header className="flex items-center gap-3 px-4 pb-3 pt-[max(env(safe-area-inset-top),16px)]">
          <button aria-label="뒤로" onClick={onClose}>
            <Icon.back className="h-6 w-6" />
          </button>
          <h2 className="min-w-0 flex-1 truncate font-serif text-[20px]">{meeting?.title ?? ""}</h2>
          {meeting && <span className={`shrink-0 text-[13px] ${live ? "text-marigold" : "text-muted"}`}>{live ? "회의 중" : "끝남"}</span>}
        </header>

        {meeting?.embed ? (
          <iframe title="방송" src={meeting.embed} className="aspect-video w-full shrink-0 bg-surface" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
        ) : (
          meeting?.streamUrl && (
            <a className="mx-4 flex h-11 shrink-0 items-center justify-center rounded-full border border-line text-[14px]" href={meeting.streamUrl} target="_blank" rel="noreferrer">
              방송 보기 ↗
            </a>
          )
        )}

        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3">
          {demo && (
            <a
              className="rounded-full bg-marigold px-4 py-2 text-[14px] font-semibold text-night"
              href={demo}
              target="_blank"
              rel="noreferrer"
              onClick={() => void requestApi.tried(cardId).catch(() => {})}
            >
              데모 써보기
            </a>
          )}
          {meeting && meeting.requests > 0 && <span className="text-[13px] text-muted">요청 {meeting.requests}</span>}
          {host && live && (
            <span className="ml-auto flex gap-2">
              <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={() => setSheet("demo")}>
                데모
              </Button>
              {state?.credits && <CreditLeft cardId={cardId} value={state.credits.left} />}
              {state?.aiReady && (
                <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy || (state.credits !== null && state.credits.left < state.credits.prices.draft)} onClick={() => run(() => meetApi.draft(cardId))}>
                  AI 정리{state.credits && <CreditCost value={state.credits.prices.draft} />}
                </Button>
              )}
              <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={() => setSheet("close")}>
                끝내기
              </Button>
            </span>
          )}
        </div>
        <div className="px-4 pt-2">
          <ErrorLine error={error} />
        </div>

        {host && live && meeting && meeting.drafts.length > 0 && <Drafts cardId={cardId} drafts={meeting.drafts} busy={busy} run={run} />}
        {meeting && !live && <EndedSummary cardId={cardId} meetingId={meeting.id} summary={meeting.summary} host={host} run={run} busy={busy} />}

        <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
          {messages.map((m) => (
            <li key={m.id} className={`flex flex-col items-start ${m.hidden ? "opacity-40" : ""}`}>
              <span className="mb-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                {m.name}
                {m.host && <span className="text-marigold">진행</span>}
                <span>{time(m.at)}</span>
              </span>
              <button
                className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-left text-[15px] ${m.kind === "suggest" ? "border border-marigold" : m.own ? "bg-marigold/20" : "bg-surface"}`}
                disabled={!host || !live}
                onClick={() => setPicked(m)}
              >
                {m.kind === "suggest" && <span className="mr-1.5 text-[12px] font-semibold text-marigold">건의</span>}
                {m.text}
                {m.requestId && <span className="ml-1.5 text-[12px] text-marigold">요청됨</span>}
              </button>
            </li>
          ))}
          <div ref={end} />
        </ul>

        {live && <Composer cardId={cardId} muted={Boolean(meeting?.muted)} onSent={() => setTick((t) => t + 1)} />}
      </div>

      {picked && (
        <Sheet open onClose={() => setPicked(null)}>
          <div className="space-y-2">
            <p className="line-clamp-3 text-[14px] text-muted">{picked.text}</p>
            {!picked.requestId && (
              <Button className="h-11 w-full" disabled={busy} onClick={() => run(() => meetApi.request(cardId, picked.id)).then(() => setPicked(null))}>
                요청으로
              </Button>
            )}
            <Button tone="quiet" className="h-11 w-full" disabled={busy} onClick={() => run(() => meetApi.hide(cardId, picked.id, !picked.hidden)).then(() => setPicked(null))}>
              {picked.hidden ? "다시 보이기" : "숨기기"}
            </Button>
            {!picked.host && (
              <Button tone="danger" className="h-11 w-full" disabled={busy} onClick={() => run(() => meetApi.mute(cardId, picked.id)).then(() => setPicked(null))}>
                이 회의에서 막기
              </Button>
            )}
          </div>
        </Sheet>
      )}
      {sheet === "demo" && state && (
        <DemoSheet
          current={meeting?.demoUrl ?? ""}
          previews={state.previews}
          busy={busy}
          onPick={(url) => run(() => meetApi.demo(cardId, url)).then(() => setSheet(null))}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "close" && (
        <CloseSheet aiReady={Boolean(state?.aiReady) && (!state?.credits || state.credits.left >= state.credits.prices.summary)} cost={state?.credits?.prices.summary ?? null} busy={busy} onClose={() => setSheet(null)} onDone={(summary) => run(() => meetApi.close(cardId, summary)).then(() => setSheet(null))} />
      )}
    </div>
  );
}

function Composer({ cardId, muted, onSent }: { cardId: string; muted: boolean; onSent: () => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<MeetingKind>("chat");
  const [error, setError] = useState<unknown>(null);
  async function send() {
    const body = text.trim();
    if (!body) return;
    try {
      await meetApi.say(cardId, body, kind);
      setText("");
      setKind("chat");
      setError(null);
      onSent();
    } catch (caught) {
      setError(caught);
    }
  }
  return (
    <div className="shrink-0 space-y-2 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
      <ErrorLine error={error} />
      <div className="flex gap-2">
        <Chip on={kind === "suggest"} onClick={() => setKind(kind === "suggest" ? "chat" : "suggest")}>
          건의
        </Chip>
        <input
          className={`${inputClass} flex-1`}
          value={text}
          disabled={muted}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
        />
        <Button className="h-12" disabled={muted || !text.trim()} onClick={send}>
          보내기
        </Button>
      </div>
    </div>
  );
}

function Drafts({ cardId, drafts, busy, run }: { cardId: string; drafts: { id: string; text: string; from: string[] }[]; busy: boolean; run: (work: () => Promise<unknown>) => Promise<void> }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  return (
    <section className="max-h-[38dvh] shrink-0 space-y-2 overflow-y-auto border-b border-line px-4 py-3">
      <h3 className="text-[13px] text-muted">요청 초안 {drafts.length}</h3>
      {drafts.map((d) => (
        <div key={d.id} className="space-y-2 rounded-2xl border border-marigold/60 bg-surface p-3">
          <textarea className={`${inputClass} min-h-16 resize-none py-2 text-[14px]`} value={edits[d.id] ?? d.text} onChange={(e) => setEdits((x) => ({ ...x, [d.id]: e.target.value }))} />
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span>글 {d.from.length}</span>
            <Button tone="quiet" className="ml-auto h-8 px-3 text-[13px]" disabled={busy} onClick={() => run(() => meetApi.dropDraft(cardId, d.id))}>
              버리기
            </Button>
            <Button className="h-8 px-3 text-[13px]" disabled={busy || !(edits[d.id] ?? d.text).trim()} onClick={() => run(() => meetApi.acceptDraft(cardId, d.id, edits[d.id] ?? d.text))}>
              요청으로
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function DemoSheet({ current, previews, busy, onPick, onClose }: { current: string; previews: { label: string; url: string }[]; busy: boolean; onPick: (url: string) => void; onClose: () => void }) {
  const [url, setUrl] = useState(current && current !== "self" ? current : "");
  const row = "w-full rounded-2xl border px-4 py-3 text-left text-[14px]";
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-2">
        <button className={`${row} ${current === "self" ? "border-marigold" : "border-line"}`} disabled={busy} onClick={() => onPick("self")}>
          이 서비스
        </button>
        {previews.map((p) => (
          <button key={p.url} className={`${row} ${current === p.url ? "border-marigold" : "border-line"}`} disabled={busy} onClick={() => onPick(p.url)}>
            <span className="line-clamp-1">{p.label}</span>
          </button>
        ))}
        <div className="flex gap-2">
          <input className={`${inputClass} flex-1`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" />
          <Button className="h-12" disabled={busy || !url.trim()} onClick={() => onPick(url.trim())}>
            띄우기
          </Button>
        </div>
        {current && (
          <Button tone="quiet" className="h-11 w-full" disabled={busy} onClick={() => onPick("")}>
            내리기
          </Button>
        )}
      </div>
    </Sheet>
  );
}

function CloseSheet({ aiReady, cost, busy, onClose, onDone }: { aiReady: boolean; cost: number | null; busy: boolean; onClose: () => void; onDone: (summary: string) => void }) {
  const [summary, setSummary] = useState("");
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-3">
        <Field label="요약">
          <textarea className={`${inputClass} min-h-32 resize-none py-3`} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder={aiReady ? (cost ? `비우면 AI 초안 · ${cost}크레딧` : "비우면 AI 초안") : "- 결정\n- 남은 일"} />
        </Field>
        <Button className="h-12 w-full" disabled={busy} onClick={() => onDone(summary)}>
          회의 끝내기
        </Button>
      </div>
    </Sheet>
  );
}

function EndedSummary({ cardId, meetingId, summary, host, busy, run }: { cardId: string; meetingId: string; summary: string; host: boolean; busy: boolean; run: (work: () => Promise<unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(summary);
  return (
    <section className="max-h-[40dvh] shrink-0 space-y-2 overflow-y-auto border-b border-line px-4 py-3">
      {editing ? (
        <>
          <textarea className={`${inputClass} min-h-32 resize-none py-3 text-[14px]`} value={text} onChange={(e) => setText(e.target.value)} />
          <Button className="h-10 w-full" disabled={busy} onClick={() => run(() => meetApi.summary(cardId, meetingId, text)).then(() => setEditing(false))}>
            저장
          </Button>
        </>
      ) : (
        <>
          {summary && <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{summary}</p>}
          {host && (
            <button className="text-[13px] text-muted" onClick={() => setEditing(true)}>
              요약 고치기
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** 방의 "회의" 칸: 회의 중이면 들어가기, 아니면 열기 + 지난 회의 기록. */
export function MeetPane({ cardId, onOpen }: { cardId: string; onOpen: () => void }) {
  const [state, setState] = useState<MeetingState | null>(null);
  const [title, setTitle] = useState("");
  const [stream, setStream] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    // 글은 빼고(since = 끝) 회의 상태와 지난 기록만.
    meetApi.get(cardId, Number.MAX_SAFE_INTEGER, true).then(
      (next) => alive && setState(next),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [cardId]);

  async function open() {
    setBusy(true);
    try {
      await meetApi.open(cardId, title, stream);
      onOpen();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const live = state?.meeting && state.meeting.endedAt === null ? state.meeting : null;
  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-8">
      <ErrorLine error={error} />
      {live ? (
        <button className="flex w-full items-center gap-3 rounded-2xl border border-marigold bg-surface px-4 py-4 text-left" onClick={onOpen}>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-semibold">{live.title}</span>
            <span className="text-[13px] text-muted">{time(live.startedAt)}부터</span>
          </span>
          <span className="text-[14px] text-marigold">들어가기</span>
        </button>
      ) : (
        state?.isHost && (
          <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
            <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="이번 주 요청 정리" />
            <input className={inputClass} value={stream} onChange={(e) => setStream(e.target.value)} placeholder="https://youtube.com/live/…" inputMode="url" />
            <Button className="h-11 w-full" disabled={busy || !title.trim()} onClick={open}>
              회의 열기
            </Button>
          </section>
        )
      )}
      {(state?.records ?? []).length > 0 && <Records records={state!.records!} />}
    </div>
  );
}

function Records({ records }: { records: MeetingRecord[] }) {
  return (
    <section className="space-y-2">
      <h3 className="text-[13px] text-muted">지난 회의</h3>
      <ul className="space-y-2">
        {records.map((r) => (
          <li key={r.id} className="space-y-1.5 rounded-2xl border border-line p-4">
            <p className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{r.title}</span>
              <span className="shrink-0 text-[12px] text-muted">
                {day(r.startedAt)} · 글 {r.messages} · 요청 {r.requests}
              </span>
            </p>
            {r.summary && <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-muted">{r.summary}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
