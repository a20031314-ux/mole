/**
 * 학생이 앱에서 직접 풀기(M4·M5) — 힌트·해설 공개 규칙, 진행 상태, 풀이 기록 값. 순수(앱·서버 공용).
 *
 * 공개 설정(학원마다 하나, 관리자 '학습 → 풀이'):
 *   hints  "now"     힌트를 바로 열 수 있다
 *          "tried"   한 번 틀린 뒤에 열 수 있다
 *          "teacher" 강사가 그 시험지에 힌트를 허용했을 때만(시험지마다 hintsOpen)
 *   steps  "after"   다 푼 뒤(맞혔거나 기회를 다 썼을 때) 해설 단계를 하나씩 연다
 *          "off"     학생 화면에서 해설을 보여 주지 않는다(정답만)
 *   mask   해설 속 숫자를 가려 두고, 누르면 보인다(스스로 계산해 보게)
 *   tries  한 문제에 답을 낼 수 있는 횟수(1 또는 2)
 *
 * 정답·힌트·해설은 서버에만 있고, 학생 화면에는 연 만큼만 보낸다.
 * 풀이 기록(Attempt.hint): 본 힌트 단계(0~3) + 다시 풀어서 맞혔으면 1, 해설을 본 뒤 맞힌 것은 없다(다 푼 뒤에만 열리므로).
 */

export type HintRule = "now" | "tried" | "teacher";
export type StepRule = "after" | "off";
export type RevealSettings = { hints: HintRule; steps: StepRule; mask: boolean; tries: 1 | 2 };

export const DEFAULT_REVEAL: RevealSettings = { hints: "now", steps: "after", mask: true, tries: 2 };

export function cleanReveal(input: unknown): RevealSettings {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  return {
    hints: raw.hints === "tried" || raw.hints === "teacher" || raw.hints === "now" ? raw.hints : DEFAULT_REVEAL.hints,
    steps: raw.steps === "off" || raw.steps === "after" ? raw.steps : DEFAULT_REVEAL.steps,
    mask: typeof raw.mask === "boolean" ? raw.mask : DEFAULT_REVEAL.mask,
    tries: raw.tries === 1 || raw.tries === 2 ? raw.tries : DEFAULT_REVEAL.tries,
  };
}

/** 한 문제의 진행 상태(학생 × 시험지 × 문제). */
export type ItemState = {
  /** 연 힌트 수. */
  hints: number;
  /** 낸 답 수. */
  tries: number;
  /** 낸 답(최근 것 마지막). */
  given: string[];
  done: boolean;
  correct: boolean;
};

export const EMPTY_ITEM: ItemState = { hints: 0, tries: 0, given: [], done: false, correct: false };

/** 지금 다음 힌트를 열 수 있나. total = 그 문제 힌트 수. */
export function canHint(rule: RevealSettings, item: ItemState, total: number, sheetHintsOpen: boolean): boolean {
  if (item.done || item.hints >= total) return false;
  if (rule.hints === "teacher") return sheetHintsOpen;
  if (rule.hints === "tried") return item.tries >= 1;
  return true;
}

/** 답 하나를 반영한 다음 상태. */
export function afterAnswer(rule: RevealSettings, item: ItemState, given: string, correct: boolean): ItemState {
  const tries = item.tries + 1;
  const done = correct || tries >= rule.tries;
  return { ...item, tries, given: [...item.given, given].slice(-rule.tries), done, correct };
}

/** 다 푼 문제 → 풀이 기록의 힌트 값(diagnose.ts HINT_VALUE 자리). */
export function hintValue(item: ItemState): number {
  return Math.min(5, Math.min(3, item.hints) + (item.correct && item.tries > 1 ? 1 : 0));
}

/** 해설 숫자 가리기: 글을 숫자 덩어리와 나머지로 나눈다(숫자 = 1,234 · 3.5 · 2/3 · -4). */
export function maskParts(text: string): { text: string; num: boolean }[] {
  const out: { text: string; num: boolean }[] = [];
  // 마이너스는 앞이 글자·숫자·닫는 괄호가 아닐 때만 숫자에 붙인다("8-3"은 8과 3).
  const pattern = /(?:(?<![\p{L}\p{N})\]])-)?\d+(?:[.,]\d+)*(?:\/\d+)?/gu;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push({ text: text.slice(last, at), num: false });
    out.push({ text: match[0], num: true });
    last = at + match[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), num: false });
  return out;
}

/** 시험지 한 장 진행 요약. */
export function sheetProgress(itemIds: string[], states: Record<string, ItemState>): { done: number; correct: number; total: number } {
  let done = 0;
  let correct = 0;
  for (const id of itemIds) {
    const s = states[id];
    if (s?.done) {
      done++;
      if (s.correct) correct++;
    }
  }
  return { done, correct, total: itemIds.length };
}
