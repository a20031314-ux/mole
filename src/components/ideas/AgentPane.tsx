"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { agentApi, type AgentView } from "@/lib/agent/client";
import type { AgentItem } from "@/lib/agent/chat";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../ui";

/**
 * 프로젝트 방 "에이전트" 칸 — 연결 버튼 하나로 Claude Code와 채팅.
 * 연결 전: Claude 키(처음 한 번) + 저장소(기본 mole이 만들어 맡음 · 또는 내 GitHub 저장소) → [연결].
 * 연결 뒤: 작업 공간 준비 → 채팅(한 줄 = Claude Code 한 차례, 끝나면 작업 브랜치에 올림) → [PR].
 * 준비 중·일하는 중에는 2초마다 새 줄을 읽는다. 화면 글은 상태·오류·버튼 이름만.
 */

const KEY_URL = "https://console.anthropic.com/settings/keys";
const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

export function AgentPane({ cardId }: { cardId: string }) {
  const [view, setView] = useState<AgentView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);

  const run = useCallback(async (work: () => Promise<AgentView>) => {
    setBusy(true);
    try {
      setView(await work());
      setError(null);
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    agentApi.status(cardId).then(
      (v) => alive && setView(v),
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [cardId]);

  const live = Boolean(view?.session && (view.session.state === "preparing" || view.session.running));
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      agentApi.poll(cardId).then(setView, () => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [cardId, live]);

  if (!view) {
    return (
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
    );
  }

  if (!view.session) return <ConnectForm cardId={cardId} view={view} busy={busy} error={error} run={run} />;

  const s = view.session;
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 px-4 pb-2">
        <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted">
          {s.repo} · {s.branch}
        </p>
        {s.pr ? (
          <a className="inline-flex h-9 items-center rounded-full border border-line px-3 text-[13px]" href={s.pr.url} target="_blank" rel="noopener">
            PR #{s.pr.number} ↗
          </a>
        ) : (
          <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy || s.running || s.state !== "ready"} onClick={() => run(() => agentApi.pr(cardId))}>
            PR
          </Button>
        )}
        <button className="h-9 w-9 rounded-full border border-line text-muted" aria-label="에이전트 메뉴" onClick={() => setMenu(true)}>
          ⋯
        </button>
      </div>
      <Conversation items={s.items} state={s.state} running={s.running} failure={s.error} onRetry={() => run(() => agentApi.connect(cardId, { mode: "hosted" }))} busy={busy} />
      <Composer disabled={busy || s.running} onSend={(text) => run(() => agentApi.say(cardId, text))} />
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)}>
        <AgentMenu cardId={cardId} view={view} onDone={(next) => { setView(next); setMenu(false); }} />
      </Sheet>
    </>
  );
}

function ConnectForm({ cardId, view, busy, error, run }: { cardId: string; view: AgentView; busy: boolean; error: unknown; run: (work: () => Promise<AgentView>) => Promise<boolean> }) {
  const [claude, setClaude] = useState("");
  const [changeKey, setChangeKey] = useState(false);
  const [mode, setMode] = useState<"hosted" | "own">(view.hosting ? "hosted" : "own");
  const [repo, setRepo] = useState("");
  const [github, setGithub] = useState("");
  const needRepo = !view.repo;
  const useOwn = needRepo ? mode === "own" : !view.hosted;
  const needToken = useOwn && !view.key?.github;
  const keyReady = Boolean(view.key && !changeKey) || Boolean(claude.trim());
  const canConnect = view.ready && keyReady && (!needRepo || mode === "hosted" || repo.trim()) && (!needToken || github.trim());

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-8">
      {!view.ready && <p className="text-[14px] text-muted">이 서버에서는 작업 공간을 켤 수 없어요</p>}
      {view.key && !changeKey ? (
        <div className="flex items-center gap-2 rounded-xl border border-line px-4 py-3">
          <span className="flex-1 text-[14px]">
            Claude {view.key.kind === "api" ? "API 키" : "구독 토큰"} <span className="font-mono text-muted">{view.key.tail}</span>
          </span>
          <button className="text-[13px] text-muted underline" onClick={() => setChangeKey(true)}>
            바꾸기
          </button>
        </div>
      ) : (
        <Field label="Claude 키">
          <input className={inputClass} type="password" autoComplete="off" placeholder="sk-ant-api… / sk-ant-oat…" value={claude} onChange={(e) => setClaude(e.target.value)} />
          <a className="mt-1.5 inline-block text-[13px] text-muted underline" href={KEY_URL} target="_blank" rel="noopener">
            키 받기 ↗
          </a>
        </Field>
      )}

      {needRepo ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="저장소">
            {view.hosting && (
              <Chip on={mode === "hosted"} onClick={() => setMode("hosted")}>
                mole에 저장소 만들기
              </Chip>
            )}
            <Chip on={mode === "own"} onClick={() => setMode("own")}>
              내 GitHub 저장소
            </Chip>
          </div>
          {mode === "own" && (
            <Field label="저장소">
              <input className={inputClass} placeholder="owner/name" value={repo} onChange={(e) => setRepo(e.target.value)} />
            </Field>
          )}
        </div>
      ) : (
        <p className="font-mono text-[13px] text-muted">{view.repo}</p>
      )}

      {needToken && (
        <Field label="GitHub 토큰">
          <input className={inputClass} type="password" autoComplete="off" placeholder="github_pat_…" value={github} onChange={(e) => setGithub(e.target.value)} />
          <a className="mt-1.5 inline-block text-[13px] text-muted underline" href={TOKEN_URL} target="_blank" rel="noopener">
            토큰 만들기 ↗
          </a>
        </Field>
      )}

      <Button
        className="w-full"
        disabled={busy || !canConnect}
        onClick={() =>
          run(() =>
            agentApi.connect(cardId, {
              claude: claude.trim() || undefined,
              github: github.trim() || undefined,
              mode: needRepo ? mode : view.hosted ? "hosted" : "own",
              repo: repo.trim() || undefined,
            }),
          )
        }
      >
        {busy ? "연결하는 중…" : "연결"}
      </Button>
      <ErrorLine error={error} />
    </div>
  );
}

function Conversation({ items, state, running, failure, onRetry, busy }: { items: AgentItem[]; state: "preparing" | "ready" | "failed"; running: boolean; failure: string; onRetry: () => void; busy: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items.length, running]);
  return (
    <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pb-3" aria-live="polite">
      {items.map((item) => (
        <AgentLine key={item.id} item={item} />
      ))}
      {state === "preparing" && <li className="text-[13px] text-muted">작업 공간 준비 중…</li>}
      {state === "failed" && (
        <li className="flex items-center gap-2 text-[13px]">
          <span className="text-rose">{failure || "작업 공간을 켜지 못했어요"}</span>
          <button className="text-muted underline disabled:opacity-40" disabled={busy} onClick={onRetry}>
            다시
          </button>
        </li>
      )}
      {state === "ready" && running && <li className="text-[13px] text-muted">일하는 중…</li>}
      <div ref={end} />
    </ul>
  );
}

function AgentLine({ item }: { item: AgentItem }) {
  if (item.kind === "user") {
    return (
      <li className="flex justify-end">
        <span className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-marigold px-3 py-2 text-[15px] text-night">{item.text}</span>
      </li>
    );
  }
  if (item.kind === "tool") return <li className="truncate font-mono text-[12px] text-muted">› {item.text}</li>;
  if (item.kind === "done") return <li className="text-[12px] text-marigold">✓ {item.text}</li>;
  if (item.kind === "error") return <li className="whitespace-pre-wrap text-[13px] text-rose">{item.text}</li>;
  return (
    <li className="flex">
      <span className="max-w-[90%] whitespace-pre-wrap break-words rounded-2xl bg-surface px-3 py-2 text-[15px]">{item.text}</span>
    </li>
  );
}

function Composer({ disabled, onSend }: { disabled: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState("");
  const send = async () => {
    const body = text.trim();
    if (!body || disabled) return;
    if (await onSend(body)) setText("");
  };
  return (
    <div className="flex items-end gap-2 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3">
      <textarea
        className={`${inputClass} max-h-40 min-h-12 flex-1 resize-none`}
        rows={1}
        value={text}
        aria-label="에이전트에게"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
      />
      <Button className="h-12" disabled={disabled || !text.trim()} onClick={send}>
        보내기
      </Button>
    </div>
  );
}

function AgentMenu({ cardId, view, onDone }: { cardId: string; view: AgentView; onDone: (next: AgentView) => void }) {
  const [login, setLogin] = useState("");
  const [moved, setMoved] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <h3 className="text-[15px] font-semibold">에이전트</h3>
      <Button tone="quiet" className="w-full" disabled={busy} onClick={() => act(async () => onDone(await agentApi.disconnect(cardId)))}>
        연결 끊기
      </Button>
      <Button tone="danger" className="w-full" disabled={busy} onClick={() => act(async () => onDone(await agentApi.disconnect(cardId, true)))}>
        Claude 키 지우기
      </Button>
      {view.canTransfer && (
        <div className="space-y-2 border-t border-line pt-4">
          <Field label="내 GitHub로 넘기기">
            <input className={inputClass} placeholder="GitHub 아이디" value={login} onChange={(e) => setLogin(e.target.value)} />
          </Field>
          <Button tone="quiet" className="w-full" disabled={busy || !login.trim()} onClick={() => act(async () => setMoved((await agentApi.transfer(cardId, login.trim())).to))}>
            넘기기
          </Button>
          {moved && <p className="text-[13px] text-muted">GitHub에서 수락하면 {moved}</p>}
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
