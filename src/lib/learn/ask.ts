/**
 * 학생 질문(문제 주석) — 학생이 문제나 해설 단계에 질문을 달고, 강사가 모아 보고 "수업에서 다룸"·답장으로 처리한다. 순수.
 *
 * 같은 문제에 달린 질문은 한 묶음(같은 걸 묻는 학생 수가 보인다). 강사는 묶음째로 처리한다.
 */

export const ASK_LIMITS = { text: 300, reply: 500, perDay: 20, keep: 3000 } as const;

export type AskStatus = "open" | "class" | "answered";

export type Ask = {
  id: string;
  student: string;
  problem: string;
  concept: string;
  /** 해설 몇 번째 단계에 단 질문이면 그 번호(0부터), 문제 자체면 null. */
  step: number | null;
  text: string;
  status: AskStatus;
  /** 강사 답(답장) 또는 수업 메모("11/18 수업에서 설명"). */
  reply: string;
  at: number;
  doneAt: number | null;
};

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function cleanAskText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

export type AskGroup = {
  problem: string;
  concept: string;
  asks: Ask[];
  /** 아직 처리 안 한 질문 수. */
  open: number;
  /** 가장 최근 질문 시각(정렬용). */
  last: number;
};

/** 문제별 묶음: 처리 안 한 질문이 많은 묶음부터, 같으면 최근 것부터. */
export function groupAsks(asks: Ask[]): AskGroup[] {
  const map = new Map<string, AskGroup>();
  for (const ask of asks) {
    let group = map.get(ask.problem);
    if (!group) map.set(ask.problem, (group = { problem: ask.problem, concept: ask.concept, asks: [], open: 0, last: 0 }));
    group.asks.push(ask);
    if (ask.status === "open") group.open++;
    group.last = Math.max(group.last, ask.at);
  }
  for (const group of map.values()) group.asks.sort((a, b) => a.at - b.at);
  return [...map.values()].sort((a, b) => b.open - a.open || b.last - a.last);
}

/** 개념별 질문 수(처리 안 한 것) — 반 리포트에 "질문이 많은 개념". */
export function openByConcept(asks: Ask[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ask of asks) if (ask.status === "open") out[ask.concept] = (out[ask.concept] ?? 0) + 1;
  return out;
}
