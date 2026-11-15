/**
 * 기록(측정) 모듈 규칙 — 앱·서버 공용, 순수.
 *
 * 종목(항목): 이름 · 단위 · 좋은 방향(클수록 / 작을수록) · 소수 자리. 체대입시 실기(제자리멀리뛰기 cm, 10m 왕복 초…),
 * 유소년 체력 측정, 태권도 승급 항목, 헬스장 체성분(체지방률 %)까지 같은 모양.
 * 기록: 학생 × 종목 × 회차(이름 = "11/15", "3차" 등) 값 하나. 같은 학생·종목·회차는 바꿔 씀.
 * 기준표: 종목마다 "이 값이면 몇 점" 줄들(체대입시 대학 배점표, 승급 기준). 학생마다 목표 기준표 하나.
 * 반·학생 명단은 학습 모듈과 같은 것(learnStore)을 쓴다.
 */

export const RECORD_LIMITS = {
  events: 40,
  standards: 30,
  rows: 40,
  name: 40,
  unit: 12,
  note: 300,
  marks: 3000,
} as const;

export type Better = "up" | "down";
export type RecordEvent = { id: string; name: string; unit: string; better: Better; digits: 0 | 1 | 2 };
export type Mark = { event: string; session: string; value: number; at: number };
/** 기준표 한 줄: 이 값에 닿으면 이 점수(좋은 방향 기준). */
export type StandardRow = { value: number; points: number };
export type Standard = { id: string; name: string; rows: Record<string, StandardRow[]> };

const CONTROL = /[\u0000-\u001f\u007f]/g;
export const cleanText = (value: unknown, max: number) => (typeof value === "string" ? value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 입력 칸 글 → 숫자(쉼표·공백 허용). 비면 null, 숫자가 아니면 NaN. */
export function parseValue(text: unknown): number | null {
  if (typeof text === "number") return Number.isFinite(text) ? text : NaN;
  if (typeof text !== "string") return null;
  const clean = text.replace(/[,\s]/g, "");
  if (!clean) return null;
  if (!/^-?\d+(\.\d+)?$/.test(clean)) return NaN;
  return Number(clean);
}

export function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function formatValue(value: number | null | undefined, event: Pick<RecordEvent, "digits" | "unit">, withUnit = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const text = value.toFixed(event.digits);
  return withUnit && event.unit ? `${text}${event.unit}` : text;
}

/** a가 b보다 좋은가(같으면 false). */
export const better = (event: Pick<RecordEvent, "better">, a: number, b: number) => (event.better === "up" ? a > b : a < b);

/** 변화량을 "좋아진 만큼"으로(좋아지면 +). */
export const gain = (event: Pick<RecordEvent, "better">, from: number, to: number) => (event.better === "up" ? to - from : from - to);

export function checkEvent(input: Record<string, unknown>): { ok: true; value: Omit<RecordEvent, "id"> } | { ok: false; error: string } {
  const name = cleanText(input.name, RECORD_LIMITS.name);
  if (!name) return { ok: false, error: "NO_NAME" };
  const unit = cleanText(input.unit, RECORD_LIMITS.unit);
  const betterDir: Better = input.better === "down" ? "down" : "up";
  const digits = input.digits === 1 || input.digits === 2 ? input.digits : 0;
  return { ok: true, value: { name, unit, better: betterDir, digits } };
}

/** 기준표 줄 글("값 점수" 줄마다) ↔ 줄. 좋은 쪽부터 정렬. */
export function parseRows(text: unknown, event: Pick<RecordEvent, "better">): StandardRow[] {
  if (typeof text !== "string") return [];
  const rows: StandardRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/[\s,\t]+/).filter(Boolean);
    if (parts.length < 2) continue;
    const value = parseValue(parts[0]);
    const points = parseValue(parts[1]);
    if (value === null || points === null || Number.isNaN(value) || Number.isNaN(points)) continue;
    rows.push({ value, points });
    if (rows.length >= RECORD_LIMITS.rows) break;
  }
  return sortRows(rows, event);
}

export const sortRows = (rows: StandardRow[], event: Pick<RecordEvent, "better">) => [...rows].sort((a, b) => (event.better === "up" ? b.value - a.value : a.value - b.value));

export const rowsText = (rows: StandardRow[] | undefined) => (rows ?? []).map((r) => `${r.value} ${r.points}`).join("\n");

/** 값 → 점수(닿은 줄 중 가장 높은 점수, 하나도 못 닿으면 0). */
export function pointsFor(rows: StandardRow[] | undefined, event: Pick<RecordEvent, "better">, value: number | null): number {
  if (!rows?.length || value === null) return 0;
  let best = 0;
  for (const row of rows) if ((event.better === "up" ? value >= row.value : value <= row.value) && row.points > best) best = row.points;
  return best;
}

export const maxPoints = (rows: StandardRow[] | undefined) => (rows ?? []).reduce((m, r) => Math.max(m, r.points), 0);

/** 만점이 되는 가장 쉬운 값(목표 점선). 그 종목 줄이 없으면 null. */
export function goalValue(standard: Standard, event: RecordEvent): number | null {
  const rows = standard.rows[event.id];
  if (!rows?.length) return null;
  const top = maxPoints(rows);
  return sortRows(rows, event).filter((r) => r.points === top).at(-1)?.value ?? null;
}

// ── 한 학생 ─────────────────────────

/** 회차 순서 = 그 회차가 처음 들어온 시각 순. */
export function sessionsOf(marks: Mark[]): string[] {
  const first = new Map<string, number>();
  for (const mark of marks) first.set(mark.session, Math.min(first.get(mark.session) ?? Infinity, mark.at));
  return [...first.entries()].sort((a, b) => a[1] - b[1]).map(([name]) => name);
}

export type EventSummary = {
  event: string;
  /** 회차별 값(그 회차에 안 쟀으면 null). sessions와 같은 순서. */
  series: (number | null)[];
  first: number | null;
  latest: number | null;
  best: number | null;
  /** 첫 기록 → 지금, 좋아진 만큼(+면 좋아짐). 기록이 하나면 null. */
  change: number | null;
};

export function summarizeEvents(events: RecordEvent[], marks: Mark[], sessions = sessionsOf(marks)): EventSummary[] {
  return events.map((event) => {
    const series = sessions.map((session) => marks.find((m) => m.event === event.id && m.session === session)?.value ?? null);
    const values = series.filter((v): v is number => v !== null);
    const first = values[0] ?? null;
    const latest = values.at(-1) ?? null;
    const best = values.reduce<number | null>((b, v) => (b === null || better(event, v, b) ? v : b), null);
    return { event: event.id, series, first, latest, best, change: values.length > 1 ? roundTo(gain(event, first!, latest!), event.digits) : null };
  });
}

export type EventScore = {
  event: string;
  value: number | null;
  points: number;
  max: number;
  /** 다음 점수 줄: 그 값까지 얼마나(좋은 방향으로) 남았는지. 이미 만점이면 null. */
  next: { value: number; points: number; gap: number } | null;
};
export type ScoreCard = { standard: string; total: number; max: number; events: EventScore[]; focus: string[] };

/**
 * 목표 기준표로 지금 기록(종목별 최근 값)을 점수로. 집중 종목 = 잃은 점수가 크고 다음 줄까지 가까운 종목 2개.
 * 가까움은 그 종목 기준표 폭(첫 줄~끝 줄) 대비 남은 거리로 잰다(단위가 달라도 비교되게).
 */
export function scoreCard(standard: Standard, events: RecordEvent[], summaries: EventSummary[]): ScoreCard {
  const scored: EventScore[] = [];
  for (const event of events) {
    const rows = standard.rows[event.id];
    if (!rows?.length) continue;
    const value = summaries.find((s) => s.event === event.id)?.latest ?? null;
    const points = pointsFor(rows, event, value);
    const max = maxPoints(rows);
    const sorted = sortRows(rows, event);
    // 지금보다 점수가 높은 줄 중 가장 가까운 것(좋은 쪽에서 먼 것부터 정렬돼 있으니 뒤에서부터).
    const ahead = sorted.filter((r) => r.points > points);
    const target = ahead.at(-1) ?? null;
    const next = target ? { value: target.value, points: target.points, gap: value === null ? NaN : roundTo(Math.abs(target.value - value), event.digits) } : null;
    scored.push({ event: event.id, value, points, max, next });
  }
  const spread = (id: string) => {
    const rows = standard.rows[id] ?? [];
    const values = rows.map((r) => r.value);
    return Math.max(1e-9, Math.max(...values) - Math.min(...values));
  };
  const focus = scored
    .filter((s) => s.points < s.max && s.next)
    .sort((a, b) => b.max - b.points - (a.max - a.points) || (a.next!.gap || 0) / spread(a.event) - (b.next!.gap || 0) / spread(b.event))
    .slice(0, 2)
    .map((s) => s.event);
  return {
    standard: standard.id,
    total: roundTo(scored.reduce((sum, s) => sum + s.points, 0), 2),
    max: roundTo(scored.reduce((sum, s) => sum + s.max, 0), 2),
    events: scored,
    focus,
  };
}

/** 받침에 따라 조사(이/가, 은/는). 한글이 아니면 뒤 것. */
export function josa(word: string, withBatchim: string, without: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return word + without;
  return word + (code % 28 ? withBatchim : without);
}

/** 리포트 첫 문장(상담·학부모 링크에 그대로). */
export function recordSentence(name: string, events: RecordEvent[], summaries: EventSummary[], card: ScoreCard | null, standardName = ""): string {
  const byId = new Map(events.map((e) => [e.id, e]));
  const measured = summaries.filter((s) => s.latest !== null);
  if (measured.length === 0) return `${name} 학생은 아직 기록이 없어요.`;
  const parts: string[] = [];
  const grown = summaries
    .filter((s) => s.change !== null && s.change > 0)
    .map((s) => ({ s, rate: s.change! / Math.max(1e-9, Math.abs(s.first ?? 1)) }))
    .sort((a, b) => b.rate - a.rate)[0];
  if (grown) {
    const event = byId.get(grown.s.event)!;
    parts.push(`${josa(event.name, "이", "가")} 첫 기록보다 ${formatValue(grown.s.change, event)} 좋아졌어요`);
  }
  if (card) {
    parts.push(`${standardName ? standardName + " " : ""}기준 ${card.total}/${card.max}점`);
    if (card.focus.length) parts.push(`다음은 ${card.focus.map((id) => byId.get(id)?.name).filter(Boolean).join("·")}에 집중해요`);
  }
  return `${name} 학생은 ${parts.join(", ") || `${measured.length}개 종목을 쟀어요`}.`;
}

// ── 반 ─────────────────────────

export type StudentRecordCard = {
  id: string;
  name: string;
  latestSession: string | null;
  sessions: number;
  /** 가장 많이 좋아진 종목(비율). */
  top: { event: string; change: number } | null;
  /** 목표 기준표 점수. */
  score: { standard: string; total: number; max: number } | null;
};

/** 반 평균(종목별 최근 값 평균). */
export function classAverages(events: RecordEvent[], summaries: EventSummary[][]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const event of events) {
    const values = summaries.map((list) => list.find((s) => s.event === event.id)?.latest ?? null).filter((v): v is number => v !== null);
    out[event.id] = values.length ? roundTo(values.reduce((a, b) => a + b, 0) / values.length, event.digits) : null;
  }
  return out;
}

export function topChange(events: RecordEvent[], summaries: EventSummary[]): { event: string; change: number } | null {
  let best: { event: string; change: number; rate: number } | null = null;
  for (const s of summaries) {
    if (s.change === null || s.change <= 0) continue;
    const rate = s.change / Math.max(1e-9, Math.abs(s.first ?? 1));
    if (!best || rate > best.rate) best = { event: s.event, change: s.change, rate };
  }
  return best && events.some((e) => e.id === best.event) ? { event: best.event, change: best.change } : null;
}
