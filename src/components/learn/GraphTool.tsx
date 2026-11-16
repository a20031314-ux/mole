"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { drawGraph, GRAPH_PAD, parseExpr, parseGraph, type GraphItem, type GraphSpec } from "@/lib/learn/graph";
import { features, fitSketch, gridStep, lineThrough, pan, rangeOf, showPoint, snap, viewOf, zoom, type Fit, type Pt, type View } from "@/lib/learn/graphTool";
import { inputClass } from "../ui";
import { GraphPicture } from "./GraphView";

type Mode = "view" | "point" | "link" | "draw";
const FIT_NAME: Record<Fit["kind"], string> = { point: "점", line: "직선", vline: "직선", parabola: "포물선", circle: "원" };
type UserFn = { text: string; fn: (x: number) => number };

/**
 * 그래프 도구 — 확대·축소·이동, 점 찍기, 두 점 잇기(기울기·식), 식 그리기, 교점·꼭짓점·x절편 찾기.
 * source: 문제 그래프 설명(시작 그림, 없으면 빈 좌표평면).
 * locked: 문제를 풀기 전이고 강사가 눈금을 숨긴 그래프면 좌표·기울기·찾기를 감춘다(답이 먼저 보이지 않게).
 * ✏️ 그리기: 손으로 그은 한 획을 직선·포물선·원·점으로 맞춰(graphTool.ts fitSketch, AI 없음) 식과 함께 그린다.
 * onUse가 있으면 맞춘 식 옆에 "답으로"(문제 답 칸에 그 식을 넣음 — 같은 함수면 정답, rules.ts sameAnswer).
 */
export function GraphTool({
  source,
  locked = false,
  width = 340,
  className = "",
  onUse,
}: {
  source?: string;
  locked?: boolean;
  width?: number;
  className?: string;
  onUse?: (equation: string) => void;
}) {
  const base: GraphSpec = useMemo(() => parseGraph(source ?? "").spec ?? { x: [-5, 5], y: [-5, 5], ticks: true, items: [] }, [source]);
  const start = useMemo(() => viewOf(base.x, base.y), [base]);
  const [view, setView] = useState<View>(start);
  const [mode, setMode] = useState<Mode>("view");
  const [points, setPoints] = useState<Pt[]>([]);
  const [links, setLinks] = useState<[Pt, Pt][]>([]);
  const [fns, setFns] = useState<UserFn[]>([]);
  const [pending, setPending] = useState<Pt | null>(null);
  const [find, setFind] = useState(false);
  const [typed, setTyped] = useState("");
  const [bad, setBad] = useState(false);
  const [fits, setFits] = useState<Fit[]>([]);
  const [stroke, setStroke] = useState<Pt[] | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const hidden = locked && !base.ticks;

  const range = rangeOf(view);
  const scale = (width - GRAPH_PAD * 2) / view.span;
  const toPt = (clientX: number, clientY: number): Pt => {
    const box = svgRef.current!.getBoundingClientRect();
    const k = width / box.width;
    const sx = (clientX - box.left) * k;
    const sy = (clientY - box.top) * k;
    return [range.x[0] + (sx - GRAPH_PAD) / scale, range.y[1] - (sy - GRAPH_PAD) / scale];
  };

  // 시작 그림의 이름 있는 점 + 내가 찍은 점 — 잇기에서 가까우면 그 점에 붙는다.
  const fitPts = fits.flatMap((f) => (f.kind === "point" ? [f.at] : []));
  const known: Pt[] = [...base.items.flatMap((i) => (i.kind === "point" ? [i.at] : [])), ...points, ...fitPts];
  const lineItems = links.map(([a, b]) => ({ pair: [a, b] as [Pt, Pt], line: lineThrough(a, b)! }));
  const allFns = [
    ...base.items.flatMap((i) => (i.kind === "fn" ? [i.fn] : [])),
    ...fns.map((f) => f.fn),
    ...lineItems.flatMap((l) => (l.line.kind === "slope" ? [l.line.fn] : [])),
    ...fits.flatMap((f) => (f.kind === "line" || f.kind === "parabola" ? [f.fn] : [])),
  ];
  const ORDER = { 꼭짓점: 0, 교점: 1, x절편: 2 };
  const found = find && !hidden
    ? features(allFns, range.x)
        .filter(({ at: [, y] }) => y >= range.y[0] && y <= range.y[1])
        .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.at[0] - b.at[0])
    : [];

  const items: GraphItem[] = [
    ...base.items,
    ...fns.map<GraphItem>((f) => ({ kind: "fn", fn: f.fn, label: f.text, dashed: false, from: null, to: null, accent: true })),
    ...lineItems.map<GraphItem>(({ line }) =>
      line.kind === "slope"
        ? { kind: "fn", fn: line.fn, label: hidden ? "" : line.equation, dashed: false, from: null, to: null, accent: true }
        : { kind: "vline", x: line.x, label: hidden ? "" : line.equation, dashed: false, accent: true },
    ),
    ...fits.flatMap<GraphItem>((f) =>
      f.kind === "line" || f.kind === "parabola"
        ? [{ kind: "fn", fn: f.fn, label: hidden ? "" : f.equation, dashed: false, from: null, to: null, accent: true }]
        : f.kind === "vline"
          ? [{ kind: "vline", x: f.x, label: hidden ? "" : f.equation, dashed: false, accent: true }]
          : f.kind === "circle"
            ? [{ kind: "circle", c: f.c, r: f.r }]
            : [],
    ),
    // 내가 찍은 점·잇기 끝점(좌표 이름), 찾은 점(이름 없이 — 좌표는 아래 칩)
    ...uniquePts([...points, ...fitPts, ...links.flat()]).map<GraphItem>((at) => ({ kind: "point", name: hidden ? "" : showPoint(at), at, accent: true })),
    ...found.map<GraphItem>((f) => ({ kind: "point", name: "", at: f.at })),
    ...(pending ? [{ kind: "point", name: "", at: pending, accent: true } as GraphItem] : []),
  ];
  const draw = drawGraph({ x: range.x, y: range.y, ticks: base.ticks || !locked, items }, width);

  // 손가락·마우스: 끌면 이동, 두 손가락이면 확대, 살짝 누르면 지금 방식(점·잇기)
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; pinch: number | null; view: View; start: Pt } | null>(null);

  const tap = (at: Pt) => {
    const step = gridStep(view.span);
    const snapped: Pt = [snap(at[0], step), snap(at[1], step)];
    const near = known.find(([x, y]) => Math.hypot((x - at[0]) * scale, (y - at[1]) * scale) < 16);
    const p = near ?? snapped;
    if (mode === "point") setPoints((list) => (list.length >= 20 ? list : [...list, p]));
    if (mode === "link") {
      if (!pending) setPending(p);
      else {
        if (lineThrough(pending, p)) setLinks((list) => (list.length >= 10 ? list : [...list, [pending, p]]));
        setPending(null);
      }
    }
  };

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const k = width / box.width;
      const at: Pt = [range.x[0] + ((e.clientX - box.left) * k - GRAPH_PAD) / scale, range.y[1] - ((e.clientY - box.top) * k - GRAPH_PAD) / scale];
      setView((v) => zoom(v, e.deltaY > 0 ? 1.15 : 1 / 1.15, at));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const reset = () => {
    setView(start);
    setPoints([]);
    setLinks([]);
    setFns([]);
    setPending(null);
    setFind(false);
    setFits([]);
    setStroke(null);
  };
  const addFn = () => {
    const text = typed.trim().replace(/^y\s*=\s*/, "");
    const fn = text ? parseExpr(text) : null;
    if (!fn || fns.length >= 6) return setBad(true);
    setFns((list) => [...list, { text: `y = ${text}`, fn }]);
    setTyped("");
    setBad(false);
  };

  const chip = (on: boolean) => `h-9 rounded-full border px-3.5 text-[14px] ${on ? "border-marigold bg-marigold/15 text-ink" : "border-line text-muted"}`;
  const round = "h-9 w-9 rounded-full border border-line text-[15px] text-muted";

  return (
    <div className={`space-y-2 ${className}`} style={{ maxWidth: width }}>
      <GraphPicture
        ref={svgRef}
        draw={draw}
        className="touch-none select-none rounded-xl border border-line"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const list = [...touches.current.values()];
          if (mode === "draw") {
            setStroke(list.length === 1 ? [toPt(e.clientX, e.clientY)] : null);
          }
          gesture.current = {
            moved: list.length > 1,
            pinch: list.length > 1 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) : null,
            view,
            start: toPt(e.clientX, e.clientY),
          };
        }}
        onPointerMove={(e) => {
          if (!touches.current.has(e.pointerId) || !gesture.current) return;
          touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          const g = gesture.current;
          const list = [...touches.current.values()];
          if (list.length > 1 && g.pinch) {
            const d = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
            setView(zoom(g.view, g.pinch / Math.max(d, 1)));
            g.moved = true;
            return;
          }
          const now = toPt(e.clientX, e.clientY);
          if (mode === "draw" && list.length === 1) {
            setStroke((st) => (st ? [...st, now] : st));
            g.moved = true;
            return;
          }
          const dx = now[0] - g.start[0];
          const dy = now[1] - g.start[1];
          if (!g.moved && Math.hypot(dx * scale, dy * scale) < 6) return;
          g.moved = true;
          setView((v) => pan(v, -dx, -dy));
        }}
        onPointerUp={(e) => {
          const g = gesture.current;
          touches.current.delete(e.pointerId);
          if (mode === "draw" && stroke && touches.current.size === 0) {
            const fit = fitSketch(stroke, gridStep(view.span));
            if (fit) setFits((list) => (list.length >= 8 ? list : [...list, fit]));
            setStroke(null);
          } else if (g && !g.moved && touches.current.size === 0) tap(toPt(e.clientX, e.clientY));
          if (touches.current.size === 0) gesture.current = null;
        }}
        onPointerCancel={(e) => {
          touches.current.delete(e.pointerId);
          gesture.current = null;
          setStroke(null);
        }}
      >
        {stroke && stroke.length > 1 && (
          <polyline
            points={stroke.map(([x, y]) => `${GRAPH_PAD + (x - range.x[0]) * scale},${GRAPH_PAD + (range.y[1] - y) * scale}`).join(" ")}
            fill="none"
            stroke="var(--marigold)"
            strokeOpacity={0.6}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </GraphPicture>

      <div className="flex items-center gap-1.5">
        <button type="button" className={chip(mode === "point")} aria-pressed={mode === "point"} onClick={() => (setMode(mode === "point" ? "view" : "point"), setPending(null))}>
          점
        </button>
        <button type="button" className={chip(mode === "link")} aria-pressed={mode === "link"} onClick={() => (setMode(mode === "link" ? "view" : "link"), setPending(null))}>
          잇기
        </button>
        <button type="button" className={chip(mode === "draw")} aria-pressed={mode === "draw"} aria-label="그리기" onClick={() => (setMode(mode === "draw" ? "view" : "draw"), setPending(null))}>
          ✏️
        </button>
        {!hidden && (
          <button type="button" className={chip(find)} aria-pressed={find} onClick={() => setFind(!find)}>
            찾기
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className={round} aria-label="확대" onClick={() => setView((v) => zoom(v, 1 / 1.5))}>
          ＋
        </button>
        <button type="button" className={round} aria-label="축소" onClick={() => setView((v) => zoom(v, 1.5))}>
          －
        </button>
        <button type="button" className={round} aria-label="처음으로" onClick={reset}>
          ↺
        </button>
      </div>

      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          addFn();
        }}
      >
        <input
          className={`${inputClass} h-10 flex-1 font-mono text-[14px]`}
          value={typed}
          onChange={(e) => (setTyped(e.target.value), setBad(false))}
          placeholder="y ="
          aria-label="식"
          maxLength={80}
        />
        <button type="submit" className={chip(false)} disabled={!typed.trim()}>
          그리기
        </button>
      </form>
      {bad && <p className="text-[13px] text-rose">식을 읽지 못했어요.</p>}

      {(fns.length > 0 || lineItems.length > 0 || found.length > 0 || fits.length > 0) && (
        <ul className="space-y-1 text-[14px]">
          {fns.map((f, i) => (
            <li key={`f${i}`} className="flex items-center gap-2">
              <span className="flex-1 font-mono">{f.text}</span>
              <button type="button" className="text-muted" aria-label="지우기" onClick={() => setFns((list) => list.filter((_, k) => k !== i))}>
                ✕
              </button>
            </li>
          ))}
          {fits.map((f, i) => (
            <li key={`s${i}`} className="flex items-center gap-2">
              <span className="flex-1">
                <span className="text-muted">{FIT_NAME[f.kind]}</span>
                {!hidden && (
                  <>
                    {" "}
                    <span className="font-mono">{f.equation}</span>
                    {f.kind === "parabola" && <span className="text-muted"> · 꼭짓점 {showPoint(f.vertex)}</span>}
                  </>
                )}
              </span>
              {onUse && (f.kind === "line" || f.kind === "parabola") && (
                <button type="button" className="text-[13px] text-marigold" onClick={() => onUse(f.equation)}>
                  답으로
                </button>
              )}
              <button type="button" className="text-muted" aria-label="지우기" onClick={() => setFits((list) => list.filter((_, k) => k !== i))}>
                ✕
              </button>
            </li>
          ))}
          {lineItems.map(({ pair, line }, i) => (
            <li key={`l${i}`} className="flex items-center gap-2">
              <span className="flex-1">
                {hidden ? (
                  "직선"
                ) : (
                  <>
                    {showPoint(pair[0])} — {showPoint(pair[1])} · 기울기 <b className="text-marigold">{line.slope}</b> · <span className="font-mono">{line.equation}</span>
                  </>
                )}
              </span>
              <button type="button" className="text-muted" aria-label="지우기" onClick={() => setLinks((list) => list.filter((_, k) => k !== i))}>
                ✕
              </button>
            </li>
          ))}
          {found.length > 0 && (
            <li className="flex flex-wrap gap-1.5 pt-1">
              {found.map((f, i) => (
                <span key={i} className="rounded-full bg-surface px-2.5 py-1 text-[13px]">
                  {f.kind} {showPoint(f.at)}
                </span>
              ))}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function uniquePts(list: Pt[]): Pt[] {
  return list.filter((p, i) => list.findIndex((q) => q[0] === p[0] && q[1] === p[1]) === i);
}
