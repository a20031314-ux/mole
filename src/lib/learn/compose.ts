/**
 * 문제 자동 조합 — 학생(또는 반) 숙달도로 시험지를 짠다. 순수(앱·서버 공용).
 *
 * 문항 수를 비율대로 네 몫으로 나눈다(최대 잔여법):
 *   취약 보충 — 숙달도 70 미만 개념, 부족한 만큼 더 많이(없으면 가장 낮은 개념)
 *   복습     — 70 이상으로 익힌 개념, 오래 안 본 것부터(간격 복습)
 *   이번 진도 — 강사가 고른 개념
 *   도전     — 가장 강한 개념의 심화 문제
 * 난이도는 숙달도로 고른다(45 미만 기본 · 70 미만 중간 · 그 위 심화, 도전은 심화). 그 난이도가 없으면 가까운 난이도.
 * 최근에 푼 문제는 빼고, 모자라면 그때 넣는다. 한 몫이 모자라면 남는 문항은 다른 몫(진도 → 취약 → 복습 → 도전 순)으로 넘긴다.
 * 같은 입력 + 같은 시드면 같은 시험지(다시 만들기 = 시드만 바꿈).
 */
import { WEAK_BELOW } from "./diagnose.ts";
import type { Level } from "./rules.ts";

export type Kind = "weak" | "review" | "now" | "chal";
export const KINDS: Kind[] = ["weak", "review", "now", "chal"];
export type Ratio = Record<Kind, number>;

export const PRESETS: Record<string, Ratio> = {
  fill: { weak: 50, review: 20, now: 20, chal: 10 },
  exam: { weak: 25, review: 15, now: 50, chal: 10 },
  top: { weak: 20, review: 10, now: 40, chal: 30 },
};

export type PoolProblem = { id: string; concept: string; level: Level };

export type ComposeInput = {
  count: number;
  ratio: Ratio;
  /** 개념 → 지금 숙달도(안 푼 개념은 없음). */
  mastery: Record<string, number>;
  /** 개념 → 마지막으로 푼 시각(복습 순서). */
  lastSeen: Record<string, number>;
  /** 이번 진도 개념(강사가 고름). 비면 진도 몫은 다른 몫으로. */
  now: string[];
  /** 고를 수 있는 문제 전부. */
  pool: PoolProblem[];
  /** 최근에 푼 문제(되도록 빼기). */
  recent: Set<string>;
  seed: number;
  /** 시각(복습 '며칠 전' 표시용). */
  at: number;
};

export type SheetItem = { problem: string; concept: string; kind: Kind; level: Level; reason: string };
export type ComposeResult = { items: SheetItem[]; short: number };

export const COUNT_MIN = 3;
export const COUNT_MAX = 40;

/** 정수 몫 나누기(최대 잔여법). 비중 0인 몫은 0. */
export function splitCount(n: number, weights: Record<string, number>): Record<string, number> {
  const total = Object.values(weights).reduce((a, b) => a + Math.max(0, b), 0);
  const out: Record<string, number> = Object.fromEntries(Object.keys(weights).map((k) => [k, 0]));
  if (total <= 0 || n <= 0) return out;
  const raw = Object.entries(weights).map(([k, w]) => [k, (n * Math.max(0, w)) / total] as const);
  for (const [k, v] of raw) out[k] = Math.floor(v);
  let left = n - Object.values(out).reduce((a, b) => a + b, 0);
  for (const [k] of [...raw].sort((a, b) => (b[1] % 1) - (a[1] % 1))) {
    if (left <= 0) break;
    if (weights[k] > 0) {
      out[k]++;
      left--;
    }
  }
  return out;
}

export const levelFor = (mastery: number | undefined): Level => (mastery === undefined ? 2 : mastery < 45 ? 1 : mastery < WEAK_BELOW ? 2 : 3);

function rng(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;

export function compose(input: ComposeInput): ComposeResult {
  const random = rng(input.seed);
  const count = Math.max(COUNT_MIN, Math.min(COUNT_MAX, Math.round(input.count)));
  const byConcept = new Map<string, PoolProblem[]>();
  for (const p of input.pool) byConcept.set(p.concept, [...(byConcept.get(p.concept) ?? []), p]);
  const has = (c: string) => (byConcept.get(c)?.length ?? 0) > 0;
  const used = new Set<string>();

  /** 그 개념에서 원하는 난이도에 가장 가까운, 아직 안 쓴 문제(최근 것은 나중에). */
  const pick = (concept: string, level: Level, exact = false): PoolProblem | null => {
    const options = (byConcept.get(concept) ?? []).filter((p) => !used.has(p.id) && (!exact || p.level === level));
    if (options.length === 0) return null;
    const score = (p: PoolProblem) => Math.abs(p.level - level) * 10 + (input.recent.has(p.id) ? 100 : 0) + random();
    const best = options.reduce((a, b) => (score(b) < score(a) ? b : a));
    used.add(best.id);
    return best;
  };

  // 몫마다 후보 개념과 비중.
  const studied = Object.keys(input.mastery).filter(has);
  const weakList = studied.filter((c) => input.mastery[c] < WEAK_BELOW);
  const weakWeights: Record<string, number> = weakList.length
    ? Object.fromEntries(weakList.map((c) => [c, WEAK_BELOW - input.mastery[c]]))
    : studied.length
      ? { [studied.reduce((a, b) => (input.mastery[b] < input.mastery[a] ? b : a))]: 1 }
      : {};
  const reviewList = studied
    .filter((c) => input.mastery[c] >= WEAK_BELOW && !input.now.includes(c))
    .sort((a, b) => (input.lastSeen[a] ?? 0) - (input.lastSeen[b] ?? 0));
  const nowList = input.now.filter(has);
  const strong = studied.length ? studied.reduce((a, b) => (input.mastery[b] > input.mastery[a] ? b : a)) : null;

  const fill: Record<Kind, (n: number) => SheetItem[]> = {
    weak: (n) => {
      const out: SheetItem[] = [];
      for (const [c, k] of Object.entries(splitCount(n, weakWeights))) {
        for (let i = 0; i < k; i++) {
          const p = pick(c, levelFor(input.mastery[c]));
          if (p) out.push({ problem: p.id, concept: c, kind: "weak", level: p.level, reason: `숙달도 ${input.mastery[c]}` });
        }
      }
      return out;
    },
    review: (n) => {
      const out: SheetItem[] = [];
      // 오래 안 본 개념부터 한 문제씩 돌아가며.
      for (let round = 0; out.length < n && reviewList.length && round < n; round++) {
        for (const c of reviewList) {
          if (out.length >= n) break;
          const p = pick(c, 2);
          if (!p) continue;
          const days = input.lastSeen[c] ? Math.floor((input.at - input.lastSeen[c]) / DAY) : null;
          out.push({ problem: p.id, concept: c, kind: "review", level: p.level, reason: days !== null && days > 0 ? `${days}일 전에 익힘` : "익힌 개념 다시" });
        }
      }
      return out;
    },
    now: (n) => {
      const out: SheetItem[] = [];
      for (let i = 0; out.length < n && nowList.length && i < n * 2; i++) {
        const c = nowList[i % nowList.length];
        const p = pick(c, levelFor(input.mastery[c]));
        if (p) out.push({ problem: p.id, concept: c, kind: "now", level: p.level, reason: "이번 진도" });
      }
      return out;
    },
    chal: (n) => {
      const out: SheetItem[] = [];
      const order = strong ? [strong, ...studied.filter((c) => c !== strong).sort((a, b) => input.mastery[b] - input.mastery[a])] : nowList;
      // 강한 개념부터 심화 문제만 → 그래도 모자라면 가장 어려운 남은 문제.
      for (const exact of [true, false]) {
        for (const c of order) {
          while (out.length < n) {
            const p = pick(c, 3, exact);
            if (!p) break;
            const m = input.mastery[c];
            out.push({ problem: p.id, concept: c, kind: "chal", level: p.level, reason: m === undefined ? "도전" : p.level === 3 ? `강점(${m}) 심화` : `강점(${m})` });
          }
          if (out.length >= n) return out;
        }
      }
      return out;
    },
  };

  const want = splitCount(count, input.ratio) as Record<Kind, number>;
  const items: Record<Kind, SheetItem[]> = { weak: [], review: [], now: [], chal: [] };
  for (const k of KINDS) items[k] = fill[k](want[k]);
  // 모자란 만큼 다른 몫으로 넘긴다.
  let short = count - KINDS.reduce((sum, k) => sum + items[k].length, 0);
  for (const k of ["now", "weak", "review", "chal"] as Kind[]) {
    if (short <= 0) break;
    const more = fill[k](short);
    items[k].push(...more);
    short -= more.length;
  }
  // 마지막 수단: 아직 안 배운 개념이라도 남은 문제로.
  if (short > 0) {
    for (const p of [...input.pool].sort(() => random() - 0.5)) {
      if (short <= 0) break;
      if (used.has(p.id)) continue;
      used.add(p.id);
      items.now.push({ problem: p.id, concept: p.concept, kind: "now", level: p.level, reason: "추가" });
      short--;
    }
  }
  return { items: KINDS.flatMap((k) => items[k]), short: Math.max(0, short) };
}

/** 비율 정리: 0~100 정수, 합이 0이면 보충형. */
export function cleanRatio(value: unknown): Ratio {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const ratio = Object.fromEntries(KINDS.map((k) => [k, Math.max(0, Math.min(100, Math.round(Number(source[k]) || 0)))])) as Ratio;
  return KINDS.some((k) => ratio[k] > 0) ? ratio : { ...PRESETS.fill };
}
