/**
 * 📗 단어(영어 단어 시험) 규칙 — 앱·서버 공용, 순수.
 *
 * 학원 단어장(교재 단어)을 붙여넣으면 → 단원(Day·Unit)별 단어 목록. 뜻이 비면 영어앱 단어 데이터(`data/enWords.ts`, 서버만 읽음)에서 채우고,
 * 예문(빈칸 문제용)도 기본형으로 찾아 붙인다. 시험 문제는 단어마다 세 가지:
 *   ek   영 → 한 객관식(보기 = 같은 단어장의 다른 뜻)
 *   ke   한 → 영 쓰기(첫 글자·글자 수 힌트)
 *   fill 예문 빈칸 쓰기(예문이 있는 단어만)
 * 문제는 문제은행의 보통 문제로 만든다(단원 "📗 <단어장>", 개념 = Day) — 학생 화면·인쇄·채점·진단·리포트를 그대로 쓴다.
 */

import { cleanLine, nameKey, sameAnswer, type Level, type ProblemInput } from "./rules.ts";

export const WORD_LIMITS = {
  books: 50,
  title: 50,
  units: 100,
  unitName: 40,
  words: 2000,
  perUnit: 300,
  word: 60,
  meaning: 80,
  pasteLines: 3000,
  testMax: 40,
} as const;

export type WordType = "ek" | "ke" | "fill";
export const WORD_TYPES: WordType[] = ["ek", "ke", "fill"];
export const WORD_TYPE_NAMES: Record<WordType, string> = { ek: "영 → 한", ke: "한 → 영", fill: "예문 빈칸" };

export type WordExample = { text: string; ko: string; blank: string };
export type WordEntry = {
  w: string;
  /** 뜻(비면 영→한·한→영 문제를 못 만든다). */
  m: string;
  ex?: WordExample;
  /** 이미 만든 문제(유형 → 문제은행 문제 아이디). */
  q?: Partial<Record<WordType, string>>;
};
export type WordUnit = { id: string; name: string; concept: string; words: WordEntry[] };
export type WordBook = {
  id: string;
  title: string;
  classIds: string[];
  /** 문제은행 단원 아이디("📗 <제목>"). */
  unit: string;
  units: WordUnit[];
  at: number;
};
export type WordBookSummary = {
  id: string;
  title: string;
  classIds: string[];
  units: { id: string; name: string; count: number; noMeaning: number }[];
  count: number;
  at: number;
};

export const summarizeBook = (book: WordBook): WordBookSummary => ({
  id: book.id,
  title: book.title,
  classIds: book.classIds,
  units: book.units.map((u) => ({ id: u.id, name: u.name, count: u.words.length, noMeaning: u.words.filter((w) => !w.m).length })),
  count: book.units.reduce((n, u) => n + u.words.length, 0),
  at: book.at,
});

/** 문제은행 단원 이름. */
export const bankUnitName = (title: string) => `📗 ${title}`.slice(0, 60);

/** 단어 비교 열쇠(대소문자·공백 무시). */
export const wordKey = (word: string) => word.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

// ── 붙여넣기 ─────────────────────────

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const WORD_SHAPE = /^[A-Za-z](?:[A-Za-z'’ .\-]*[A-Za-z.])?$/;

/** 단원 제목 줄인가: "# Day 1" · "[Unit 3]" · "Day 1" · "Unit 3 Food" · "1일차" · "3강". 아니면 null. */
export function unitHeading(line: string): string | null {
  const text = line.trim();
  const m = /^#+\s*(.+)$/.exec(text) ?? /^\[(.+)\]$/.exec(text);
  if (m) return cleanLine(m[1], WORD_LIMITS.unitName) || null;
  // "1일차" · "제3강" · "2과 Food"(뒤는 띄어 쓴 이름만 — "1 과일"·"10 강하다"는 단어 줄)
  if (/^(제\s*)?\d+\s*(일차|강|과|단원|주차|회차?|챕터)(\s+.*)?$/.test(text)) return cleanLine(text, WORD_LIMITS.unitName);
  if (/^(day|unit|lesson|chapter|week|part|step|section|test)\s*[-.#]?\s*\d+\b[^\t,]*$/i.test(text)) return cleanLine(text, WORD_LIMITS.unitName);
  return null;
}

/** 단어 줄 하나 → { w, m }. "abandon 포기하다" · "abandon\t포기하다" · "1. abandon - 포기하다" · "abandon"(뜻은 데이터에서). 못 읽으면 null. */
export function parseWordLine(line: string): { w: string; m: string } | null {
  let text = line.replace(/ /g, " ").trim();
  if (!text) return null;
  let cells = text.includes("\t") ? text.split("\t").map((c) => c.trim()).filter(Boolean) : null;
  if (cells && cells.length > 1 && /^\d+[.)]?$/.test(cells[0])) cells = cells.slice(1);
  let w: string;
  let m: string;
  if (cells && cells.length > 1) {
    w = cells[0];
    m = cells.slice(1).join(", ");
  } else {
    text = (cells?.[0] ?? text).replace(/^\d+\s*[.)]\s*/, "").replace(/^\d+\s+(?=[A-Za-z])/, "");
    const at = text.search(HANGUL);
    if (at >= 0) {
      w = text.slice(0, at);
      m = text.slice(at);
    } else {
      const split = /^(.+?)\s*(?:[,:=|]|\s[-–—]\s)\s*(.+)$/.exec(text);
      w = split && !WORD_SHAPE.test(text) ? split[1] : text;
      m = split && !WORD_SHAPE.test(text) ? split[2] : "";
    }
  }
  w = w
    .replace(/\s*\((?:n|v|adj|adv|prep|conj|pron|int|명|동|형|부)\.?\)\s*$/i, "")
    .replace(/[\s,:;=|/\-–—]+$/, "")
    .replace(/’/g, "'")
    .trim();
  if (!WORD_SHAPE.test(w) || w.length > WORD_LIMITS.word) return null;
  m = cleanLine(m.replace(/^[\s,:;=|/\-–—]+/, ""), WORD_LIMITS.meaning);
  return { w: w.replace(/\s+/g, " "), m };
}

export type ParsedWords = { units: { name: string; words: { w: string; m: string }[] }[]; errors: { line: number; text: string }[] };

/** 단어장 붙여넣기: 제목 줄로 단원을 나누고(첫 제목 전 단어는 단원 "1"), 단원 안 같은 단어는 하나만. */
export function parseWordList(text: unknown): ParsedWords {
  const lines = (typeof text === "string" ? text : "").replace(/\r\n?/g, "\n").split("\n").slice(0, WORD_LIMITS.pasteLines);
  const units: ParsedWords["units"] = [];
  const errors: ParsedWords["errors"] = [];
  let current: ParsedWords["units"][number] | null = null;
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const heading = unitHeading(raw);
    if (heading) {
      current = units.find((u) => nameKey(u.name) === nameKey(heading)) ?? null;
      if (!current) {
        current = { name: heading, words: [] };
        units.push(current);
      }
      return;
    }
    const word = parseWordLine(raw);
    if (!word) {
      errors.push({ line: i + 1, text: raw.trim().slice(0, 80) });
      return;
    }
    if (!current) {
      current = { name: "1", words: [] };
      units.push(current);
    }
    const unit: ParsedWords["units"][number] = current;
    const have = unit.words.find((x) => wordKey(x.w) === wordKey(word.w));
    if (have) {
      if (!have.m && word.m) have.m = word.m;
      return;
    }
    if (unit.words.length < WORD_LIMITS.perUnit) unit.words.push(word);
  });
  return { units: units.filter((u) => u.words.length > 0), errors };
}

// ── 단어 데이터(뜻·예문) ─────────────────────────

export type DictRow = { w: string; pos: string; m: string; ex?: WordExample };
export type Dict = { rows: Map<string, DictRow>; forms: Map<string, string> };

/** enWords.ts 글 → 찾기 표. */
export function makeDict(wordsText: string, formsText: string): Dict {
  const rows = new Map<string, DictRow>();
  for (const line of wordsText.split("\n")) {
    const [w, pos = "", m = "", text = "", ko = "", blank = ""] = line.split("\t");
    if (!w) continue;
    rows.set(wordKey(w), { w, pos, m, ...(text && blank ? { ex: { text, ko, blank } } : {}) });
  }
  const forms = new Map<string, string>();
  for (const line of formsText.split("\n")) {
    const [form, base] = line.split("\t");
    if (form && base) forms.set(form, base);
  }
  return { rows, forms };
}

/** 기본형 후보(그대로 → 불규칙 → 규칙 -s·-es·-ies·-ed·-ied·-ing·겹자음). 데이터에 있는 첫 것. */
export function lookupWord(dict: Dict, word: string): DictRow | null {
  const w = wordKey(word);
  const tries = [w, dict.forms.get(w) ?? ""];
  if (/^[a-z]+$/.test(w)) {
    if (w.endsWith("ies")) tries.push(w.slice(0, -3) + "y");
    if (w.endsWith("es")) tries.push(w.slice(0, -2));
    if (w.endsWith("s")) tries.push(w.slice(0, -1));
    if (w.endsWith("ied")) tries.push(w.slice(0, -3) + "y");
    if (w.endsWith("ed")) tries.push(w.slice(0, -2), w.slice(0, -1), w.slice(0, -3));
    if (w.endsWith("ing")) tries.push(w.slice(0, -3), w.slice(0, -3) + "e", w.slice(0, -4));
  }
  for (const t of tries) {
    if (!t) continue;
    const row = dict.rows.get(t);
    if (row) return row;
  }
  return null;
}

/** 예문에 빈칸 조각이 단어로 들어 있나(빈칸 문제를 만들 수 있나). */
export const usableExample = (ex: WordExample | undefined): ex is WordExample =>
  !!ex && !!ex.blank && new RegExp(`(^|[^A-Za-z])${escapeRe(ex.blank)}([^A-Za-z]|$)`).test(ex.text);

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 단어 하나에 뜻(비었으면)·예문 붙이기. 여러 낱말(구)은 데이터에서 찾지 않는다. */
export function fillWord(dict: Dict, input: { w: string; m: string }): WordEntry {
  const row = /\s/.test(input.w.trim()) ? null : lookupWord(dict, input.w);
  // 넣은 단어가 활용형이면(went → go) 기본형의 뜻·예문을 붙이지 않는다 — "가다 → went"나 "go" 빈칸이 되면 채점이 어긋남. 뜻은 강사가.
  const same = row !== null && wordKey(row.w) === wordKey(input.w);
  const m = input.m || (same ? row.m : "");
  const ex = same && usableExample(row.ex) ? row.ex : undefined;
  return { w: input.w, m, ...(ex ? { ex } : {}) };
}

/** 문제를 만들 수 있는 유형. */
export function typesFor(entry: WordEntry): WordType[] {
  const out: WordType[] = [];
  if (entry.m) out.push("ek", "ke");
  if (usableExample(entry.ex)) out.push("fill");
  return out;
}

// ── 문제 만들기 ─────────────────────────

/** 같은 시드면 같은 순서(시험지 섞기·보기 섞기). */
export function seeded(seed: number) {
  let s = (Math.abs(Math.floor(seed)) % 2_147_483_646) + 1;
  return () => {
    s = (s * 48_271) % 2_147_483_647;
    return (s - 1) / 2_147_483_646;
  };
}

export function shuffle<T>(list: readonly T[], rand: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const firstLetter = (word: string) => word.replace(/[^A-Za-z]/g, "").charAt(0).toLowerCase();
const letterCount = (word: string) => word.replace(/[^A-Za-z]/g, "").length;

/** 예문에서 빈칸 조각 하나를 밑줄로. */
export function blankOut(ex: WordExample): string {
  return ex.text.replace(new RegExp(`(^|[^A-Za-z])${escapeRe(ex.blank)}(?=[^A-Za-z]|$)`), `$1${"_".repeat(Math.max(5, Math.min(10, ex.blank.length + 2)))}`);
}

/**
 * 문제 하나(문제은행 모양, 단원·개념 빼고). 만들 수 없으면 null.
 * others = 보기로 쓸 다른 뜻들(같은 단어장 먼저). 영→한 보기는 정답 + 다른 뜻 3개(모자라면 있는 만큼, 하나도 없으면 null).
 */
export function wordProblem(
  type: WordType,
  entry: WordEntry,
  others: readonly string[],
  source: string,
  seed: number,
): Omit<ProblemInput, "unit" | "concept"> | null {
  const { w, m } = entry;
  const ex = usableExample(entry.ex) ? entry.ex : undefined;
  const exLine = ex ? [`${ex.text}${ex.ko ? `\n${ex.ko}` : ""}`] : [];
  const base = { source: source.slice(0, 200), ref: `en:w:${wordKey(w)}`, graph: "" };
  if (type === "ek") {
    if (!m) return null;
    const rand = seeded(seed);
    const pool: string[] = [];
    for (const other of shuffle(others, rand)) {
      if (pool.length >= 3) break;
      if (!other || sameAnswer(other, m) || pool.some((p) => sameAnswer(p, other))) continue;
      pool.push(other);
    }
    if (pool.length === 0) return null;
    return {
      ...base,
      level: 1 as Level,
      text: `다음 단어의 뜻은?\n\n${w}`,
      answer: m,
      choices: shuffle([m, ...pool], rand),
      hints: ex ? [blankOut(ex).replace(/_+/, w)] : [],
      steps: [`${w} = ${m}`, ...exLine],
    };
  }
  if (type === "ke") {
    if (!m) return null;
    return {
      ...base,
      level: 2 as Level,
      text: `뜻에 맞는 영어 단어를 쓰세요.\n\n${m}`,
      answer: w,
      choices: [],
      hints: [`첫 글자: ${firstLetter(w)}`, `글자 수: ${letterCount(w)}`],
      steps: [`${m} = ${w}`, ...exLine],
    };
  }
  if (!ex) return null;
  return {
    ...base,
    level: 3 as Level,
    text: `빈칸에 알맞은 단어를 쓰세요.\n\n${blankOut(ex)}${ex.ko ? `\n${ex.ko}` : ""}`,
    answer: ex.blank,
    choices: [],
    hints: [m ? `뜻: ${m}` : `기본형: ${w}`, `첫 글자: ${firstLetter(ex.blank)}`],
    steps: [ex.text, ...(wordKey(ex.blank) !== wordKey(w) ? [`기본형: ${w}`] : [])],
  };
}

// ── 출제 고르기 ─────────────────────────

export type PickWord = { key: string; unit: string; types: WordType[] };
export type Pick = { key: string; unit: string; type: WordType };

/**
 * 시험에 낼 단어·유형 고르기: 단어마다 한 문제, 많으면 count개를 고루 뽑고(시드), 유형은 고른 유형을 돌아가며
 * (그 단어가 못 만드는 유형이면 다음 유형). 고른 유형을 하나도 못 만드는 단어는 뺀다.
 */
export function pickTest(words: readonly PickWord[], types: readonly WordType[], count: number, seed: number): Pick[] {
  const want = WORD_TYPES.filter((t) => types.includes(t));
  if (want.length === 0) return [];
  const rand = seeded(seed);
  const usable = words.filter((w) => w.types.some((t) => want.includes(t)));
  const chosen = usable.length > count ? shuffle(usable, rand).slice(0, count) : shuffle(usable, rand);
  const start = Math.floor(rand() * want.length);
  return chosen.map((w, i) => {
    for (let k = 0; k < want.length; k++) {
      const type = want[(start + i + k) % want.length];
      if (w.types.includes(type)) return { key: w.key, unit: w.unit, type };
    }
    return { key: w.key, unit: w.unit, type: w.types.find((t) => want.includes(t))! };
  });
}

/**
 * 틀린 단어: 그 단어의 문제(유형 상관없이) 중 가장 최근 풀이가 틀림인 단어.
 * attempts는 시각 순(오래된 것부터), problemWord = 문제 아이디 → 단어 열쇠.
 */
export function wrongWords(attempts: readonly { problem: string; correct: boolean; at: number }[], problemWord: ReadonlyMap<string, string>): Set<string> {
  const last = new Map<string, { correct: boolean; at: number }>();
  for (const a of attempts) {
    const key = problemWord.get(a.problem);
    if (!key) continue;
    const before = last.get(key);
    if (!before || a.at >= before.at) last.set(key, { correct: a.correct, at: a.at });
  }
  return new Set([...last].filter(([, v]) => !v.correct).map(([k]) => k));
}
