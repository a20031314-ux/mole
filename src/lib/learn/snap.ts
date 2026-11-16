/**
 * 📷 사진 질문 — 학생이 모르는 문제를 찍으면 AI가 문제·식·그래프를 읽고 단계 힌트를 만든다.
 * 강사는 같은 인식으로 수업 문제를 문제은행에 넣는다. 여기는 순수 함수(요청 글·응답 읽기·정리)만.
 * 서버 호출은 `server/learnAi.ts`, 저장은 `server/learnSnap.ts`.
 */
import { GRAPH_LIMITS, parseGraph } from "./graph.ts";

export const SNAP_LIMITS = {
  /** 사진(JPEG base64) 최대 길이 — 화면에서 긴 변 1600px·품질 0.8로 줄여 보낸다(보통 150~400KB). */
  image: 1_400_000,
  text: 800,
  hint: 200,
  step: 200,
  steps: 8,
  answer: 80,
  question: 300,
  reply: 500,
  perStudentDay: 5,
  perTenantDay: 150,
  keepDays: 30,
  board: 300,
} as const;

export type SnapStatus = "new" | "asked" | "class" | "answered";

/** AI가 읽어 준 문제(강사 문제은행 초안도 같은 모양). */
export type SnapRead = {
  text: string;
  graph: string;
  concept: string; // 문제은행 개념 이름 중 하나, 못 고르면 ""
  level: 1 | 2 | 3;
  hints: string[]; // 정답을 말하지 않는 단계 힌트(최대 3)
  steps: string[]; // 풀이 단계(강사·문제은행용)
  answer: string;
  readable: boolean; // 문제를 읽지 못했으면 false
};

export type Snap = SnapRead & {
  id: string;
  student: string;
  at: number;
  image: string; // data:image/jpeg;base64,…
  opened: number; // 학생이 연 힌트 수
  status: SnapStatus;
  question: string; // 학생이 선생님께 남긴 말
  reply: string;
  doneAt: number | null;
  /** 사진 위 필기(ink.ts 글): 학생 표시 · 강사 답장 필기. 예전 질문은 없음. */
  ink?: string;
  replyInk?: string;
};

/** 학생에게 보이는 것: 정답·풀이는 빼고, 연 힌트만. */
export type SnapView = {
  id: string;
  at: number;
  image: string;
  text: string;
  graph: string;
  concept: string;
  readable: boolean;
  hints: string[];
  hintsTotal: number;
  status: SnapStatus;
  question: string;
  reply: string;
  ink: string;
  replyInk: string;
};

export function snapView(snap: Snap, withImage = true): SnapView {
  return {
    id: snap.id,
    at: snap.at,
    image: withImage ? snap.image : "",
    text: snap.text,
    graph: snap.graph,
    concept: snap.concept,
    readable: snap.readable,
    hints: snap.hints.slice(0, snap.opened),
    hintsTotal: snap.hints.length,
    status: snap.status,
    question: snap.question,
    reply: snap.reply,
    ink: snap.ink ?? "",
    replyInk: snap.replyInk ?? "",
  };
}

const DATA_URL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** 화면이 보낸 사진 → { media, data }. 형식·크기가 아니면 null. */
export function readImage(input: unknown): { media: "image/jpeg" | "image/png" | "image/webp"; data: string; url: string } | null {
  if (typeof input !== "string" || input.length > SNAP_LIMITS.image + 40) return null;
  const m = DATA_URL.exec(input);
  if (!m || m[2].length < 200) return null;
  return { media: `image/${m[1]}` as "image/jpeg", data: m[2], url: input };
}

/** AI에게 주는 지시. 개념 이름은 그 학원 문제은행에서. */
export function snapPrompt(concepts: string[]): string {
  const list = concepts.length ? concepts.slice(0, 120).map((c) => `- ${c}`).join("\n") : "(없음)";
  return [
    "사진 속 수학 문제 하나를 읽어 JSON 하나로만 답한다. 다른 글은 쓰지 않는다.",
    "사진에 문제가 여러 개면 가장 크게·가운데 있는 하나만. 손글씨 풀이 흔적은 무시한다.",
    "",
    "필드:",
    '- "readable": 문제를 읽었으면 true, 문제가 아니거나 읽을 수 없으면 false(나머지는 빈 값)',
    '- "text": 문제 글 그대로(한국어). 수식은 평문으로: x², x³, √x, a/b, ≤, ≥, ×, ÷, π. LaTeX 쓰지 않음. 보기가 있으면 줄마다 ①~⑤',
    '- "graph": 문제에 좌표평면 그래프가 있으면 아래 형식의 여러 줄, 없으면 ""',
    "    범위 x a~b, y c~d / 곡선 y = 식 / 직선 y = 식 / 직선 x = 수 / 점 A(1, 2) / 선분 A B / 점선 P → x축 / 점선 A B / 다각형 A B C / 원 (0, 0) 2 / 색칠 0~3 / 색칠 다각형 A B C / 글자 (1, 1) S / 눈금 없음",
    "    그림에 이름·눈금이 없으면 지어내지 말고 그림에 보이는 것만. 그래프 이름을 감추려면 '곡선 y = 식 : y = f(x)'",
    '- "concept": 아래 개념 목록에서 가장 맞는 이름 하나를 글자 그대로, 맞는 게 없으면 ""',
    '- "level": 1(기본)·2(중간)·3(심화)',
    '- "hints": 정답을 말하지 않는 힌트 3개 — 1: 무엇을 보면 되는지, 2: 쓸 공식·성질, 3: 첫 계산 한 줄(답 직전까지는 가지 않음). 각 한 문장',
    '- "steps": 풀이 단계 2~6개(마지막 단계에 답)',
    '- "answer": 정답(수·식·보기 번호), 모르면 ""',
    "",
    "개념 목록:",
    list,
  ].join("\n");
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const lines = (v: unknown, max: number, each: number) => (Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean).slice(0, max) : []);

/** AI 응답 글 → SnapRead. JSON이 아니면 null. 그래프 줄을 못 읽으면 그래프만 버린다. 개념은 목록에 있을 때만. */
export function parseSnapReply(raw: string, concepts: string[]): SnapRead | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const text = str(data.text, SNAP_LIMITS.text);
  const readable = data.readable !== false && Boolean(text);
  let graph = str(data.graph, GRAPH_LIMITS.text);
  if (graph && (parseGraph(graph).errors.length || !parseGraph(graph).spec)) graph = "";
  const concept = str(data.concept, 60);
  const level = data.level === 1 || data.level === 3 ? data.level : 2;
  return {
    readable,
    text: readable ? text : "",
    graph: readable ? graph : "",
    concept: readable && concepts.includes(concept) ? concept : "",
    level,
    hints: readable ? lines(data.hints, 3, SNAP_LIMITS.hint) : [],
    steps: readable ? lines(data.steps, SNAP_LIMITS.steps, SNAP_LIMITS.step) : [],
    answer: readable ? str(data.answer, SNAP_LIMITS.answer) : "",
  };
}

/** 개념별 사진 질문 수(강사 화면 머리 칩) — 많은 순. */
export function countByConcept(snaps: Pick<Snap, "concept">[]): { concept: string; count: number }[] {
  const map = new Map<string, number>();
  for (const s of snaps) map.set(s.concept, (map.get(s.concept) ?? 0) + 1);
  return [...map.entries()].map(([concept, count]) => ({ concept, count })).sort((a, b) => b.count - a.count || a.concept.localeCompare(b.concept));
}
