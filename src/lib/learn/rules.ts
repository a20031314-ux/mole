/**
 * 학습(학원) 모듈 규칙 — 앱·서버 공용, 순수.
 *
 * 문제은행: 단원 → 개념 → 문제. 문제마다 난이도(1~3), 정답, 보기(객관식이면), 힌트 3단계, 해설 단계.
 * 학원 문제든 언어 데이터(영어앱 단어·문법)든 같은 모양으로 넣는다 — 나중에 언어 데이터를 붙일 때는 ref에 그 열쇠를 적는다.
 * 반·학생: 학생은 계정이 아니라 학원이 만든 명단. 이름 대신 번호·별명을 써도 된다(개인정보를 덜 받게). 입장 코드로 들어온다(M5).
 */

import { parseExpr, parseGraph } from "./graph.ts";
import { sameFunction } from "./graphTool.ts";

export const LEARN_LIMITS = {
  units: 200,
  conceptsPerUnit: 100,
  problems: 20000,
  importRows: 2000,
  name: 60,
  text: 2000,
  answer: 200,
  choice: 200,
  choices: 8,
  hint: 500,
  step: 500,
  steps: 10,
  graph: 2000,
  classes: 100,
  students: 2000,
} as const;

export type Level = 1 | 2 | 3;

export type Concept = { id: string; name: string };
export type Unit = { id: string; name: string; concepts: Concept[] };

export type Problem = {
  id: string;
  unit: string;
  concept: string;
  level: Level;
  text: string;
  answer: string;
  /** 객관식 보기(정답 포함). 비면 단답형. */
  choices: string[];
  /** 힌트 1~3단계(앞에서부터 공개). */
  hints: string[];
  /** 해설 단계(풀이 일부 → 전체). */
  steps: string[];
  /** 출처(학원 교재 이름 등) — 다른 학원에 쓰지 않게 표시용. */
  source: string;
  /** 그래프(글로 적은 그림 설명, `graph.ts`). 없으면 "" 또는 없음(예전 문제). */
  graph?: string;
  /** 연결된 언어 데이터 열쇠(예: "en:w:abandon", "en:g:e2:3"). 없으면 "". */
  ref: string;
  at: number;
};

export type LearnClass = { id: string; name: string };
export type Student = { id: string; name: string; classId: string | null; code: string; at: number };

/** 화면 → 서버로 보내는 문제(아이디·시각 없이). */
export type ProblemInput = Omit<Problem, "id" | "at">;

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/** 한 줄 값: 제어 문자·앞뒤 공백 지우고 길이 자르기. */
export function cleanLine(value: unknown, max: number): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** 여러 줄 값(문제 본문): 줄바꿈은 살린다. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

export function isLevel(value: unknown): value is Level {
  return value === 1 || value === 2 || value === 3;
}

/** "1"·"기본"·"하" → 1, "2"·"중간"·"중" → 2, "3"·"심화"·"상" → 3. 비면 2. 모르면 null. */
export function parseLevel(value: unknown): Level | null {
  const text = cleanLine(value, 10);
  if (!text) return 2;
  if (["1", "기본", "하", "쉬움"].includes(text)) return 1;
  if (["2", "중간", "중", "보통"].includes(text)) return 2;
  if (["3", "심화", "상", "어려움"].includes(text)) return 3;
  return null;
}

/** 이름 비교용(대소문자·공백 무시). */
export const nameKey = (name: string) => name.normalize("NFC").replace(/\s+/g, "").toLowerCase();

/** 문제 하나 검사·정리. 틀리면 오류 코드. */
export function checkProblem(input: Record<string, unknown>): { ok: true; problem: Omit<ProblemInput, "unit" | "concept"> } | { ok: false; error: string } {
  const level = isLevel(input.level) ? input.level : parseLevel(input.level);
  if (!level) return { ok: false, error: "BAD_LEVEL" };
  const text = cleanText(input.text, LEARN_LIMITS.text);
  if (!text) return { ok: false, error: "NO_TEXT" };
  const answer = cleanLine(input.answer, LEARN_LIMITS.answer);
  if (!answer) return { ok: false, error: "NO_ANSWER" };
  const list = (value: unknown, max: number, each: number) =>
    (Array.isArray(value) ? value : []).map((item) => cleanLine(item, each)).filter(Boolean).slice(0, max);
  const choices = [...new Set(list(input.choices, LEARN_LIMITS.choices, LEARN_LIMITS.choice))];
  if (choices.length === 1) return { ok: false, error: "ONE_CHOICE" };
  if (choices.length > 1 && !choices.some((choice) => sameAnswer(choice, answer))) return { ok: false, error: "ANSWER_NOT_IN_CHOICES" };
  const graph = cleanText(input.graph, LEARN_LIMITS.graph);
  if (graph && parseGraph(graph).errors.length) return { ok: false, error: "BAD_GRAPH" };
  return {
    ok: true,
    problem: {
      level,
      text,
      answer,
      choices,
      hints: list(input.hints, 3, LEARN_LIMITS.hint),
      steps: list(input.steps, LEARN_LIMITS.steps, LEARN_LIMITS.step),
      source: cleanLine(input.source, LEARN_LIMITS.name),
      ref: cleanLine(input.ref, 80),
      graph,
    },
  };
}

/** 답 비교: 공백·대소문자·전각 마이너스 무시, 숫자는 값으로, "y = …" 식은 같은 함수인지(그래프로 그려 낸 답·전개한 식도 정답). */
export function sameAnswer(given: string, answer: string): boolean {
  if (/^\s*y\s*=/i.test(given) && /^\s*y\s*=/i.test(answer) && sameFunction(given, answer, parseExpr) === true) return true;
  const norm = (value: string) => value.normalize("NFKC").replace(/[−–—]/g, "-").replace(/\s+/g, "").toLowerCase();
  const a = norm(given);
  const b = norm(answer);
  if (a === b) return true;
  const num = (value: string) => (/^-?\d+(\.\d+)?$/.test(value) ? Number(value) : NaN);
  return !Number.isNaN(num(a)) && num(a) === num(b);
}

// ── 붙여넣기·CSV 가져오기 ─────────────────────────

/** 엑셀에서 복사(탭) 또는 CSV(쉼표). 따옴표 안의 쉼표·줄바꿈·"" 처리. */
export function parseTable(text: string): string[][] {
  const source = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const firstLine = source.split("\n", 1)[0] ?? "";
  const sep = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((value) => value.trim() !== ""));
}

/** 가져오기 칸 이름(한국어·영어). 순서가 아니라 머리줄 이름으로 찾는다. */
const COLUMNS: Record<string, string[]> = {
  unit: ["단원", "unit"],
  concept: ["개념", "concept", "유형"],
  level: ["난이도", "level"],
  text: ["문제", "question", "text"],
  answer: ["정답", "답", "answer"],
  choices: ["보기", "choices", "options"],
  hint1: ["힌트1", "hint1"],
  hint2: ["힌트2", "hint2"],
  hint3: ["힌트3", "hint3"],
  steps: ["해설", "풀이", "steps", "solution"],
  source: ["출처", "source"],
  ref: ["연결", "ref"],
  graph: ["그래프", "graph", "그림"],
};
export const IMPORT_HEADER = ["단원", "개념", "난이도", "문제", "정답", "보기", "힌트1", "힌트2", "힌트3", "해설", "출처", "그래프"];
/** 보기·해설 안에서 칸을 나누는 기호. */
const SPLIT = /\s*\|\s*/;

export type ImportRow = { line: number; unit: string; concept: string; problem: Omit<ProblemInput, "unit" | "concept"> };
export type ImportError = { line: number; error: string };
export type ImportPlan = { rows: ImportRow[]; errors: ImportError[]; newUnits: string[]; newConcepts: string[] };

/** 표 → 넣을 문제·오류. 단원·개념은 이름으로 찾고, 없으면 새로 만들 목록에 넣는다(실제로 만드는 건 저장소). */
export function planImport(text: string, units: Unit[]): ImportPlan {
  const table = parseTable(text);
  const plan: ImportPlan = { rows: [], errors: [], newUnits: [], newConcepts: [] };
  if (table.length === 0) return plan;
  const header = table[0].map((cell) => nameKey(cell));
  const col: Record<string, number> = {};
  for (const [field, names] of Object.entries(COLUMNS)) {
    const at = header.findIndex((cell) => names.some((name) => nameKey(name) === cell));
    if (at >= 0) col[field] = at;
  }
  for (const need of ["unit", "concept", "text", "answer"]) {
    if (col[need] === undefined) {
      plan.errors.push({ line: 1, error: `NO_COLUMN:${need}` });
    }
  }
  if (plan.errors.length) return plan;
  const body = table.slice(1);
  if (body.length > LEARN_LIMITS.importRows) {
    plan.errors.push({ line: LEARN_LIMITS.importRows + 2, error: "TOO_MANY_ROWS" });
  }
  const knownUnits = new Map(units.map((unit) => [nameKey(unit.name), unit]));
  const seenUnit = new Set<string>();
  const seenConcept = new Set<string>();
  body.slice(0, LEARN_LIMITS.importRows).forEach((cells, index) => {
    const line = index + 2;
    const get = (field: string) => (col[field] === undefined ? "" : (cells[col[field]] ?? ""));
    const unit = cleanLine(get("unit"), LEARN_LIMITS.name);
    const concept = cleanLine(get("concept"), LEARN_LIMITS.name);
    if (!unit) return plan.errors.push({ line, error: "NO_UNIT" });
    if (!concept) return plan.errors.push({ line, error: "NO_CONCEPT" });
    const checked = checkProblem({
      level: get("level"),
      text: get("text"),
      answer: get("answer"),
      choices: get("choices") ? get("choices").split(SPLIT) : [],
      hints: [get("hint1"), get("hint2"), get("hint3")],
      steps: get("steps") ? get("steps").split(SPLIT) : [],
      source: get("source"),
      ref: get("ref"),
      graph: get("graph"),
    });
    if (!checked.ok) return plan.errors.push({ line, error: checked.error });
    const known = knownUnits.get(nameKey(unit));
    if (!known && !seenUnit.has(nameKey(unit))) {
      seenUnit.add(nameKey(unit));
      plan.newUnits.push(unit);
    }
    const conceptKey = `${nameKey(unit)}/${nameKey(concept)}`;
    const conceptKnown = known?.concepts.some((c) => nameKey(c.name) === nameKey(concept));
    if (!conceptKnown && !seenConcept.has(conceptKey)) {
      seenConcept.add(conceptKey);
      plan.newConcepts.push(`${unit} > ${concept}`);
    }
    plan.rows.push({ line, unit, concept, problem: checked.problem });
  });
  return plan;
}

/** 양식 파일(머리줄 + 예시 한 줄). */
export function importTemplate(): string {
  const example = ["2단원 일차함수", "기울기", "기본", "두 점 (1, 2), (3, 6)을 지나는 직선의 기울기를 구하시오.", "2", "", "기울기 = y의 증가량 ÷ x의 증가량", "x의 증가량: 3 − 1 = 2", "y의 증가량: 6 − 2 = 4", "기울기 = (6 − 2) ÷ (3 − 1) | = 4 ÷ 2 | = 2", "자체 교재", "범위 x -1~5, y -1~7\n직선 y = 2x\n점 A(1, 2) B(3, 6)"];
  const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);
  return "﻿" + [IMPORT_HEADER, example].map((row) => row.map(quote).join(",")).join("\n") + "\n";
}

// ── 학생 입장 코드 ─────────────────────────

/** 헷갈리는 글자(0·O·1·I·L) 뺀 6자리. */
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function makeCode(random: (n: number) => Uint8Array): string {
  const bytes = random(6);
  let code = "";
  for (const byte of bytes) code += CODE_CHARS[byte % CODE_CHARS.length];
  return code;
}
export const isCode = (value: unknown): value is string => typeof value === "string" && /^[A-HJ-NP-Z2-9]{6}$/.test(value);

/** 명단 붙여넣기: 줄마다 "이름" 또는 "이름, 반"(탭도 됨). */
export function parseRoster(text: string): { name: string; className: string }[] {
  return parseTable(text)
    .map((cells) => ({ name: cleanLine(cells[0], LEARN_LIMITS.name), className: cleanLine(cells[1] ?? "", LEARN_LIMITS.name) }))
    .filter((row) => row.name && !["이름", "name"].includes(nameKey(row.name)));
}

// ── 화면으로 가는 모양 ─────────────────────────

export type LearnOutline = {
  units: (Unit & { counts: Record<string, number> })[];
  classes: LearnClass[];
  students: Student[];
  problemCount: number;
};
