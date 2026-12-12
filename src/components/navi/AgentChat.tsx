"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, authHeaders } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { parseHelp, helpPath } from "@/lib/help/markdown";
import { buildPlaces, openHref, withHelpWords, type Access, type Place, type StructureLike } from "@/lib/navi/places";
import { matchPlaces, SURE_SCORE } from "@/lib/navi/match";
import { naviOpen, takeFocus } from "@/lib/navi/client";
import type { NaviAi } from "@/lib/navi/credits";
import { actionInfo, matchActions, soundsLikeDo, SURE_ACTION, type NaviAction, type NaviArgs, type NaviButton, type NaviReply } from "@/lib/navi/actions";
import { currentSubject, onSubjectChange, type NaviSubject } from "@/lib/navi/context";
import { listen, speak, voiceSupported, VOICE_ERROR, type Listening } from "@/lib/navi/voice";
import { ErrorLine, Icon } from "../ui";
import { keyStore } from "../manage/opsClient";

/**
 * 이동식 에이전트 채팅(모듈 navi) — 화면 어디서나 떠 있는 말풍선. 끌어서 옮기고(자리는 이 기기에 기억), 누르면 작은 채팅 창.
 * 찾는 곳을 물으면 지도(lib/navi/places.ts — 구조도·도움말·관리자/운영자 화면, 서버가 정한 권한 안)에서 먼저 낱말로 찾고(무료),
 * 못 찾으면 "AI에게 묻기 · n 크레딧"(누르기 전에 값과 남은 크레딧) → /api/navi ask. 답의 [열기]는 그 화면으로 가서 칸을 강조한다.
 *
 * 비서(시리처럼): 시키는 말이면 동작(lib/navi/actions.ts — 모듈이 내놓은 도구, actions)을 낱말로 고르거나 AI가 { id, args }로 고르고 이 화면에서 실행한다.
 *   - 어디서든 부르기: ⌘K·Ctrl+K(열고 닫기), Alt+Space를 누르고 있는 동안 듣기, 말풍선을 길게 누르면 듣기(떼면 보냄), 창의 🎤를 누르고 있는 동안 듣기.
 *   - 지금 화면: 화면이 useNaviSubject로 알린 "여기"(lib/navi/context.ts)를 대상으로 — 창 위에 대상 이름.
 *   - 되돌리기 어려운 동작은 확인 글 + [실행 · 취소]. 말로 시켰으면 답을 읽어 준다.
 *
 * where = 지금 페이지(앱 / 가게 관리자 / 운영자), here = 지금 보는 탭 id(AI에게 문맥으로).
 * opsKey = 운영자 화면에서 넣은 키(운영자 칸을 지도에 넣고, 계정 없이도 쓰게). 안 주면 이 탭에 기억된 운영자 키(/ops에서 넣은 것)를 쓴다.
 */

type Line =
  | { who: "me"; text: string }
  | { who: "bot"; text: string; places: Place[]; ask?: string }
  | { who: "reply"; reply: NaviReply; used?: boolean }
  | { who: "confirm"; text: string; run: () => Promise<void>; used?: boolean };

const LONG_PRESS = 450;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} (${"일월화수목금토"[d.getDay()]}) ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const POS_KEY = "navi.pos.v1";
const SIZE = 52;
const MARGIN = 12;

type Pos = { x: number; y: number };

function clamp(pos: Pos): Pos {
  const w = window.innerWidth;
  const h = window.innerHeight;
  return { x: Math.min(Math.max(MARGIN, pos.x), w - SIZE - MARGIN), y: Math.min(Math.max(MARGIN, pos.y), h - SIZE - MARGIN) };
}

function readPos(): Pos {
  try {
    const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? "null") as Pos | null;
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) return clamp(saved);
  } catch {}
  // 처음: 왼쪽 가장자리 아래쪽 — 오른쪽 아래는 화면마다 쓰는 글쓰기(+) 버튼 자리라 비켜 둔다.
  return clamp({ x: MARGIN, y: Math.round(window.innerHeight * 0.62) });
}

async function naviApi<T>(body: Record<string, unknown>, opsKey?: string | null): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl("/api/navi"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(), ...(opsKey ? { "x-ops-key": opsKey } : {}) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK", 0);
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "UNKNOWN", response.status, data as Record<string, unknown>);
  return data;
}

/** 지도 재료(구조도·도움말 소제목). 한 번 읽으면 페이지를 쓰는 동안 그대로. */
let structureOnce: Promise<StructureLike> | null = null;
const loadStructure = () =>
  (structureOnce ??= fetch("/structure.json")
    .then((r) => (r.ok ? (r.json() as Promise<StructureLike>) : {}))
    .catch(() => ({})));

const helpOnce = new Map<string, Promise<string[]>>();
function loadHelpWords(id: string): Promise<string[]> {
  let hit = helpOnce.get(id);
  if (!hit) {
    hit = fetch(helpPath(id))
      .then((r) => (r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? r.text() : ""))
      .then((text) => (text ? parseHelp(text).flatMap((b) => (b.kind === "heading" ? [b.text] : [])) : []))
      .catch(() => []);
    helpOnce.set(id, hit);
  }
  return hit;
}

/** 연 뒤 강조: data-navi 칸이 그려질 때까지(최대 8초) 기다렸다가 스크롤하고 잠깐 테두리. */
function flashFocus(name: string) {
  const started = Date.now();
  const tick = () => {
    const el = document.querySelector<HTMLElement>(`[data-navi="${CSS.escape(name)}"]`);
    if (!el) {
      if (Date.now() - started < 8000) window.setTimeout(tick, 200);
      return;
    }
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("navi-flash");
    window.setTimeout(() => el.classList.remove("navi-flash"), 2400);
  };
  tick();
}

export function AgentChat({ where, here, opsKey: givenKey, actions = [] }: { where: "app" | "admin" | "ops"; here?: string | null; opsKey?: string | null; actions?: NaviAction[] }) {
  const [storedKey] = useState(() => (typeof window === "undefined" ? null : keyStore.read()));
  const opsKey = givenKey ?? storedKey;
  const [pos, setPos] = useState<Pos | null>(null);
  const [open, setOpen] = useState(false);
  const [map, setMap] = useState<{ places: Place[]; help: Record<string, string[]>; ai: NaviAi } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drag = useRef<{ dx: number; dy: number; moved: boolean; id: number; timer: number | null; held: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const subject: NaviSubject | null = useSyncExternalStore(onSubjectChange, currentSubject, () => null);
  const [hearing, setHearing] = useState(false);
  const listening = useRef<Listening | null>(null);
  const byVoice = useRef(false);
  // 그리기는 자리(pos)를 안 뒤에만 하니 브라우저 값으로 바로.
  const [canHear] = useState(() => typeof window !== "undefined" && voiceSupported());
  const pendingVoice = useRef<string | null>(null);

  useEffect(() => {
    // 자리는 브라우저에서만 안다(서버 그리기와 어긋나지 않게 처음엔 안 그림).
    const place = () => setPos((p) => (p ? clamp(p) : readPos()));
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, []);

  useEffect(() => {
    // 다른 페이지에서 [열기]로 왔으면 그 칸을 강조.
    const focus = takeFocus();
    if (focus) flashFocus(focus);
  }, []);

  useEffect(() => {
    if (!open || map) return;
    let alive = true;
    void (async () => {
      try {
        const [{ access, ai }, structure] = await Promise.all([naviApi<{ access: Access; ai: NaviAi }>({ action: "map" }, opsKey), loadStructure()]);
        const places = buildPlaces(structure, access);
        const help: Record<string, string[]> = {};
        const appPlaces = places.filter((p) => p.where === "app");
        const words = await Promise.all(appPlaces.map((p) => loadHelpWords(p.id)));
        appPlaces.forEach((p, i) => {
          if (words[i].length) help[p.id] = words[i];
        });
        if (alive) setMap({ places: withHelpWords(places, help), help, ai });
      } catch (caught) {
        if (alive) setError(caught);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, map, opsKey]);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lines, open]);

  const lang = typeof navigator === "undefined" ? "ko-KR" : document.documentElement.lang || navigator.language || "ko-KR";

  function say(reply: NaviReply) {
    if (reply.close) setOpen(false);
    if (!reply.text && !reply.lines?.length && !reply.buttons?.length) return;
    setLines((l) => [...l, { who: "reply", reply }]);
    if (byVoice.current) speak([reply.text, ...(reply.lines ?? []).slice(0, 3)].filter(Boolean).join(". "), lang);
  }

  async function settle(work: () => Promise<NaviReply> | NaviReply) {
    setBusy(true);
    setError(null);
    try {
      say(await work());
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  /** 동작 실행 — 말에서 읽은 값이 AI 값보다 먼저. 되돌리기 어려운 것은 확인 줄부터. */
  function runAction(action: NaviAction, text: string, args: NaviArgs = {}) {
    const now = currentSubject();
    const merged = { ...args, ...(action.parse?.(text, now) ?? {}) };
    const sure = action.confirm?.(merged, now) ?? null;
    const go = () => settle(() => action.run({ text, args: merged, subject: now }));
    if (sure) setLines((l) => [...l, { who: "confirm", text: sure, run: go }]);
    else void go();
  }

  function ask(question: string, voice = false) {
    if (!map || !question.trim()) return;
    byVoice.current = voice;
    const hits = matchPlaces(question, map.places);
    const sure = hits.length > 0 && hits[0].score >= SURE_SCORE;
    const acts = matchActions(question, actions, currentSubject());
    const top = acts[0];
    setDraft("");
    // 시키는 말이고 동작이 맞으면 동작, 아니면 자리 찾기(낱말 점수가 더 높은 쪽).
    if (top && top.score >= SURE_ACTION && (soundsLikeDo(question) || !sure || top.score > hits[0].score)) {
      setLines((l) => [...l, { who: "me", text: question }]);
      runAction(top.action, question);
      return;
    }
    setLines((l) => [
      ...l,
      { who: "me", text: question },
      sure ? { who: "bot", text: "", places: hits.map((h) => h.place), ask: question } : { who: "bot", text: "못 찾았어요", places: [], ask: question },
    ]);
    if (voice) speak(sure ? hits[0].place.label : "못 찾았어요", lang);
  }

  function press(lineIndex: number, button: NaviButton) {
    setLines((l) => l.map((line, i) => (i === lineIndex && line.who === "reply" ? { ...line, used: true } : line)));
    void settle(button.run);
  }

  // ── 말로 시키기 ──
  function startHearing() {
    if (listening.current || !canHear) return;
    setError(null);
    setDraft("");
    const handle = listen(
      lang,
      (text) => setDraft(text),
      (text, failure) => {
        listening.current = null;
        setHearing(false);
        if (failure && failure !== "aborted") setLines((l) => [...l, { who: "reply", reply: { text: VOICE_ERROR[failure] ?? "듣지 못했어요" } }]);
        if (text) {
          // 지도가 아직이면 받은 뒤에 보낸다.
          pendingVoice.current = text;
          setVoiceTick((t) => t + 1);
        }
      },
    );
    if (!handle) return;
    listening.current = handle;
    setHearing(true);
  }
  const stopHearing = () => listening.current?.stop();
  const [voiceTick, setVoiceTick] = useState(0);
  useEffect(() => {
    if (!map || !pendingVoice.current) return;
    const text = pendingVoice.current;
    pendingVoice.current = null;
    ask(text, true);
    // ask는 map·actions에 기대지만 들은 글이 올 때만 돈다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceTick, map]);

  // ── 어디서든 부르기: ⌘K·Ctrl+K 열고 닫기, Alt+Space 누르고 있는 동안 듣기 ──
  const hearRef = useRef({ start: startHearing, stop: stopHearing });
  useEffect(() => {
    hearRef.current = { start: startHearing, stop: stopHearing };
  });
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (event.altKey && event.code === "Space" && !event.repeat) {
        event.preventDefault();
        setOpen(true);
        hearRef.current.start();
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.key === "Alt") hearRef.current.stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  async function askAi(question: string) {
    if (!map) return;
    setBusy(true);
    setError(null);
    try {
      const now = currentSubject();
      const result = await naviApi<{ answer: string; places: string[]; action: { id: string; args: NaviArgs } | null; left: number }>(
        {
          action: "ask",
          question,
          here: here ?? null,
          hints: map.help,
          actions: actionInfo(actions),
          subject: now ? { kind: now.kind, label: now.label, section: now.section ?? null, targets: (now.targets ?? []).map((t) => t.id) } : null,
          today: today(),
        },
        opsKey,
      );
      const found = result.places.map((id) => map.places.find((p) => p.id === id)).filter((p): p is Place => Boolean(p));
      setMap({ ...map, ai: { ...map.ai, left: result.left } });
      const picked = result.action ? actions.find((a) => a.id === result.action!.id) : undefined;
      if (picked) {
        if (result.answer) setLines((l) => [...l, { who: "bot", text: result.answer, places: found }]);
        runAction(picked, question, result.action!.args);
      } else setLines((l) => [...l, { who: "bot", text: result.answer || (found.length ? "" : "못 찾았어요"), places: found }]);
    } catch (caught) {
      if (caught instanceof ApiError && typeof caught.data.left === "number") setMap({ ...map, ai: { ...map.ai, left: caught.data.left } });
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  function go(place: Place) {
    const tenant = new URLSearchParams(window.location.search).get("t");
    naviOpen(openHref(place, tenant), place.focus);
    if (place.focus && new URL(openHref(place, tenant), window.location.href).pathname === window.location.pathname) flashFocus(place.focus);
    setOpen(false);
  }

  if (!pos) return null;

  const onDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    const d = { dx: event.clientX - pos.x, dy: event.clientY - pos.y, moved: false, id: event.pointerId, timer: null as number | null, held: false };
    // 길게 누르면 듣기(떼면 보냄) — 시리처럼.
    if (canHear)
      d.timer = window.setTimeout(() => {
        if (drag.current !== d || d.moved) return;
        d.held = true;
        setOpen(true);
        startHearing();
      }, LONG_PRESS);
    drag.current = d;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const next = clamp({ x: event.clientX - d.dx, y: event.clientY - d.dy });
    if (d.held || (!d.moved && Math.abs(next.x - pos.x) + Math.abs(next.y - pos.y) < 6)) return;
    d.moved = true;
    if (d.timer) window.clearTimeout(d.timer);
    setPos(next);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.timer) window.clearTimeout(d.timer);
    if (d.held) stopHearing();
    else if (d.moved) {
      // 가까운 옆 가장자리로 붙인다.
      const snapped = clamp({ x: pos.x + SIZE / 2 < window.innerWidth / 2 ? MARGIN : window.innerWidth, y: pos.y });
      setPos(snapped);
      localStorage.setItem(POS_KEY, JSON.stringify(snapped));
    } else setOpen((o) => !o);
  };

  // 창은 말풍선이 있는 쪽(위·아래, 왼·오)으로 연다.
  const panelW = Math.min(360, window.innerWidth - MARGIN * 2);
  const panelH = Math.min(440, window.innerHeight - SIZE - MARGIN * 4);
  const below = pos.y < window.innerHeight / 2;
  const left = Math.min(Math.max(MARGIN, pos.x + SIZE - panelW), window.innerWidth - panelW - MARGIN);
  const panelStyle: React.CSSProperties = { left, width: panelW, height: panelH, ...(below ? { top: pos.y + SIZE + 8 } : { bottom: window.innerHeight - pos.y + 8 }) };
  const ai = map?.ai;

  return (
    <>
      <button
        aria-label="에이전트 채팅"
        aria-keyshortcuts="Control+K Meta+K"
        aria-expanded={open}
        data-navi-where={where}
        style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE, touchAction: "none" }}
        className={`fixed z-[60] flex select-none items-center justify-center rounded-full border border-line shadow-lg ${open || hearing ? "bg-marigold text-night" : "bg-surface text-marigold"}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          if (drag.current?.timer) window.clearTimeout(drag.current.timer);
          drag.current = null;
          stopHearing();
        }}
        onContextMenu={(event) => event.preventDefault()}
      >
        {hearing ? <Icon.mic className="h-6 w-6 animate-pulse" /> : open ? <Icon.close className="h-6 w-6" /> : <Icon.chat className="h-6 w-6" />}
      </button>

      {open && (
        <div role="dialog" aria-label="에이전트 채팅" style={panelStyle} className="fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
          {subject && (
            <p className="truncate border-b border-line px-4 py-2 text-[13px] text-muted" aria-label="지금 대상">
              {subject.label}
            </p>
          )}
          <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-[15px]">
            {lines.map((line, i) =>
              line.who === "reply" ? (
                <div key={i} className="space-y-2">
                  {line.reply.text && <p className="text-ink">{line.reply.text}</p>}
                  {line.reply.lines && line.reply.lines.length > 0 && (
                    <ul className="space-y-1 rounded-xl border border-line px-3 py-2 text-[14px]">
                      {line.reply.lines.map((text, j) => (
                        <li key={j} className="text-ink">
                          · {text}
                        </li>
                      ))}
                    </ul>
                  )}
                  {line.reply.buttons && line.reply.buttons.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {line.reply.buttons.map((button, j) => (
                        <button key={j} disabled={busy || line.used} className="rounded-full border border-line px-3 py-1 text-[13px] text-ink disabled:opacity-40" onClick={() => press(i, button)}>
                          {button.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : line.who === "confirm" ? (
                <div key={i} className="space-y-2 rounded-xl border border-marigold/60 px-3 py-2">
                  <p className="text-ink">{line.text}</p>
                  {!line.used && (
                    <div className="flex gap-2">
                      <button
                        disabled={busy}
                        className="rounded-full bg-marigold px-3 py-1 text-[13px] font-semibold text-night disabled:opacity-50"
                        onClick={() => {
                          setLines((l) => l.map((x, j) => (j === i && x.who === "confirm" ? { ...x, used: true } : x)));
                          void line.run();
                        }}
                      >
                        실행
                      </button>
                      <button
                        className="rounded-full border border-line px-3 py-1 text-[13px] text-muted"
                        onClick={() => setLines((l) => [...l.map((x, j) => (j === i && x.who === "confirm" ? { ...x, used: true } : x)), { who: "reply", reply: { text: "취소했어요" } }])}
                      >
                        취소
                      </button>
                    </div>
                  )}
                </div>
              ) : line.who === "me" ? (
                <p key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl bg-night px-3 py-2">
                  {line.text}
                </p>
              ) : (
                <div key={i} className="space-y-2">
                  {line.text && <p className="text-ink">{line.text}</p>}
                  {line.places.map((place) => (
                    <div key={place.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
                      <span className="min-w-0 text-[14px]">
                        <span className="block truncate text-ink">{place.label}</span>
                        {place.path.length > 1 && <span className="block truncate text-[12px] text-muted">{place.path.slice(0, -1).join(" › ")}</span>}
                      </span>
                      <button className="shrink-0 rounded-full bg-marigold px-3 py-1 text-[13px] font-semibold text-night" onClick={() => go(place)}>
                        열기
                      </button>
                    </div>
                  ))}
                  {line.ask && ai?.ready && (
                    <button
                      disabled={busy || ai.left < ai.cost}
                      className="rounded-full border border-line px-3 py-1 text-[13px] text-muted disabled:opacity-50"
                      onClick={() => void askAi(line.ask!)}
                    >
                      AI에게 묻기 · {ai.cost} 크레딧 (남은 {ai.left})
                    </button>
                  )}
                </div>
              ),
            )}
            {busy && <p className="text-muted">…</p>}
            <ErrorLine error={error} />
          </div>
          <form
            className="flex items-center gap-2 border-t border-line px-3 py-2"
            onSubmit={(event) => {
              event.preventDefault();
              ask(draft);
            }}
          >
            <input
              ref={input}
              aria-label="찾거나 시키기"
              placeholder={hearing ? "듣는 중…" : "찾거나 시키기"}
              className="h-10 min-w-0 flex-1 rounded-xl bg-night px-3 text-[15px] outline-none placeholder:text-muted"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!map}
              autoFocus
            />
            {canHear && (
              <button
                type="button"
                aria-label="누르고 있는 동안 말하기"
                aria-pressed={hearing}
                style={{ touchAction: "none" }}
                className={`select-none ${hearing ? "text-marigold" : "text-muted"}`}
                onPointerDown={(event) => {
                  event.preventDefault();
                  startHearing();
                }}
                onPointerUp={stopHearing}
                onPointerLeave={() => hearing && stopHearing()}
                onContextMenu={(event) => event.preventDefault()}
              >
                <Icon.mic className={`h-6 w-6 ${hearing ? "animate-pulse" : ""}`} />
              </button>
            )}
            <button aria-label="보내기" className="text-marigold disabled:opacity-40" disabled={!map || !draft.trim() || hearing}>
              <Icon.send className="h-6 w-6" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
