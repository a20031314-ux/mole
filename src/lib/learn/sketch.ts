/**
 * ✏️ 손그림 → 문제 그래프(AI) — 강사가 대충 그린 좌표평면 그림(화면 필기 또는 종이 사진)을 그래프 설명 글(graph.ts)로.
 * 여기는 요청 글과 응답 다듬기(순수). 부르는 곳은 server/learnSnap.ts readGraphSketch.
 */
import { GRAPH_LIMITS, parseGraph } from "./graph.ts";

export function sketchPrompt(): string {
  return [
    "사진은 선생님이 손으로 대충 그린 수학 그래프(좌표평면) 그림이다. 이것을 아래 그래프 설명 언어로 옮겨 적는다.",
    "그래프 설명만 쓴다. 다른 말·따옴표·코드 블록 표시는 쓰지 않는다. 한 줄에 하나.",
    "",
    "언어(맨 앞 낱말이 종류):",
    "범위 x -1~5, y -4~4        (그림에 보이는 축 범위, 눈금이 없으면 모양이 다 들어가게)",
    "곡선 y = x² - 4x + 1        직선 y = -x + 1   직선 x = 2",
    "  끝에 [0~3]이면 그 구간만, ': 이름'이면 그래프 옆 이름(': '만 쓰면 이름 없음)",
    "점 A(0, 1) B(3, -2)        이름 없이 점 (1, 2)",
    "선분 A B C                  (점 이름 또는 좌표)",
    "점선 P → x축   점선 P → y축   점선 A B   점선 y = 2",
    "다각형 A B C   원 (0, 0) 2   원 O 2",
    "색칠 0~3        (처음 두 그래프 사이, x 0~3)   색칠 0~3 x축 (첫 그래프와 x축 사이)",
    "색칠 다각형 A B C",
    "글자 (2, 3) 넓이 S",
    "눈금 없음",
    "식: 숫자, x, + - * /, ^ ², 괄호, √, 곱셈 생략(2x).",
    "",
    "규칙:",
    "- 손그림은 정확하지 않다. 꼭짓점·교점·절편·지나는 점은 그림에 적힌 숫자가 있으면 그 숫자, 없으면 가까운 정수나 반 칸으로 맞추고, 그 점들로 식을 정한다(포물선은 꼭짓점과 지나는 점으로).",
    "- 그림에 적힌 글자(점 이름 A, B, P, S 등)는 그대로 쓴다. 쓰인 식이 있으면 그 식을 쓴다.",
    "- 점은 그래프 위에 있게 좌표를 식에 맞춘다(예: x절편이면 y = 0).",
    "- 축 눈금 숫자가 하나도 없으면 마지막 줄에 '눈금 없음'.",
    "- 그래프가 아닌 그림이면 아무것도 쓰지 않는다.",
  ].join("\n");
}

/** 모델 응답 → 쓸 수 있는 줄만 남긴 그래프 글. 못 읽은 줄 수도. 하나도 못 쓰면 graph "". */
export function cleanSketchReply(raw: string): { graph: string; dropped: number } {
  const lines = raw
    .replace(/```[a-z]*\n?/gi, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, GRAPH_LIMITS.lines);
  const bad = new Set(parseGraph(lines.join("\n")).errors.map((e) => e.line - 1));
  let kept = lines.filter((_, i) => !bad.has(i));
  // 줄을 빼면 "색칠 0~3"처럼 앞 줄 번호에 기대는 줄이 틀어질 수 있어 한 번 더 확인
  const again = new Set(parseGraph(kept.join("\n")).errors.map((e) => e.line - 1));
  kept = kept.filter((_, i) => !again.has(i));
  const graph = kept.join("\n");
  return { graph: parseGraph(graph).spec ? graph : "", dropped: lines.length - kept.length };
}
