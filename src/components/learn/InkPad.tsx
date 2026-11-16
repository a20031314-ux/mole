"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { eraseAt, inkText, parseInk, thin, type InkTool, type Stroke } from "@/lib/learn/ink";

/**
 * ✏️ 필기판 — 손가락·펜(아이패드 펜슬·S펜)으로 쓰고, 획으로 저장(ink.ts). 바탕은 사진(사진 질문) 또는 빈 칸(손풀이·연습장).
 * - onChange가 있으면 쓸 수 있고, 없으면 보기만. layers = 아래에 깔리는 다른 사람 필기(보기만, 예: 학생 표시 위에 강사 답장).
 * - 펜 색은 토큰에서: 펜 = 사진 위면 밤색, 빈 칸이면 글자색 · 강조 펜·형광펜 = 강조색.
 * - "펜만"을 켜면 손가락·손바닥 닿음은 무시(펜으로 쓸 때 손이 화면에 닿아도 안 그려짐).
 */
const PEN_ONLY = "ink-pen-only";

export function InkPad({
  value,
  onChange,
  layers = [],
  image,
  aspect = 4 / 3,
  tools = [0, 2],
  className = "",
}: {
  value: string;
  onChange?: (ink: string) => void;
  layers?: string[];
  image?: string;
  aspect?: number;
  tools?: InkTool[];
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ratio, setRatio] = useState(aspect);
  const [strokes, setStrokes] = useState<Stroke[]>(() => parseInk(value));
  const [undo, setUndo] = useState<Stroke[][]>([]);
  const [tool, setTool] = useState<InkTool | "erase">(tools[0] ?? 0);
  const [penOnly, setPenOnly] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(PEN_ONLY) === "1";
    } catch {
      return false;
    }
  });
  // 밖에서 값이 바뀌면(다른 번호를 열었을 때) 그 필기로
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setStrokes(parseInk(value));
  }
  const drawing = useRef<{ t: InkTool; p: number[]; id: number } | null>(null);
  const editable = Boolean(onChange);

  const paint = useCallback(() => {
    const el = canvas.current;
    if (!el) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (el.width !== Math.round(w * dpr)) el.width = Math.round(w * dpr);
    if (el.height !== Math.round(h * dpr)) el.height = Math.round(h * dpr);
    const g = el.getContext("2d");
    if (!g) return;
    const css = getComputedStyle(document.documentElement);
    const color = {
      pen: css.getPropertyValue(image ? "--night" : "--ink").trim() || "#000",
      mark: css.getPropertyValue("--marigold").trim() || "#f2a541",
    };
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.lineCap = "round";
    g.lineJoin = "round";
    const draw = (s: Stroke) => {
      g.globalAlpha = s.t === 2 ? 0.35 : 1;
      g.strokeStyle = s.t === 0 ? color.pen : color.mark;
      g.lineWidth = s.t === 2 ? 14 : 2.6;
      g.beginPath();
      for (let i = 0; i < s.p.length; i += 2) {
        const x = (s.p[i] / 1000) * w;
        const y = (s.p[i + 1] / 1000) * h;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      if (s.p.length === 2) g.lineTo((s.p[0] / 1000) * w + 0.1, (s.p[1] / 1000) * h);
      g.stroke();
    };
    for (const layer of layers) parseInk(layer).forEach(draw);
    strokes.forEach(draw);
    if (drawing.current) draw(drawing.current);
    g.globalAlpha = 1;
  }, [strokes, layers, image]);

  useEffect(() => {
    paint();
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => paint());
    observer.observe(el);
    return () => observer.disconnect();
  }, [paint]);

  const point = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.round(Math.min(1000, Math.max(0, ((e.clientX - r.left) / r.width) * 1000)));
    const y = Math.round(Math.min(1000, Math.max(0, ((e.clientY - r.top) / r.height) * 1000)));
    return [x, y] as const;
  };
  const skip = (e: React.PointerEvent) => !editable || (penOnly && e.pointerType !== "pen");

  const commit = (next: Stroke[]) => {
    setUndo((u) => [...u.slice(-30), strokes]);
    setStrokes(next);
    onChange?.(inkText(next));
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div ref={box} className="relative w-full overflow-hidden rounded-xl border border-line" style={image ? undefined : { aspectRatio: String(ratio) }}>
        {image && (
          // eslint-disable-next-line @next/next/no-img-element -- 찍은 사진(data URL) 위에 필기
          <img src={image} alt="" className="block w-full select-none" draggable={false} onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || aspect)} />
        )}
        <canvas
          ref={canvas}
          aria-label="필기"
          className={`absolute inset-0 h-full w-full ${editable ? "cursor-crosshair touch-none" : "pointer-events-none"}`}
          onPointerDown={(e) => {
            if (skip(e)) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const [x, y] = point(e);
            if (tool === "erase") {
              const next = eraseAt(strokes, x, y);
              if (next.length !== strokes.length) commit(next);
              drawing.current = null;
              return;
            }
            drawing.current = { t: tool, p: [x, y], id: e.pointerId };
            paint();
          }}
          onPointerMove={(e) => {
            if (skip(e)) return;
            if (tool === "erase" && e.buttons) {
              const [x, y] = point(e);
              const next = eraseAt(strokes, x, y);
              if (next.length !== strokes.length) commit(next);
              return;
            }
            const d = drawing.current;
            if (!d || d.id !== e.pointerId) return;
            const events = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
            const r = canvas.current!.getBoundingClientRect();
            for (const ev of events.length ? events : [e.nativeEvent]) {
              d.p.push(
                Math.round(Math.min(1000, Math.max(0, ((ev.clientX - r.left) / r.width) * 1000))),
                Math.round(Math.min(1000, Math.max(0, ((ev.clientY - r.top) / r.height) * 1000))),
              );
            }
            paint();
          }}
          onPointerUp={(e) => {
            const d = drawing.current;
            drawing.current = null;
            if (!d || d.id !== e.pointerId) return;
            commit([...strokes, { t: d.t, p: thin(d.p) }]);
          }}
          onPointerCancel={() => {
            drawing.current = null;
            paint();
          }}
        />
      </div>
      {editable && (
        <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
          {tools.map((t) => (
            <ToolButton key={t} on={tool === t} label={t === 0 ? "펜" : t === 1 ? "강조 펜" : "형광펜"} onClick={() => setTool(t)}>
              <span className={`inline-block rounded-full ${t === 0 ? (image ? "bg-night" : "bg-ink") : t === 1 ? "bg-marigold" : "bg-marigold/40"} ${t === 2 ? "h-3 w-5" : "h-2.5 w-2.5"}`} />
            </ToolButton>
          ))}
          <ToolButton on={tool === "erase"} label="지우개" onClick={() => setTool("erase")}>
            ⌫
          </ToolButton>
          <ToolButton
            on={false}
            label="되돌리기"
            disabled={!undo.length}
            onClick={() => {
              const prev = undo[undo.length - 1];
              setUndo((u) => u.slice(0, -1));
              setStrokes(prev);
              onChange?.(inkText(prev));
            }}
          >
            ↶
          </ToolButton>
          <ToolButton on={false} label="모두 지우기" disabled={!strokes.length} onClick={() => commit([])}>
            ✕
          </ToolButton>
          <button
            type="button"
            aria-pressed={penOnly}
            onClick={() => {
              const next = !penOnly;
              setPenOnly(next);
              try {
                window.localStorage.setItem(PEN_ONLY, next ? "1" : "0");
              } catch {
                /* 저장 못 하는 브라우저 */
              }
            }}
            className={`ml-auto rounded-full border px-3 py-1 text-[13px] ${penOnly ? "border-marigold text-marigold" : "border-line text-muted"}`}
          >
            펜만
          </button>
        </div>
      )}
    </div>
  );
}

function ToolButton({ on, label, disabled, onClick, children }: { on: boolean; label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-full border ${on ? "border-marigold" : "border-line"} text-muted disabled:opacity-30`}
    >
      {children}
    </button>
  );
}

/** 필기 → 흰 바탕 검은 선 JPEG(AI에 손그림 보낼 때). 정사각형이 아니면 aspect(가로/세로). */
export function inkToJpeg(ink: string, aspect = 1, size = 1000): string {
  const canvas = document.createElement("canvas");
  canvas.width = aspect >= 1 ? size : Math.round(size * aspect);
  canvas.height = aspect >= 1 ? Math.round(size / aspect) : size;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const s of parseInk(ink)) {
    g.globalAlpha = s.t === 2 ? 0.35 : 1;
    g.strokeStyle = "#111111";
    g.lineWidth = s.t === 2 ? 18 : 4;
    g.beginPath();
    for (let i = 0; i < s.p.length; i += 2) {
      const x = (s.p[i] / 1000) * canvas.width;
      const y = (s.p[i + 1] / 1000) * canvas.height;
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  return canvas.toDataURL("image/jpeg", 0.85);
}
