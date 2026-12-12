"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { spaceApi, type ProjectCardView, type SpaceChatView } from "@/lib/ideas/spaceClient";
import { lookSrc } from "@/lib/ideas/client";
import { ProjectTile } from "../ProjectTile";
import { SHORTCUT_LABEL, type ChecklistItem, type ShortcutTarget } from "@/lib/ideas/space";
import { Button, ErrorLine, inputClass } from "../../ui";
import { openThread, threadsForFrame } from "./Agent";

/**
 * 공간 블록들(통화는 Voice.tsx). 데이터는 블록 id로 저장되고, 멤버 모두가 같이 본다.
 * 메모·체크리스트는 5초마다 새로 읽는다(고치는 중이면 안 덮음). 채팅은 3초마다 새 글.
 */

const time = (at: number) =>
  new Date(at).toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  });

type BlockProps = { cardId: string; blockId: string };

export function NotesBlock({ cardId, blockId, readOnly = false }: BlockProps & { readOnly?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const dirtyRef = useRef(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      spaceApi.data(cardId, blockId).then(
        (r) => alive && !dirtyRef.current && setText(r.data.notes ?? ""),
        () => {},
      );
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cardId, blockId]);

  async function save() {
    try {
      await spaceApi.notes(cardId, blockId, text ?? "");
      setDirty(false);
      dirtyRef.current = false;
      setError(null);
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <textarea
        aria-label="메모"
        className="min-h-0 w-full flex-1 resize-none rounded-xl border border-line bg-night p-3 text-[15px] leading-relaxed outline-none focus:border-marigold"
        value={text ?? ""}
        disabled={text === null}
        readOnly={readOnly}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
          dirtyRef.current = true;
        }}
        onBlur={() => dirty && save()}
      />
      {dirty && (
        <Button className="h-9 self-end px-4 text-[13px]" onClick={save}>
          저장
        </Button>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function ChecklistBlock({ cardId, blockId, readOnly = false }: BlockProps & { readOnly?: boolean }) {
  const [items, setItems] = useState<ChecklistItem[] | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<unknown>(null);
  const saving = useRef(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      spaceApi.data(cardId, blockId).then(
        (r) => alive && !saving.current && setItems(r.data.items ?? []),
        () => {},
      );
    load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cardId, blockId]);

  async function save(next: ChecklistItem[]) {
    setItems(next);
    saving.current = true;
    try {
      const r = await spaceApi.items(cardId, blockId, next);
      setItems(r.data.items ?? []);
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      saving.current = false;
    }
  }

  const add = () => {
    const t = draft.trim();
    if (!t || !items) return;
    setDraft("");
    save([...items, { id: "", text: t, done: false }]);
  };

  return (
    <div className="flex h-full flex-col gap-2">
      <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {items?.map((item) => (
          <li key={item.id || item.text} className="group flex items-center gap-2">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-[var(--marigold)]"
              disabled={readOnly}
              checked={item.done}
              onChange={() => save(items.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)))}
              aria-label={item.text}
            />
            <span className={`min-w-0 flex-1 text-[15px] ${item.done ? "text-muted line-through" : ""}`}>{item.text}</span>
            {!readOnly && (
              <button aria-label="빼기" className="shrink-0 px-1 text-[13px] text-muted" onClick={() => save(items.filter((x) => x.id !== item.id))}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="flex gap-2">
          <input
            className={`${inputClass} h-10 flex-1`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && add()}
            aria-label="더할 것"
          />
          <Button tone="quiet" className="h-10 px-4" disabled={!draft.trim()} onClick={add}>
            더하기
          </Button>
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function ChatBlock({ cardId, blockId }: BlockProps) {
  const [messages, setMessages] = useState<SpaceChatView[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState<unknown>(null);
  const list = useRef<HTMLUListElement>(null);
  const last = useRef(0);

  const pull = useMemo(
    () => async () => {
      const r = await spaceApi.chat(cardId, blockId, last.current);
      if (r.messages.length === 0) return;
      last.current = r.messages.at(-1)!.at;
      setMessages((old) => [...old, ...r.messages.filter((m) => !old.some((o) => o.id === m.id))].slice(-300));
    },
    [cardId, blockId],
  );

  useEffect(() => {
    pull().catch(() => {});
    const timer = setInterval(() => pull().catch(() => {}), 3000);
    return () => clearInterval(timer);
  }, [pull]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length]);

  async function send() {
    const body = text.trim();
    if (!body) return;
    try {
      await spaceApi.say(cardId, blockId, body);
      setText("");
      setError(null);
      await pull();
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <div className="flex h-full flex-col gap-2">
      <ul ref={list} className="min-h-0 flex-1 space-y-2 overflow-y-auto">
        {messages.map((m, i) => (
          <li key={m.id} className={`flex flex-col ${m.own ? "items-end" : "items-start"}`}>
            {!m.own && messages[i - 1]?.author !== m.author && <span className="mb-0.5 text-[12px] text-muted">{m.name}</span>}
            <span className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-1.5 text-[14px] ${m.own ? "bg-marigold text-night" : "bg-night"}`}>{m.text}</span>
            <span className="text-[11px] text-muted">{time(m.at)}</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          className={`${inputClass} h-10 flex-1`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && send()}
          aria-label="메시지"
        />
        <Button className="h-10 px-4" disabled={!text.trim()} onClick={send}>
          보내기
        </Button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

export function ShortcutBlock({ target, available, onOpen }: { target: ShortcutTarget; available: boolean; onOpen: () => void }) {
  return (
    <button
      className="flex h-full w-full items-center justify-between rounded-xl border border-line bg-night px-4 py-3 text-left text-[15px] disabled:opacity-40"
      disabled={!available}
      onClick={onOpen}
    >
      <span>{SHORTCUT_LABEL[target]}</span>
      <span className="text-muted">›</span>
    </button>
  );
}

/** 직접 코드 블록이 쓰는 다리(mole.get/set/all, mole.me) + 앱 색 변수. 프레임 안 첫 스크립트. */
function frameDoc(html: string, me: string): string {
  const css = typeof window === "undefined" ? "" : getComputedStyle(document.documentElement);
  const vars = ["night", "surface", "line", "ink", "muted", "marigold"].map((n) => `--${n}:${(css ? css.getPropertyValue(`--${n}`) : "").trim() || "#888"};`).join("");
  const meJson = JSON.stringify({ name: me }).replace(/</g, "\\u003c");
  const bridge = `(function(){var n=0,w={};window.addEventListener("message",function(e){var d=e.data;if(!d||d.mole!=="reply")return;var c=w[d.n];if(!c)return;delete w[d.n];d.error?c[1](new Error(d.error)):c[0](d.value)});function ask(op,key,value){return new Promise(function(ok,no){n++;w[n]=[ok,no];parent.postMessage({mole:op,n:n,key:key,value:value},"*")})}window.mole={me:${meJson},get:function(k){return ask("get",k)},set:function(k,v){return ask("set",k,v)},all:function(){return ask("all")},threads:function(){return ask("threads")},open:function(id){return ask("open",id)}}})();`;
  return [
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`,
    // 네트워크를 막는다 — 직접 코드는 다리(mole.*)로만 저장하고, 바깥으로 보낼 수 없다.
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:">`,
    `<style>:root{${vars}color-scheme:dark}html,body{margin:0;background:var(--surface);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif}</style>`,
    `<script>${bridge}</script></head><body>`,
    html,
    `</body></html>`,
  ].join("");
}

/**
 * 직접 코드 블록 — 격리된 프레임(sandbox="allow-scripts", 같은 출처 아님)에서 돈다.
 * 방 화면·로그인 정보·다른 블록에 손댈 수 없고, 바깥 네트워크도 막힘(CSP). 저장은 이 블록 칸에만(mole.set → /api/ideas/space kv).
 */
export function CustomBlock({ cardId, blockId, html, me }: BlockProps & { html: string; me: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const doc = useMemo(() => frameDoc(html, me), [html, me]);

  useEffect(() => {
    async function onMessage(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const d = e.data as {
        mole?: string;
        n?: number;
        key?: unknown;
        value?: unknown;
      };
      if (!d || typeof d.n !== "number" || !["get", "set", "all", "threads", "open"].includes(String(d.mole))) return;
      const reply = (value: unknown, error?: string) => frame.current?.contentWindow?.postMessage({ mole: "reply", n: d.n, value, error }, "*");
      try {
        // 에이전트 엔진 읽기(멤버만 — 아니면 엔진이 막아 빈 목록) · 스레드 블록에 열기.
        if (d.mole === "threads") return reply(await threadsForFrame(cardId).catch(() => []));
        if (d.mole === "open") return reply((openThread(cardId, String(d.key ?? "")), true));
        if (d.mole === "set") {
          const r = await spaceApi.kv(cardId, blockId, String(d.key ?? ""), d.value);
          reply(r.data.kv?.[String(d.key)] ?? null);
        } else {
          const r = await spaceApi.data(cardId, blockId);
          const kv = r.data.kv ?? {};
          reply(d.mole === "all" ? kv : (kv[String(d.key ?? "")] ?? null));
        }
      } catch (caught) {
        reply(null, caught instanceof Error ? caught.message : "FAILED");
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [cardId, blockId]);

  return <iframe ref={frame} title="직접 코드" sandbox="allow-scripts allow-forms allow-modals" srcDoc={doc} className="h-full w-full rounded-xl border border-line bg-surface" />;
}

const STATUS_LABEL = { forming: "모집 중", started: "진행 중", archived: "보관" } as const;

/** 참여 프로젝트(프로필만) — 그 사람이 만들었거나 들어간 카드, 저절로 채워짐. */
export function ProjectsBlock({ cardId, blockId }: BlockProps) {
  const [cards, setCards] = useState<ProjectCardView[] | null>(null);
  useEffect(() => {
    let alive = true;
    spaceApi.projects(cardId, blockId).then(
      (r) => alive && setCards(r.cards),
      () => alive && setCards([]),
    );
    return () => {
      alive = false;
    };
  }, [cardId, blockId]);
  if (cards && cards.length === 0) return <p className="text-[14px] text-muted">없음</p>;
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {cards?.map((c) => (
        <li key={c.id} className="space-y-1.5">
          <ProjectTile kind={c.look?.kind ?? "icon"} src={lookSrc(c.id, c.look ?? undefined)} title={c.title} className="w-full rounded-2xl" />
          <p className="truncate text-[14px]">{c.title}</p>
          <p className="text-[12px] text-muted">{STATUS_LABEL[c.status]}</p>
        </li>
      ))}
    </ul>
  );
}
