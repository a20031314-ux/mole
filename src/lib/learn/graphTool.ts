/**
 * 그래프 도구 계산 — 확대·이동, 격자 맞춤, 두 점 잇기(기울기·식), 교점·꼭짓점·x절편 찾기.
 * 화면은 `components/learn/GraphTool.tsx`. 순수 함수만(테스트 `graphTool.test.ts`).
 */

export type Pt = [number, number];
export type View = { cx: number; cy: number; span: number }; // 가운데·가로 폭(세로도 같은 폭, 정사각형)

export const VIEW_LIMITS = { min: 0.5, max: 200 } as const;

export function viewOf(x: Pt, y: Pt): View {
  return { cx: (x[0] + x[1]) / 2, cy: (y[0] + y[1]) / 2, span: Math.max(x[1] - x[0], y[1] - y[0]) };
}

export function rangeOf(view: View): { x: Pt; y: Pt } {
  const h = view.span / 2;
  return { x: [view.cx - h, view.cx + h], y: [view.cy - h, view.cy + h] };
}

/** 확대(factor < 1)·축소(factor > 1). at(좌표)이 화면에서 제자리에 머문다. */
export function zoom(view: View, factor: number, at: Pt = [view.cx, view.cy]): View {
  const span = Math.min(VIEW_LIMITS.max, Math.max(VIEW_LIMITS.min, view.span * factor));
  const k = span / view.span;
  return { span, cx: at[0] + (view.cx - at[0]) * k, cy: at[1] + (view.cy - at[1]) * k };
}

export function pan(view: View, dx: number, dy: number): View {
  return { ...view, cx: view.cx + dx, cy: view.cy + dy };
}

/** 격자 칸 — 화면 폭에 맞춰 1·2·5 계열. 눈금과 같은 간격. */
export function gridStep(span: number): number {
  const raw = span / 10;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3.5 ? 2 : 5) * p;
}

/** 격자 맞춤: 칸의 절반 단위로. */
export function snap(v: number, step: number): number {
  const s = step / 2;
  return Number((Math.round(v / s) * s).toFixed(6));
}

/** 수 → 짧은 글. 정수면 정수, 분모 12 이하 분수로 딱 떨어지면 분수, 아니면 소수 둘째 자리. */
export function show(v: number): string {
  if (!Number.isFinite(v)) return "?";
  if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v)).replace("-", "-");
  for (let d = 2; d <= 12; d++) {
    const n = Math.round(v * d);
    if (Math.abs(v - n / d) < 1e-9) {
      const g = gcd(Math.abs(n), d);
      return `${n / g}/${d / g}`;
    }
  }
  return String(Math.round(v * 100) / 100);
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

export function showPoint([x, y]: Pt): string {
  return `(${show(x)}, ${show(y)})`;
}

export type Line =
  | { kind: "slope"; m: number; b: number; slope: string; equation: string; fn: (x: number) => number }
  | { kind: "vertical"; x: number; slope: string; equation: string };

/** 두 점을 잇는 직선 — 기울기와 식. 같은 점이면 null. */
export function lineThrough(a: Pt, b: Pt): Line | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) return null;
  if (Math.abs(dx) < 1e-12) return { kind: "vertical", x: a[0], slope: "없음", equation: `x = ${show(a[0])}` };
  const m = dy / dx;
  const c = a[1] - m * a[0];
  const mx = Math.abs(m - 1) < 1e-12 ? "x" : Math.abs(m + 1) < 1e-12 ? "-x" : Math.abs(m) < 1e-12 ? "" : `${show(m)}x`;
  const tail = Math.abs(c) < 1e-12 ? "" : `${mx ? (c > 0 ? " + " : " - ") : c < 0 ? "-" : ""}${show(Math.abs(c))}`;
  return { kind: "slope", m, b: c, slope: show(m), equation: `y = ${mx}${tail || (mx ? "" : "0")}`, fn: (x) => m * x + c };
}

export type Feature = { kind: "교점" | "꼭짓점" | "x절편"; at: Pt };

/** 그려진 함수들의 교점·꼭짓점(극값)·x절편을 화면 구간에서 수치로 찾는다. 가까운 것은 하나로. */
export function features(fns: ((x: number) => number)[], x: Pt, limit = 40): Feature[] {
  const out: Feature[] = [];
  const n = 400;
  const h = (x[1] - x[0]) / n;
  const roots = (g: (x: number) => number): number[] => {
    const found: number[] = [];
    let px = x[0];
    let pv = g(px);
    for (let k = 1; k <= n; k++) {
      const cx = x[0] + k * h;
      const cv = g(cx);
      if (Number.isFinite(pv) && Number.isFinite(cv)) {
        if (Math.abs(cv) < 1e-12) found.push(cx);
        else if (pv * cv < 0) found.push(bisect(g, px, cx));
      }
      px = cx;
      pv = cv;
    }
    return found;
  };
  const tidy = (v: number) => {
    const r = Math.round(v * 12) / 12;
    return (Math.abs(r - v) < 1e-6 ? r : v) || 0; // -0 → 0
  };
  fns.forEach((f, i) => {
    for (const r of roots(f)) out.push({ kind: "x절편", at: [tidy(r), 0] });
    const d = (t: number) => (f(t + 1e-5) - f(t - 1e-5)) / 2e-5;
    for (const r of roots(d)) {
      const vx = tidy(r);
      const vy = f(vx);
      // 기울기 부호가 실제로 바뀌는 곳만(직선은 없음)
      if (Number.isFinite(vy) && Math.sign(d(vx - h)) !== Math.sign(d(vx + h))) out.push({ kind: "꼭짓점", at: [vx, tidy(vy)] });
    }
    for (let j = i + 1; j < fns.length; j++) {
      const g = fns[j];
      for (const r of roots((t) => f(t) - g(t))) {
        const vx = tidy(r);
        out.push({ kind: "교점", at: [vx, tidy(f(vx))] });
      }
    }
  });
  const unique: Feature[] = [];
  for (const item of out) {
    if (!unique.some((u) => Math.abs(u.at[0] - item.at[0]) < 1e-6 && Math.abs(u.at[1] - item.at[1]) < 1e-6)) unique.push(item);
  }
  return unique.slice(0, limit);
}

function bisect(g: (x: number) => number, a: number, b: number): number {
  let lo = a;
  let hi = b;
  let flo = g(lo);
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    const fm = g(mid);
    if (flo * fm <= 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
}

// ── 손그림 → 직선·포물선·원·점 ─────────────────────────

export type Fit =
  | { kind: "point"; at: Pt; equation: string }
  | { kind: "line"; m: number; b: number; equation: string; fn: (x: number) => number }
  | { kind: "vline"; x: number; equation: string }
  | { kind: "parabola"; a: number; h: number; k: number; equation: string; vertex: Pt; fn: (x: number) => number }
  | { kind: "circle"; c: Pt; r: number; equation: string };

/** 가까우면 "보기 좋은 수"(격자 반 칸·¼·정수)로. 차이가 tol 안일 때만. */
function nice(v: number, unit: number, tol: number): number {
  const r = Math.round(v / unit) * unit;
  return Math.abs(r - v) <= tol ? Number(r.toFixed(9)) || 0 : v;
}

function term(c: number, s: string, first: boolean): string {
  if (Math.abs(c) < 1e-12) return "";
  const sign = c < 0 ? (first ? "-" : " - ") : first ? "" : " + ";
  const abs = Math.abs(c);
  const num = s && Math.abs(abs - 1) < 1e-12 ? "" : show(abs);
  return `${sign}${num}${s}`;
}

/** a·x² + b·x + c → "y = x² - 2x - 3" */
export function polyText(a: number, b: number, c: number): string {
  let out = "";
  for (const [k, s] of [[a, "x²"], [b, "x"], [c, ""]] as [number, string][]) out += term(k, s, out === "");
  return `y = ${out || "0"}`;
}

function shifted(v: number, name: string): string {
  return Math.abs(v) < 1e-12 ? name : `(${name} ${v > 0 ? "-" : "+"} ${show(Math.abs(v))})`;
}

const rms = (pts: Pt[], f: (x: number) => number) => Math.sqrt(pts.reduce((s, [x, y]) => s + (y - f(x)) ** 2, 0) / pts.length);

/** 최소제곱: 차수 deg(1·2) 다항식 계수 [c0, c1, c2]. */
function polyFit(pts: Pt[], deg: 1 | 2): number[] | null {
  const n = deg + 1;
  const A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  for (const [x, y] of pts) {
    const pw = [1, x, x * x, x * x * x, x * x * x * x];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i][j] += pw[i + j];
      A[i][n] += pw[i] * y;
    }
  }
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    if (Math.abs(A[piv][col]) < 1e-12) return null;
    [A[col], A[piv]] = [A[piv], A[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let c = col; c <= n; c++) A[r][c] -= f * A[col][c];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

/**
 * 손으로 그린 한 획(그래프 좌표) → 가장 맞는 모양. step = 지금 격자 칸(맞춤 단위).
 * 짧으면 점, 처음·끝이 만나면 원, 아니면 직선과 포물선 중 오차가 충분히 작은 쪽(직선 우선).
 * 계수는 가까우면 보기 좋은 수로 맞춘다(그린 대로 맞추면 1.03x 같은 식이 나와서).
 */
export function fitSketch(raw: Pt[], step: number): Fit | null {
  const pts = raw.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (!pts.length) return null;
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const half = step / 2;
  if (length < step * 0.6 || pts.length < 4) {
    const [x, y] = pts[Math.floor(pts.length / 2)];
    const at: Pt = [snap(x, step), snap(y, step)];
    return { kind: "point", at, equation: showPoint(at) };
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const gap = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);

  // 원: 처음과 끝이 가깝고 가로·세로가 비슷
  if (gap < length * 0.2 && w > step && h > step && Math.min(w, h) / Math.max(w, h) > 0.5) {
    const cx0 = xs.reduce((s, v) => s + v, 0) / pts.length;
    const cy0 = ys.reduce((s, v) => s + v, 0) / pts.length;
    const r0 = pts.reduce((s, [x, y]) => s + Math.hypot(x - cx0, y - cy0), 0) / pts.length;
    const c: Pt = [nice(cx0, half, r0 * 0.25), nice(cy0, half, r0 * 0.25)];
    const r = nice(pts.reduce((s, [x, y]) => s + Math.hypot(x - c[0], y - c[1]), 0) / pts.length, half, r0 * 0.2);
    const xPart = Math.abs(c[0]) < 1e-12 ? "x²" : `${shifted(c[0], "x")}²`;
    const yPart = Math.abs(c[1]) < 1e-12 ? "y²" : `${shifted(c[1], "y")}²`;
    return { kind: "circle", c, r, equation: `${xPart} + ${yPart} = ${show(r * r)}` };
  }

  // 세로선: 가로로 거의 안 움직임
  if (w < h * 0.12) {
    const x = snap(xs.reduce((s, v) => s + v, 0) / pts.length, step);
    return { kind: "vline", x, equation: `x = ${show(x)}` };
  }

  const scaleTol = Math.max(w, h) * 0.04 + half * 0.3; // 손 떨림 허용 오차
  const lin = polyFit(pts, 1);
  const quad = polyFit(pts, 2);
  if (!lin) return null;
  const linErr = rms(pts, (x) => lin[0] + lin[1] * x);
  const quadErr = quad ? rms(pts, (x) => quad[0] + quad[1] * x + quad[2] * x * x) : Infinity;
  const curved = quad && Math.abs(quad[2]) * (w / 2) ** 2 > h * 0.15 && quadErr < linErr * 0.55;

  if (!curved) {
    const m = nice(lin[1], 0.25, 0.08 + Math.abs(lin[1]) * 0.05);
    const mean = pts.reduce((s, [x, y]) => s + (y - m * x), 0) / pts.length;
    const b = nice(mean, half, scaleTol);
    return { kind: "line", m, b, equation: polyText(0, m, b), fn: (x) => m * x + b };
  }
  // 포물선: 꼭짓점·a를 보기 좋은 수로 → 표준형
  const [c0, c1, c2] = quad!;
  const vx = nice(-c1 / (2 * c2), half, scaleTol);
  const vy = nice(c0 - (c1 * c1) / (4 * c2), half, scaleTol);
  const aRaw = pts.reduce((s, [x, y]) => s + (y - vy) * (x - vx) ** 2, 0) / Math.max(1e-9, pts.reduce((s, [x]) => s + (x - vx) ** 4, 0));
  const a = Math.abs(aRaw) >= 0.75 ? nice(aRaw, 1, 0.3) : nice(aRaw, 0.25, 0.1);
  const fn = (x: number) => a * (x - vx) ** 2 + vy;
  return { kind: "parabola", a, h: vx, k: vy, vertex: [vx, vy], equation: polyText(a, -2 * a * vx, a * vx * vx + vy), fn };
}

/** 두 식이 같은 함수인가("y = …" 모양, 여러 x에서 값 비교). 식을 못 읽으면 null. */
export function sameFunction(a: string, b: string, parse: (s: string) => ((x: number) => number) | null): boolean | null {
  const strip = (s: string) => s.normalize("NFC").replace(/\s+/g, "").replace(/^y=/i, "");
  const fa = parse(strip(a));
  const fb = parse(strip(b));
  if (!fa || !fb) return null;
  for (const x of [-3, -1.5, -0.5, 0, 0.7, 1, 2, 3.3]) {
    const va = fa(x);
    const vb = fb(x);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) continue;
    if (Math.abs(va - vb) > 1e-6 * Math.max(1, Math.abs(va))) return false;
  }
  return true;
}
