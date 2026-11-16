/**
 * 문제 그래프 — 글로 적은 몇 줄을 좌표평면 그림으로. 앱·서버 공용, 순수(그림 파일을 저장하지 않는다).
 *
 * 한 줄에 하나, 맨 앞 낱말이 종류:
 *   범위 x -1~5, y -4~4        (없으면 -5~5)
 *   곡선 y = x² - 4x + 1        직선 y = -x + 1 · 직선 x = 2
 *     끝에 [0~3]이면 그 구간만, ": 이름"이면 그래프 옆 이름(": "만 쓰면 이름 없음, 안 쓰면 식 그대로)
 *   점 A(0, 1) B(3, -2)        이름 없이 점 (1, 2)
 *   선분 A B C                  A-B, B-C (점 이름 또는 좌표)
 *   점선 P → x축 · 점선 P → y축 · 점선 A B · 점선 y = 2
 *   다각형 A B C · 원 (0, 0) 2 · 원 O 2
 *   색칠 0~3                    처음 두 그래프 사이(0 ≤ x ≤ 3). "색칠 0~3 1 3"이면 1번째·3번째 그래프, "색칠 0~3 x축"이면 첫 그래프와 x축 사이
 *   색칠 다각형 A B C
 *   글자 (2, 3) 넓이 S
 *   눈금 없음
 * 식: 숫자, x, + - × ÷ * /, ^ ² ³, 괄호, √, 곱셈 생략(2x, 3(x-1)). eval을 쓰지 않는다.
 */

export const GRAPH_LIMITS = { text: 2000, lines: 40, items: 60 } as const;

// ── 식 ─────────────────────────

type Node = (x: number) => number;

/** "y = x² - 4x + 1"의 오른쪽 같은 식 → 함수. 못 읽으면 null. */
export function parseExpr(source: string): Node | null {
  const text = source
    .normalize("NFC")
    .replace(/[−–—]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/\s+/g, "");
  if (!text || text.length > 200) return null;
  let i = 0;
  const peek = () => text[i];
  const startsAtom = (c: string | undefined) => c !== undefined && /[0-9.x(√]/.test(c);

  function expr(): Node | null {
    let left = term();
    while (left && (peek() === "+" || peek() === "-")) {
      const op = text[i++];
      const right = term();
      if (!right) return null;
      const l = left;
      left = op === "+" ? (x) => l(x) + right(x) : (x) => l(x) - right(x);
    }
    return left;
  }
  function term(): Node | null {
    let left = unary();
    while (left) {
      const c = peek();
      if (c === "*" || c === "/") {
        i++;
        const right = unary();
        if (!right) return null;
        const l = left;
        left = c === "*" ? (x) => l(x) * right(x) : (x) => l(x) / right(x);
      } else if (startsAtom(c)) {
        const right = power();
        if (!right) return null;
        const l = left;
        left = (x) => l(x) * right(x);
      } else break;
    }
    return left;
  }
  function unary(): Node | null {
    if (peek() === "-") {
      i++;
      const inner = unary();
      return inner ? (x) => -inner(x) : null;
    }
    if (peek() === "+") {
      i++;
      return unary();
    }
    return power();
  }
  function power(): Node | null {
    let base = atom();
    while (base) {
      const c = peek();
      if (c === "^") {
        i++;
        const exp = unary();
        if (!exp) return null;
        const b = base;
        base = (x) => Math.pow(b(x), exp(x));
      } else if (c === "²" || c === "³") {
        i++;
        const b = base;
        const n = c === "²" ? 2 : 3;
        base = (x) => Math.pow(b(x), n);
      } else break;
    }
    return base;
  }
  function atom(): Node | null {
    const c = peek();
    if (c === undefined) return null;
    if (c === "x") {
      i++;
      return (x) => x;
    }
    if (c === "(") {
      i++;
      const inner = expr();
      if (!inner || peek() !== ")") return null;
      i++;
      return inner;
    }
    if (c === "√") {
      i++;
      const inner = atom();
      return inner ? (x) => Math.sqrt(inner(x)) : null;
    }
    const m = /^(\d+(\.\d+)?|\.\d+)/.exec(text.slice(i));
    if (m) {
      i += m[0].length;
      const v = Number(m[0]);
      return () => v;
    }
    return null;
  }

  const node = expr();
  return node && i === text.length ? node : null;
}

/** 상수 식(좌표·반지름) → 수. "1/2", "-3", "√2" 등. */
export function parseNumber(source: string): number | null {
  const node = parseExpr(source);
  if (!node) return null;
  const v = node(0);
  return Number.isFinite(v) ? v : null;
}

// ── 줄 읽기 ─────────────────────────

type Pt = [number, number];
export type GraphItem =
  | { kind: "fn"; fn: Node; label: string; dashed: boolean; from: number | null; to: number | null; accent?: boolean }
  | { kind: "vline"; x: number; label: string; dashed: boolean; accent?: boolean }
  | { kind: "point"; name: string; at: Pt; accent?: boolean }
  | { kind: "segment"; a: Pt; b: Pt; dashed: boolean }
  | { kind: "polygon"; pts: Pt[]; fill: boolean }
  | { kind: "circle"; c: Pt; r: number }
  | { kind: "shade"; f: number; g: number | "axis"; from: number; to: number }
  | { kind: "text"; at: Pt; text: string };

export type GraphSpec = { x: Pt; y: Pt; ticks: boolean; items: GraphItem[] };
export type GraphParse = { spec: GraphSpec | null; errors: { line: number; text: string }[] };

const RANGE = /(-?[\d./√]+)\s*~\s*(-?[\d./√]+)/;

function splitLabel(rest: string): { body: string; label: string | null } {
  const at = rest.indexOf(":");
  if (at < 0) return { body: rest.trim(), label: null };
  return { body: rest.slice(0, at).trim(), label: rest.slice(at + 1).trim() };
}

/** 글 → 그림 설명. 빈 글이면 spec null·오류 없음. */
export function parseGraph(source: string): GraphParse {
  const errors: { line: number; text: string }[] = [];
  const lines = (source ?? "")
    .normalize("NFC")
    .replace(/[−–—]/g, "-")
    .split(/\r?\n/)
    .map((l) => l.trim());
  if (!lines.some(Boolean)) return { spec: null, errors };
  const spec: GraphSpec = { x: [-5, 5], y: [-5, 5], ticks: true, items: [] };
  const named = new Map<string, Pt>();
  const fns: number[] = [];

  const pointOf = (token: string): Pt | null => {
    const t = token.trim();
    if (named.has(t)) return named.get(t)!;
    const m = /^\(\s*([^,]+),\s*([^)]+)\)$/.exec(t);
    if (!m) return null;
    const a = parseNumber(m[1]);
    const b = parseNumber(m[2]);
    return a === null || b === null ? null : [a, b];
  };
  // "A(0, 1) B(3, -2) (1, 2)" → [[이름, 점]]
  const pointList = (rest: string): [string, Pt][] | null => {
    const out: [string, Pt][] = [];
    const re = /([^\s(),]*)\s*\(([^,()]+),([^()]+)\)/g;
    let m: RegExpExecArray | null;
    let used = 0;
    while ((m = re.exec(rest))) {
      const a = parseNumber(m[2]);
      const b = parseNumber(m[3]);
      if (a === null || b === null) return null;
      out.push([m[1], [a, b]]);
      used += m[0].replace(/\s/g, "").length;
    }
    return out.length && used === rest.replace(/\s/g, "").length ? out : null;
  };
  // "A B C" 또는 "(0,1) (3,-2)" → 점들
  const refs = (rest: string): Pt[] | null => {
    const tokens = rest.match(/\([^)]*\)|[^\s()]+/g) ?? [];
    const pts = tokens.map(pointOf);
    return pts.every((p): p is Pt => p !== null) ? pts : null;
  };
  const fnLine = (rest: string, dashed: boolean): GraphItem | null => {
    const { body, label } = splitLabel(rest);
    let eq = body;
    let from: number | null = null;
    let to: number | null = null;
    const r = /\[\s*(-?[\d./√]+)\s*~\s*(-?[\d./√]+)\s*\]\s*$/.exec(eq);
    if (r) {
      from = parseNumber(r[1]);
      to = parseNumber(r[2]);
      eq = eq.slice(0, r.index).trim();
      if (from === null || to === null || from >= to) return null;
    }
    const m = /^([xy])\s*=\s*(.+)$/.exec(eq);
    if (!m) return null;
    if (m[1] === "x") {
      const x = parseNumber(m[2]);
      return x === null ? null : { kind: "vline", x, label: label ?? eq, dashed };
    }
    const fn = parseExpr(m[2]);
    if (!fn) return null;
    return { kind: "fn", fn, label: label ?? eq, dashed, from, to };
  };

  lines.slice(0, GRAPH_LIMITS.lines).forEach((line, index) => {
    if (!line) return;
    const fail = () => errors.push({ line: index + 1, text: line });
    const space = line.indexOf(" ");
    const head = space < 0 ? line : line.slice(0, space);
    const rest = space < 0 ? "" : line.slice(space + 1).trim();
    const push = (item: GraphItem | null) => {
      if (!item) return fail();
      if (spec.items.length >= GRAPH_LIMITS.items) return fail();
      if (item.kind === "fn" || item.kind === "vline") fns.push(spec.items.length);
      spec.items.push(item);
    };
    switch (head) {
      case "범위": {
        const xs = /x\s*(-?[\d./√]+)\s*~\s*(-?[\d./√]+)/.exec(rest);
        const ys = /y\s*(-?[\d./√]+)\s*~\s*(-?[\d./√]+)/.exec(rest);
        if (!xs && !ys) return fail();
        for (const [m, key] of [[xs, "x"], [ys, "y"]] as const) {
          if (!m) continue;
          const a = parseNumber(m[1]);
          const b = parseNumber(m[2]);
          if (a === null || b === null || a >= b || b - a > 200) return fail();
          spec[key] = [a, b];
        }
        return;
      }
      case "곡선":
      case "직선":
        return push(fnLine(rest, false));
      case "점": {
        const list = pointList(rest);
        if (!list) return fail();
        for (const [name, at] of list) {
          if (name) named.set(name, at);
          push({ kind: "point", name, at });
        }
        return;
      }
      case "선분": {
        const pts = refs(rest);
        if (!pts || pts.length < 2) return fail();
        for (let k = 1; k < pts.length; k++) push({ kind: "segment", a: pts[k - 1], b: pts[k], dashed: false });
        return;
      }
      case "점선": {
        const toAxis = /^(.+?)\s*(?:→|->)\s*([xy])축$/.exec(rest);
        if (toAxis) {
          const p = pointOf(toAxis[1]);
          if (!p) return fail();
          return push({ kind: "segment", a: p, b: toAxis[2] === "x" ? [p[0], 0] : [0, p[1]], dashed: true });
        }
        if (/^[xy]\s*=/.test(rest)) return push(fnLine(rest, true));
        const pts = refs(rest);
        if (!pts || pts.length < 2) return fail();
        for (let k = 1; k < pts.length; k++) push({ kind: "segment", a: pts[k - 1], b: pts[k], dashed: true });
        return;
      }
      case "다각형": {
        const pts = refs(rest);
        return pts && pts.length >= 3 ? push({ kind: "polygon", pts, fill: false }) : fail();
      }
      case "원": {
        const m = /^(\([^)]*\)|\S+)\s+(\S+)$/.exec(rest);
        const c = m ? pointOf(m[1]) : null;
        const r = m ? parseNumber(m[2]) : null;
        return c && r !== null && r > 0 ? push({ kind: "circle", c, r }) : fail();
      }
      case "색칠": {
        if (rest.startsWith("다각형")) {
          const pts = refs(rest.slice(3));
          return pts && pts.length >= 3 ? push({ kind: "polygon", pts, fill: true }) : fail();
        }
        const r = RANGE.exec(rest);
        if (!r) return fail();
        const from = parseNumber(r[1]);
        const to = parseNumber(r[2]);
        if (from === null || to === null || from >= to) return fail();
        const after = rest.slice(r.index + r[0].length).trim();
        const fnOnly = fns.filter((at) => spec.items[at].kind === "fn");
        if (after === "x축") return fnOnly[0] === undefined ? fail() : push({ kind: "shade", f: fnOnly[0], g: "axis", from, to });
        const picks = after ? after.split(/\s+/).map((v) => Number(v) - 1) : [0, 1];
        const f = fns[picks[0]];
        const g = fns[picks[1]];
        if (picks.length !== 2 || f === undefined || g === undefined) return fail();
        if (spec.items[f].kind !== "fn" || spec.items[g].kind !== "fn") return fail();
        return push({ kind: "shade", f, g, from, to });
      }
      case "글자": {
        const m = /^(\([^)]*\))\s+(.+)$/.exec(rest);
        const at = m ? pointOf(m[1]) : null;
        return at && m ? push({ kind: "text", at, text: m[2].slice(0, 40) }) : fail();
      }
      case "눈금":
        if (rest === "없음") spec.ticks = false;
        else fail();
        return;
      default:
        return fail();
    }
  });
  if (lines.length > GRAPH_LIMITS.lines) errors.push({ line: GRAPH_LIMITS.lines + 1, text: "TOO_MANY_LINES" });
  return { spec: spec.items.length ? spec : null, errors };
}

// ── 그리기(좌표 계산만, 화면은 GraphView) ─────────────────────────

export type GraphDraw = {
  width: number;
  height: number;
  axes: { x1: number; y1: number; x2: number; y2: number; label: string; lx: number; ly: number }[];
  ticks: { x: number; y: number; text: string; anchor: "middle" | "end" }[];
  origin: { x: number; y: number } | null;
  shades: string[];
  lines: { d: string; dashed: boolean; strong: boolean; accent?: boolean }[];
  points: { x: number; y: number; accent?: boolean }[];
  labels: { x: number; y: number; text: string; anchor: "start" | "middle" | "end"; strong: boolean; accent?: boolean }[];
};

const fmt = (v: number) => Math.round(v * 10) / 10;

/** 설명 → 그릴 좌표. 가로 width 픽셀. x·y는 같은 비율이 기본(원이 찌그러지지 않게), 원이 없고 세로가 가로의 1.1배를 넘으면 y만 줄인다. */
/** 그림 가장자리 여백(픽셀). 그래프 도구가 누른 자리를 좌표로 바꿀 때도 같은 값. */
export const GRAPH_PAD = 22;

export function drawGraph(spec: GraphSpec, width = 320): GraphDraw {
  const pad = GRAPH_PAD;
  const [x0, x1] = spec.x;
  const [y0, y1] = spec.y;
  const scale = (width - pad * 2) / (x1 - x0);
  const hasCircle = spec.items.some((item) => item.kind === "circle");
  const yScale = hasCircle ? scale : Math.min(scale, (width * 1.1 - pad * 2) / (y1 - y0));
  const height = Math.round((y1 - y0) * yScale + pad * 2);
  const px = (x: number) => pad + (x - x0) * scale;
  const py = (y: number) => height - pad - (y - y0) * yScale;
  const inY = (y: number) => y >= y0 - (y1 - y0) && y <= y1 + (y1 - y0);
  const out: GraphDraw = { width, height, axes: [], ticks: [], origin: null, shades: [], lines: [], points: [], labels: [] };
  const taken: { x: number; y: number }[] = [];
  // 그래프 이름끼리 겹치면 아래로 한 줄씩 내린다.
  const boxes: { x: number; y: number; w: number }[] = [];
  const place = (x: number, y: number, text: string, anchor: "start" | "end") => {
    const w = [...text].length * 6.2;
    const left = anchor === "start" ? x : x - w;
    let at = y;
    for (let k = 0; k < 8 && boxes.some((b) => left < b.x + b.w && b.x < left + w && Math.abs(b.y - at) < 13); k++) at += 14;
    boxes.push({ x: left, y: at, w });
    return at;
  };

  // 축
  const ax = y0 <= 0 && 0 <= y1 ? py(0) : null;
  const ay = x0 <= 0 && 0 <= x1 ? px(0) : null;
  if (ax !== null) out.axes.push({ x1: pad - 8, y1: ax, x2: width - pad + 10, y2: ax, label: "x", lx: width - pad + 6, ly: ax + 16 });
  if (ay !== null) out.axes.push({ x1: ay, y1: height - pad + 8, x2: ay, y2: pad - 10, label: "y", lx: ay + 8, ly: pad - 4 });
  if (ax !== null && ay !== null) out.origin = { x: ay - 5, y: ax + 13 };
  if (spec.ticks) {
    const step = (span: number) => (span <= 12 ? 1 : span <= 24 ? 2 : span <= 60 ? 5 : 10);
    if (ax !== null)
      for (let v = Math.ceil(x0 / step(x1 - x0)) * step(x1 - x0); v <= x1; v += step(x1 - x0))
        if (v !== 0) out.ticks.push({ x: px(v), y: ax + 13, text: String(v), anchor: "middle" });
    if (ay !== null)
      for (let v = Math.ceil(y0 / step(y1 - y0)) * step(y1 - y0); v <= y1; v += step(y1 - y0))
        if (v !== 0) out.ticks.push({ x: ay - 5, y: py(v) + 4, text: String(v), anchor: "end" });
  }

  const sample = (fn: Node, a: number, b: number, n = 160): Pt[] => {
    const pts: Pt[] = [];
    for (let k = 0; k <= n; k++) {
      const x = a + ((b - a) * k) / n;
      const y = fn(x);
      pts.push([x, y]);
    }
    return pts;
  };
  const clampY = (y: number) => Math.max(y0 - (y1 - y0) * 0.02, Math.min(y1 + (y1 - y0) * 0.02, y));
  const pathOf = (pts: Pt[]) => {
    let d = "";
    let pen = false;
    for (const [x, y] of pts) {
      if (!Number.isFinite(y) || !inY(y)) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${fmt(px(x))},${fmt(py(y))}`;
      pen = true;
    }
    return d;
  };

  // 색칠(맨 아래)
  for (const item of spec.items) {
    if (item.kind === "shade") {
      const f = spec.items[item.f];
      if (f.kind !== "fn") continue;
      const top = sample(f.fn, item.from, item.to, 80).map(([x, y]) => [x, clampY(y)] as Pt);
      const g = item.g === "axis" ? null : spec.items[item.g];
      const bottom = (g && g.kind === "fn" ? sample(g.fn, item.from, item.to, 80) : sample(() => 0, item.from, item.to, 2))
        .map(([x, y]) => [x, clampY(y)] as Pt)
        .reverse();
      const all = [...top, ...bottom].filter(([, y]) => Number.isFinite(y));
      out.shades.push("M" + all.map(([x, y]) => `${fmt(px(x))},${fmt(py(y))}`).join("L") + "Z");
    }
    if (item.kind === "polygon" && item.fill) out.shades.push("M" + item.pts.map(([x, y]) => `${fmt(px(x))},${fmt(py(y))}`).join("L") + "Z");
  }

  // 선
  for (const item of spec.items) {
    if (item.kind === "fn") {
      const a = Math.max(x0, item.from ?? x0);
      const b = Math.min(x1, item.to ?? x1);
      const pts = sample(item.fn, a, b);
      const d = pathOf(pts);
      if (!d) continue;
      out.lines.push({ d, dashed: item.dashed, strong: true, accent: item.accent });
      pts.forEach(([x, y]) => Number.isFinite(y) && y >= y0 && y <= y1 && taken.push({ x: px(x), y: py(y) }));
      if (item.label) {
        // 이름: 그래프가 범위 안에 마지막으로 보이는 곳(오른쪽 끝 근처)
        const seen = pts.filter(([, y]) => Number.isFinite(y) && y >= y0 && y <= y1);
        const end = seen[seen.length - 1];
        if (end) {
          const right = px(end[0]) > width - 90;
          const x = px(end[0]) + (right ? -4 : 4);
          const y = place(x, py(end[1]) + (py(end[1]) < pad + 14 ? 14 : -6), item.label, right ? "end" : "start");
          out.labels.push({ x, y, text: item.label, anchor: right ? "end" : "start", strong: false, accent: item.accent });
        }
      }
    } else if (item.kind === "vline") {
      out.lines.push({ d: `M${fmt(px(item.x))},${fmt(py(y0))}L${fmt(px(item.x))},${fmt(py(y1))}`, dashed: item.dashed, strong: true, accent: item.accent });
      if (item.label) out.labels.push({ x: px(item.x) + 4, y: place(px(item.x) + 4, pad + 10, item.label, "start"), text: item.label, anchor: "start", strong: false, accent: item.accent });
    } else if (item.kind === "segment") {
      out.lines.push({ d: `M${fmt(px(item.a[0]))},${fmt(py(item.a[1]))}L${fmt(px(item.b[0]))},${fmt(py(item.b[1]))}`, dashed: item.dashed, strong: !item.dashed });
    } else if (item.kind === "polygon" && !item.fill) {
      out.lines.push({ d: "M" + item.pts.map(([x, y]) => `${fmt(px(x))},${fmt(py(y))}`).join("L") + "Z", dashed: false, strong: true });
    } else if (item.kind === "circle") {
      const r = item.r * scale;
      const cx = px(item.c[0]);
      const cy = py(item.c[1]);
      out.lines.push({ d: `M${fmt(cx - r)},${fmt(cy)}a${fmt(r)},${fmt(r)} 0 1,0 ${fmt(r * 2)},0a${fmt(r)},${fmt(r)} 0 1,0 ${fmt(-r * 2)},0`, dashed: false, strong: true });
    } else if (item.kind === "text") {
      out.labels.push({ x: px(item.at[0]), y: py(item.at[1]), text: item.text, anchor: "middle", strong: false });
    }
  }

  // 점과 이름: 선이 가장 적은 쪽(오른쪽 위·왼쪽 위·오른쪽 아래·왼쪽 아래)에 이름
  for (const item of spec.items) {
    if (item.kind !== "point") continue;
    const x = px(item.at[0]);
    const y = py(item.at[1]);
    out.points.push({ x, y, accent: item.accent });
    if (!item.name) continue;
    const spots = [
      { dx: 7, dy: -7, anchor: "start" as const },
      { dx: -7, dy: -7, anchor: "end" as const },
      { dx: 7, dy: 15, anchor: "start" as const },
      { dx: -7, dy: 15, anchor: "end" as const },
    ];
    const crowd = (s: (typeof spots)[number]) => {
      const cx = x + s.dx + (s.anchor === "start" ? 5 : -5);
      const cy = y + s.dy - 5;
      return taken.filter((t) => Math.abs(t.x - cx) < 10 && Math.abs(t.y - cy) < 10).length;
    };
    const best = spots.reduce((a, b) => (crowd(b) < crowd(a) ? b : a));
    out.labels.push({ x: x + best.dx, y: y + best.dy, text: item.name, anchor: best.anchor, strong: true, accent: item.accent });
    taken.push({ x: x + best.dx, y: y + best.dy - 5 });
  }
  return out;
}
