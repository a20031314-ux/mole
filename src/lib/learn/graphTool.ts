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
