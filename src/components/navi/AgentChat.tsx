"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, authHeaders } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { parseHelp, helpPath } from "@/lib/help/markdown";
import { buildPlaces, openHref, withHelpWords, type Access, type Place, type StructureLike } from "@/lib/navi/places";
import { matchPlaces, SURE_SCORE } from "@/lib/navi/match";
import { naviOpen, takeFocus } from "@/lib/navi/client";
import type { NaviAi } from "@/lib/navi/credits";
import { ErrorLine, Icon } from "../ui";
import { keyStore } from "../manage/opsClient";

/**
 * 이동식 에이전트 채팅(모듈 navi) — 화면 어디서나 떠 있는 말풍선. 끌어서 옮기고(자리는 이 기기에 기억), 누르면 작은 채팅 창.
 * 찾는 곳을 물으면 지도(lib/navi/places.ts — 구조도·도움말·관리자/운영자 화면, 서버가 정한 권한 안)에서 먼저 낱말로 찾고(무료),
 * 못 찾으면 "AI에게 묻기 · n 크레딧"(누르기 전에 값과 남은 크레딧) → /api/navi ask. 답의 [열기]는 그 화면으로 가서 칸을 강조한다.
 *
 * where = 지금 페이지(앱 / 가게 관리자 / 운영자), here = 지금 보는 탭 id(AI에게 문맥으로).
 * opsKey = 운영자 화면에서 넣은 키(운영자 칸을 지도에 넣고, 계정 없이도 쓰게). 안 주면 이 탭에 기억된 운영자 키(/ops에서 넣은 것)를 쓴다.
 */

type Line = { who: "me"; text: string } | { who: "bot"; text: string; places: Place[]; ask?: string };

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

export function AgentChat({ where, here, opsKey: givenKey }: { where: "app" | "admin" | "ops"; here?: string | null; opsKey?: string | null }) {
  const [storedKey] = useState(() => (typeof window === "undefined" ? null : keyStore.read()));
  const opsKey = givenKey ?? storedKey;
  const [pos, setPos] = useState<Pos | null>(null);
  const [open, setOpen] = useState(false);
  const [map, setMap] = useState<{ places: Place[]; help: Record<string, string[]>; ai: NaviAi } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drag = useRef<{ dx: number; dy: number; moved: boolean; id: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);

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

  function ask(question: string) {
    if (!map || !question.trim()) return;
    const hits = matchPlaces(question, map.places);
    const sure = hits.length > 0 && hits[0].score >= SURE_SCORE;
    setLines((l) => [
      ...l,
      { who: "me", text: question },
      sure ? { who: "bot", text: "", places: hits.map((h) => h.place), ask: question } : { who: "bot", text: "못 찾았어요", places: [], ask: question },
    ]);
    setDraft("");
  }

  async function askAi(question: string) {
    if (!map) return;
    setBusy(true);
    setError(null);
    try {
      const result = await naviApi<{ answer: string; places: string[]; left: number }>({ action: "ask", question, here: here ?? null, hints: map.help }, opsKey);
      const found = result.places.map((id) => map.places.find((p) => p.id === id)).filter((p): p is Place => Boolean(p));
      setMap({ ...map, ai: { ...map.ai, left: result.left } });
      setLines((l) => [...l, { who: "bot", text: result.answer || (found.length ? "" : "못 찾았어요"), places: found }]);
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
    drag.current = { dx: event.clientX - pos.x, dy: event.clientY - pos.y, moved: false, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const next = clamp({ x: event.clientX - d.dx, y: event.clientY - d.dy });
    if (!d.moved && Math.abs(next.x - pos.x) + Math.abs(next.y - pos.y) < 6) return;
    d.moved = true;
    setPos(next);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) {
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
        aria-expanded={open}
        data-navi-where={where}
        style={{ left: pos.x, top: pos.y, width: SIZE, height: SIZE, touchAction: "none" }}
        className={`fixed z-[60] flex items-center justify-center rounded-full border border-line shadow-lg ${open ? "bg-marigold text-night" : "bg-surface text-marigold"}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
      >
        {open ? <Icon.close className="h-6 w-6" /> : <Icon.chat className="h-6 w-6" />}
      </button>

      {open && (
        <div role="dialog" aria-label="에이전트 채팅" style={panelStyle} className="fixed z-[60] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
          <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-[15px]">
            {lines.map((line, i) =>
              line.who === "me" ? (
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
              aria-label="찾을 곳"
              placeholder="찾을 곳"
              className="h-10 min-w-0 flex-1 rounded-xl bg-night px-3 text-[15px] outline-none placeholder:text-muted"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!map}
              autoFocus
            />
            <button aria-label="보내기" className="text-marigold disabled:opacity-40" disabled={!map || !draft.trim()}>
              <Icon.send className="h-6 w-6" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
