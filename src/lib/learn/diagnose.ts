/**
 * 학습 진단 — 풀이 기록에서 개념별 숙달도·회차 추이·약점·반 비교를 계산한다. 순수(앱·서버 공용, 테스트 쉬움).
 *
 * 숙달도(0~100): 그 개념의 최근 풀이 20개를 새것일수록 무겁게(0.8배씩) 평균한 값.
 * 한 번 풀이 값: 틀림 0, 맞음은 힌트를 덜 볼수록 높다(힌트 없이 1 · 힌트 1단계 0.85 · 2단계 0.7 · 3단계 0.55 · 해설 보고 0.3).
 * 회차(session): 시험·숙제 한 번(예: "11/15 단원평가"). 회차 순서는 그 회차 첫 풀이 시각.
 */

export type Attempt = {
  problem: string;
  concept: string;
  correct: boolean;
  /** 0 힌트 없음 · 1~3 힌트 단계 · 4 풀이 일부 · 5 전체 해설. 종이 채점은 0. */
  hint: number;
  /** 걸린 시간(ms), 모르면 0. */
  ms: number;
  session: string;
  at: number;
};

export const MASTERY_WINDOW = 20;
const DECAY = 0.8;
const HINT_VALUE = [1, 0.85, 0.7, 0.55, 0.3, 0.3];

export function attemptValue(attempt: Pick<Attempt, "correct" | "hint">): number {
  if (!attempt.correct) return 0;
  return HINT_VALUE[Math.max(0, Math.min(5, Math.round(attempt.hint)))];
}

/** 시각 순서로 된 한 개념의 풀이 → 숙달도. 풀이가 없으면 null. */
export function masteryOf(attempts: Pick<Attempt, "correct" | "hint">[]): number | null {
  const recent = attempts.slice(-MASTERY_WINDOW);
  if (recent.length === 0) return null;
  let sum = 0;
  let weight = 0;
  recent.forEach((attempt, index) => {
    const w = DECAY ** (recent.length - 1 - index);
    sum += attemptValue(attempt) * w;
    weight += w;
  });
  return Math.round((sum / weight) * 100);
}

const byTime = (a: Attempt, b: Attempt) => a.at - b.at;

/** 개념별 지금 숙달도. */
export function masteryByConcept(attempts: Attempt[]): Record<string, number> {
  const groups = new Map<string, Attempt[]>();
  for (const attempt of [...attempts].sort(byTime)) {
    const list = groups.get(attempt.concept) ?? [];
    list.push(attempt);
    groups.set(attempt.concept, list);
  }
  const out: Record<string, number> = {};
  for (const [concept, list] of groups) out[concept] = masteryOf(list) ?? 0;
  return out;
}

/** 회차 이름 → 첫 풀이 시각 순서. */
export function sessionsOf(attempts: Attempt[]): string[] {
  const first = new Map<string, number>();
  for (const attempt of attempts) first.set(attempt.session, Math.min(first.get(attempt.session) ?? Infinity, attempt.at));
  return [...first.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
}

export type ConceptRef = { id: string; name: string; unit: string };

export type StudentReport = {
  sessions: string[];
  /** 개념 → 회차별 숙달도(그 회차까지 쌓인 기록 기준, 그때까지 안 풀었으면 null). */
  grid: Record<string, (number | null)[]>;
  /** 개념 → 지금 숙달도(안 풀었으면 없음). */
  now: Record<string, number>;
  /** 회차별 평균(그때까지 푼 개념들). */
  trend: (number | null)[];
  /** 지금 70 미만, 낮은 것부터. */
  weak: { concept: string; mastery: number; classAvg: number | null }[];
  attempts: number;
  correctRate: number | null;
  sentence: string;
};

export const WEAK_BELOW = 70;

/** 회차마다 그때까지 쌓인 기록으로 개념별 숙달도·평균. */
function bySession(sorted: Attempt[], sessions: string[]): { mastery: Record<string, number>[]; trend: (number | null)[] } {
  const order = new Map(sessions.map((s, i) => [s, i]));
  const mastery: Record<string, number>[] = [];
  const trend: (number | null)[] = [];
  for (let i = 0; i < sessions.length; i++) {
    const m = masteryByConcept(sorted.filter((a) => (order.get(a.session) ?? 0) <= i));
    mastery.push(m);
    const values = Object.values(m);
    trend.push(values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);
  }
  return { mastery, trend };
}

export function studentReport(name: string, concepts: ConceptRef[], attempts: Attempt[], classAvg: Record<string, number>): StudentReport {
  const sorted = [...attempts].sort(byTime);
  const sessions = sessionsOf(sorted);
  const { mastery, trend } = bySession(sorted, sessions);
  const grid: Record<string, (number | null)[]> = {};
  for (const c of concepts) grid[c.id] = mastery.map((m) => m[c.id] ?? null);
  const now = masteryByConcept(sorted);
  const known = new Set(concepts.map((c) => c.id));
  const weak = Object.entries(now)
    .filter(([id, m]) => known.has(id) && m < WEAK_BELOW)
    .sort((a, b) => a[1] - b[1])
    .map(([concept, mastery]) => ({ concept, mastery, classAvg: classAvg[concept] ?? null }));
  const correct = sorted.filter((a) => a.correct).length;
  return {
    sessions,
    grid,
    now,
    trend,
    weak,
    attempts: sorted.length,
    correctRate: sorted.length ? Math.round((correct / sorted.length) * 100) : null,
    sentence: sentenceFor(name, concepts, weak, trend),
  };
}

/** 리포트 첫 줄(상담·학부모 리포트에 그대로 쓰는 문장). */
export function sentenceFor(name: string, concepts: ConceptRef[], weak: StudentReport["weak"], trend: (number | null)[]): string {
  const values = trend.filter((v): v is number => v !== null);
  const move = values.length >= 2 ? values[values.length - 1] - values[0] : 0;
  const moveText = values.length >= 2 ? (move > 0 ? ` 첫 회차보다 평균 ${move}점 올랐어요.` : move < 0 ? ` 첫 회차보다 평균 ${-move}점 내려갔어요.` : "") : "";
  if (values.length === 0) return `${name} 학생은 아직 푼 기록이 없어요.`;
  const top = weak[0];
  if (!top) return `${name} 학생은 푼 개념이 모두 ${WEAK_BELOW}점 이상이에요.${moveText}`;
  const c = concepts.find((x) => x.id === top.concept);
  const label = c ? `${c.unit} '${c.name}'` : "한 개념";
  const gap = top.classAvg !== null && top.classAvg > top.mastery ? `으로 반 평균(${top.classAvg})보다 ${top.classAvg - top.mastery}점 낮아요` : `이에요`;
  return `${name} 학생은 ${label} 숙달도가 ${top.mastery}${gap}. 다음 시험지에 이 개념을 가장 많이 넣어요.${moveText}`;
}

export type ClassReport = {
  /** 학생 → 개념 → 지금 숙달도. */
  rows: { student: string; now: Record<string, number>; attempts: number }[];
  /** 개념 → 반 평균(푼 학생만). */
  avg: Record<string, number>;
};

export function classReport(byStudent: { student: string; attempts: Attempt[] }[]): ClassReport {
  const rows = byStudent.map(({ student, attempts }) => ({ student, now: masteryByConcept(attempts), attempts: attempts.length }));
  const sums = new Map<string, { sum: number; n: number }>();
  for (const row of rows) {
    for (const [concept, m] of Object.entries(row.now)) {
      const s = sums.get(concept) ?? { sum: 0, n: 0 };
      s.sum += m;
      s.n += 1;
      sums.set(concept, s);
    }
  }
  return { rows, avg: Object.fromEntries([...sums].map(([c, s]) => [c, Math.round(s.sum / s.n)])) };
}

export const SESSION_MAX = 40;
/** 회차 이름 정리(비면 오늘 날짜). */
export function cleanSession(value: unknown, now = Date.now()): string {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, SESSION_MAX) : "";
  if (text) return text;
  const d = new Date(now + 9 * 3600 * 1000); // 한국 날짜
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** 학생 카드 한 장(반 화면): 지금 평균, 가장 낮은 개념, 마지막 회차, 첫 회차 대비 변화. */
export type StudentSummary = {
  avg: number | null;
  weakest: { concept: string; mastery: number } | null;
  lastSession: string | null;
  delta: number | null;
  attempts: number;
};

export function summarize(attempts: Attempt[]): StudentSummary {
  const sorted = [...attempts].sort(byTime);
  if (sorted.length === 0) return { avg: null, weakest: null, lastSession: null, delta: null, attempts: 0 };
  const now = masteryByConcept(sorted);
  const entries = Object.entries(now);
  const avg = Math.round(entries.reduce((sum, [, m]) => sum + m, 0) / entries.length);
  const [concept, mastery] = entries.reduce((low, cur) => (cur[1] < low[1] ? cur : low));
  const sessions = sessionsOf(sorted);
  const trend = bySession(sorted, sessions).trend.filter((v): v is number => v !== null);
  return {
    avg,
    weakest: { concept, mastery },
    lastSession: sessions[sessions.length - 1] ?? null,
    delta: trend.length >= 2 ? trend[trend.length - 1] - trend[0] : null,
    attempts: sorted.length,
  };
}
