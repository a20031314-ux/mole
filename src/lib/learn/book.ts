/**
 * 📘 교재 회독 — 학원이 쓰는 종이 교재를 번호로만 등록하고(내용은 저장하지 않음), 학생이 번호마다 맞음·틀림·★다시 볼을 남긴다.
 * 1회독은 전부, 2회독부터는 지난 회독에서 틀린 것과 ★만. 정답표가 있으면 학생이 답을 넣고 저절로 채점.
 * 여기는 순수 함수(정리·회독 계산·정답 사진 요청 글·응답 읽기). 저장은 `server/learnBook.ts`.
 */
import { sameAnswer } from "./rules.ts";

export const BOOK_LIMITS = {
  books: 60,
  title: 60,
  parts: 80,
  partName: 40,
  number: 999,
  perPart: 400,
  total: 3000,
  answer: 40,
  rounds: 9,
  note: 200,
  notes: 400,
} as const;

/** 교재 안 한 묶음(단원·챕터). 문제 번호 from~to, 개념을 이어 두면 진단에 들어간다. */
export type BookPart = { id: string; name: string; from: number; to: number; concept: string };

export type Book = {
  id: string;
  title: string;
  /** 이 교재를 쓰는 반(비면 아무 반에도 안 보임). */
  classIds: string[];
  parts: BookPart[];
  /** 정답표: "<묶음>:<번호>" → 답. 없는 번호는 학생이 직접 맞음·틀림. */
  answers: Record<string, string>;
  at: number;
};

export type Result = "o" | "x";
export type Cell = { r: Result; a?: string; at: number };

/** 틀린 이유(오답노트). 화면 이름은 REASON_NAMES. */
export const REASONS = ["calc", "concept", "read", "time"] as const;
export type Reason = (typeof REASONS)[number];
export const REASON_NAMES: Record<Reason, string> = { calc: "계산 실수", concept: "개념 모름", read: "문제 잘못 읽음", time: "시간 부족" };

/** 번호 메모(오답노트): 한 줄 메모 · 틀린 이유 · 손풀이 필기(ink.ts 글). */
export type Note = { text: string; reason: Reason | ""; ink: string; at: number };

/** 학생 한 명의 그 교재 기록. rounds[0] = 1회독. targets[k] = k+1회독 때 풀 번호(1회독은 [] = 전부). notes = 번호 메모. */
export type Progress = { rounds: Record<string, Cell>[]; targets: string[][]; star: string[]; notes?: Record<string, Note> };

export const emptyProgress = (): Progress => ({ rounds: [{}], targets: [[]], star: [] });
export const itemKey = (part: string, n: number) => `${part}:${n}`;

/** 교재 번호 전부(묶음 순서 → 번호 순서). */
export function itemsOf(book: Pick<Book, "parts">): string[] {
  return book.parts.flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => itemKey(p.id, p.from + i)));
}

export function roundOf(progress: Progress): number {
  return progress.rounds.length;
}

/** 이번 회독에 풀 번호. */
export function targetsOf(book: Pick<Book, "parts">, progress: Progress): string[] {
  const t = progress.targets[progress.rounds.length - 1] ?? [];
  if (t.length === 0) return itemsOf(book);
  const all = new Set(itemsOf(book));
  return t.filter((k) => all.has(k));
}

/** 다시 볼 것: 마지막으로 푼 결과가 틀림이거나 ★. */
export function reviewOf(book: Pick<Book, "parts">, progress: Progress): string[] {
  const star = new Set(progress.star);
  return itemsOf(book).filter((k) => {
    if (star.has(k)) return true;
    for (let i = progress.rounds.length - 1; i >= 0; i--) {
      const cell = progress.rounds[i][k];
      if (cell) return cell.r === "x";
    }
    return false;
  });
}

export type BookSummary = { round: number; done: number; total: number; right: number; review: number };

export function summaryOf(book: Pick<Book, "parts">, progress: Progress): BookSummary {
  const targets = targetsOf(book, progress);
  const now = progress.rounds[progress.rounds.length - 1] ?? {};
  const done = targets.filter((k) => now[k]);
  return { round: roundOf(progress), done: done.length, total: targets.length, right: done.filter((k) => now[k].r === "o").length, review: reviewOf(book, progress).length };
}

/** 다음 회독 시작: 지금 다시 볼 것이 다음 회독 번호. 다시 볼 것이 없으면 전부 다시. */
export function startRound(book: Pick<Book, "parts">, progress: Progress): Progress | null {
  if (progress.rounds.length >= BOOK_LIMITS.rounds) return null;
  const review = reviewOf(book, progress);
  return { ...progress, rounds: [...progress.rounds, {}], targets: [...progress.targets, review] };
}

/** 번호 하나 채점. 정답표에 있으면 답으로(given 필요), 없으면 학생이 고른 맞음·틀림. 맞히면 ★는 그대로 둔다(학생이 끔). */
export function markItem(
  book: Pick<Book, "parts" | "answers">,
  progress: Progress,
  key: string,
  input: { given?: unknown; result?: unknown },
  now: number,
): { ok: true; progress: Progress; cell: Cell } | { ok: false; error: string } {
  if (!itemsOf(book).includes(key)) return { ok: false, error: "NOT_FOUND" };
  const answer = book.answers[key];
  let cell: Cell;
  if (answer) {
    const given = typeof input.given === "string" ? input.given.trim().slice(0, BOOK_LIMITS.answer) : "";
    if (!given) return { ok: false, error: "NO_ANSWER" };
    cell = { r: sameAnswer(given, answer) ? "o" : "x", a: given, at: now };
  } else {
    if (input.result !== "o" && input.result !== "x") return { ok: false, error: "BAD_RESULT" };
    cell = { r: input.result, at: now };
  }
  const rounds = progress.rounds.map((r, i) => (i === progress.rounds.length - 1 ? { ...r, [key]: cell } : r));
  return { ok: true, progress: { ...progress, rounds }, cell };
}

/** 이번 회독에서 그 번호 지우기(잘못 누름). */
export function clearItem(progress: Progress, key: string): Progress {
  const rounds = progress.rounds.map((r, i) => {
    if (i !== progress.rounds.length - 1 || !r[key]) return r;
    const next = { ...r };
    delete next[key];
    return next;
  });
  return { ...progress, rounds };
}

export function toggleStar(progress: Progress, key: string, on: boolean): Progress {
  const star = progress.star.filter((k) => k !== key);
  return { ...progress, star: on ? [...star, key] : star };
}

/** 저장된 기록 다듬기(묶음이 바뀌어 없는 번호는 버림). */
export function cleanProgress(raw: unknown): Progress {
  const p = raw && typeof raw === "object" ? (raw as Partial<Progress>) : {};
  const rounds = Array.isArray(p.rounds) && p.rounds.length ? p.rounds.slice(0, BOOK_LIMITS.rounds) : [{}];
  const targets = Array.isArray(p.targets) ? p.targets.slice(0, rounds.length) : [];
  while (targets.length < rounds.length) targets.push([]);
  const notes = p.notes && typeof p.notes === "object" ? p.notes : undefined;
  return { rounds, targets, star: Array.isArray(p.star) ? p.star.filter((k) => typeof k === "string") : [], ...(notes ? { notes } : {}) };
}

/** 번호 메모 고치기. 메모·이유·필기가 다 비면 그 번호 메모를 지운다. ink는 이미 다듬은 글(cleanInk). */
export function setNote(
  book: Pick<Book, "parts">,
  progress: Progress,
  key: string,
  input: { text?: unknown; reason?: unknown; ink?: string },
  now: number,
): { ok: true; progress: Progress } | { ok: false; error: string } {
  if (!itemsOf(book).includes(key)) return { ok: false, error: "NOT_FOUND" };
  const old = progress.notes?.[key];
  const text = input.text === undefined ? (old?.text ?? "") : typeof input.text === "string" ? input.text.trim().slice(0, BOOK_LIMITS.note) : "";
  const reason: Reason | "" =
    input.reason === undefined ? (old?.reason ?? "") : (REASONS as readonly unknown[]).includes(input.reason) ? (input.reason as Reason) : "";
  const ink = input.ink === undefined ? (old?.ink ?? "") : input.ink;
  const notes = { ...(progress.notes ?? {}) };
  if (!text && !reason && !ink) delete notes[key];
  else {
    if (!old && Object.keys(notes).length >= BOOK_LIMITS.notes) return { ok: false, error: "TOO_MANY" };
    notes[key] = { text, reason, ink, at: now };
  }
  return { ok: true, progress: { ...progress, notes } };
}

/** 틀린 이유별 수(많은 순) — 여러 학생 기록을 넘기면 반 합계. */
export function reasonCounts(progresses: Progress[]): { reason: Reason; count: number }[] {
  const map = new Map<Reason, number>();
  for (const p of progresses) for (const n of Object.values(p.notes ?? {})) if (n.reason) map.set(n.reason, (map.get(n.reason) ?? 0) + 1);
  return REASONS.filter((r) => map.has(r))
    .map((reason) => ({ reason, count: map.get(reason)! }))
    .sort((a, b) => b.count - a.count);
}

// ── 묶음 글로 넣기 ─────────────────────────

/** "이차방정식 1~48" / "1단원, 1-24" 한 줄씩 → 묶음. 번호가 없거나 거꾸로면 그 줄 오류. */
export function parseParts(text: string): { parts: { name: string; from: number; to: number }[]; errors: number[] } {
  const parts: { name: string; from: number; to: number }[] = [];
  const errors: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = /^(.*?)[\s,]*(\d{1,3})\s*[-~–]\s*(\d{1,3})\s*(번)?$/.exec(line);
    if (!m) return errors.push(i + 1);
    const from = Number(m[2]);
    const to = Number(m[3]);
    const name = m[1].replace(/[,:·]+$/, "").trim().slice(0, BOOK_LIMITS.partName);
    if (!name || from < 1 || to < from || to > BOOK_LIMITS.number || to - from + 1 > BOOK_LIMITS.perPart) return errors.push(i + 1);
    parts.push({ name, from, to });
  });
  return { parts, errors };
}

/** 정답표 글 "1 ③ / 2 -2 / 3 x=1" 한 줄씩(또는 "1) ③ 2) 5" 한 줄에 여럿) → 번호 → 답. */
export function parseAnswers(text: string): Record<number, string> {
  const out: Record<number, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const many = [...line.matchAll(/(\d{1,3})\s*[).]\s*(.+?)(?=\s+\d{1,3}\s*[).]|$)/g)];
    if (many.length > 1) {
      for (const m of many) out[Number(m[1])] = m[2].trim().slice(0, BOOK_LIMITS.answer);
      continue;
    }
    const m = /^(\d{1,3})\s*[).:번]?\s+(.+)$/.exec(line);
    if (m) out[Number(m[1])] = m[2].trim().slice(0, BOOK_LIMITS.answer);
  }
  return out;
}

/** 묶음 하나의 정답표 → 글(고치기 칸). */
export function answersText(book: Pick<Book, "answers">, part: BookPart): string {
  const lines: string[] = [];
  for (let n = part.from; n <= part.to; n++) {
    const a = book.answers[itemKey(part.id, n)];
    if (a) lines.push(`${n} ${a}`);
  }
  return lines.join("\n");
}

// ── 정답 사진 읽기(AI) ─────────────────────────

export type AnswerSection = { name: string; answers: { n: number; a: string }[] };

export function answerKeyPrompt(parts: Pick<BookPart, "name" | "from" | "to">[]): string {
  const list = parts.length ? parts.map((p) => `- ${p.name} (${p.from}~${p.to}번)`).join("\n") : "(아직 없음 — 사진에 보이는 제목을 그대로)";
  return [
    "사진은 문제집 뒤쪽의 '빠른 정답' 쪽이다. 보이는 번호와 정답을 JSON 하나로만 답한다. 다른 글은 쓰지 않는다.",
    '모양: {"sections":[{"name":"묶음 이름","answers":[{"n":1,"a":"③"}]}]}',
    "- 단원·챕터 제목이 보이면 그 아래 번호를 그 묶음으로. 아래 묶음 목록에 맞는 이름이 있으면 그 이름을 글자 그대로 쓴다.",
    "- 답은 짧게 그대로: 보기 번호는 ①~⑤, 수·식은 평문(x², √3, 1/2, -2). 서술형·풀이가 긴 답은 \"\"로 둔다.",
    "- 번호를 지어내지 않는다. 흐리거나 잘린 칸은 빼고, 정답 쪽이 아니면 {\"sections\":[]}.",
    "",
    "묶음 목록:",
    list,
  ].join("\n");
}

export function parseAnswerReply(raw: string): AnswerSection[] | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let data: { sections?: unknown };
  try {
    data = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(data?.sections)) return null;
  const out: AnswerSection[] = [];
  for (const s of data.sections.slice(0, BOOK_LIMITS.parts)) {
    if (!s || typeof s !== "object") continue;
    const sec = s as { name?: unknown; answers?: unknown };
    const name = typeof sec.name === "string" ? sec.name.trim().slice(0, BOOK_LIMITS.partName) : "";
    const answers = (Array.isArray(sec.answers) ? sec.answers : [])
      .map((x) => (x && typeof x === "object" ? (x as { n?: unknown; a?: unknown }) : {}))
      .filter((x) => Number.isInteger(x.n) && (x.n as number) >= 1 && (x.n as number) <= BOOK_LIMITS.number && typeof x.a === "string" && x.a.trim())
      .map((x) => ({ n: x.n as number, a: (x.a as string).trim().slice(0, BOOK_LIMITS.answer) }));
    if (answers.length) out.push({ name, answers });
  }
  return out;
}

const loose = (s: string) => s.normalize("NFC").replace(/\s+/g, "").toLowerCase();

/**
 * 읽은 정답 → 묶음에 맞춰 넣기. 이름이 맞는 묶음 → 없으면 번호 범위가 그 묶음 하나에만 들면 그 묶음.
 * 맞는 묶음이 없는 구역은 새 묶음 후보(newParts)로 — 교재에 묶음이 없을 때는 정답 사진 한 장으로 묶음까지 채운다.
 */
export function placeAnswers(
  parts: Pick<BookPart, "id" | "name" | "from" | "to">[],
  sections: AnswerSection[],
): { answers: Record<string, string>; newParts: { name: string; from: number; to: number; answers: Record<number, string> }[]; count: number } {
  const answers: Record<string, string> = {};
  const newParts: { name: string; from: number; to: number; answers: Record<number, string> }[] = [];
  let count = 0;
  for (const sec of sections) {
    const byName = sec.name ? parts.find((p) => loose(p.name) === loose(sec.name)) : undefined;
    const nums = sec.answers.map((x) => x.n);
    const lo = Math.min(...nums);
    const hi = Math.max(...nums);
    const byRange = parts.filter((p) => p.from <= lo && hi <= p.to);
    const part = byName ?? (byRange.length === 1 ? byRange[0] : undefined);
    if (part) {
      for (const x of sec.answers) {
        if (x.n < part.from || x.n > part.to) continue;
        answers[itemKey(part.id, x.n)] = x.a;
        count++;
      }
    } else if (hi - lo + 1 <= BOOK_LIMITS.perPart) {
      newParts.push({ name: sec.name || `${lo}~${hi}번`, from: lo, to: hi, answers: Object.fromEntries(sec.answers.map((x) => [x.n, x.a])) });
      count += sec.answers.length;
    }
  }
  return { answers, newParts, count };
}

/** 번호 이름표 "이차방정식 12번". */
export function itemLabel(book: Pick<Book, "parts">, key: string): string {
  const [part, n] = key.split(":");
  const p = book.parts.find((x) => x.id === part);
  return p ? `${p.name} ${n}번` : `${n}번`;
}

/** 번호 묶어 이름표: ["판별식 26, 29, 32번", "근과 계수 53번"] — 교재 순서. */
export function groupLabels(book: { parts: Pick<BookPart, "id" | "name" | "from" | "to">[] }, keys: string[]): string[] {
  const set = new Set(keys);
  return book.parts
    .map((p) => {
      const nums: number[] = [];
      for (let n = p.from; n <= p.to; n++) if (set.has(itemKey(p.id, n))) nums.push(n);
      return nums.length ? `${p.name} ${nums.join(", ")}번` : "";
    })
    .filter(Boolean);
}

/** 반에서 많이 틀린 번호: 학생마다 다시 볼 것을 모아 센다(많은 순, 같으면 교재 순서). */
export function missedOf(book: Pick<Book, "parts">, progresses: Progress[]): { key: string; count: number }[] {
  const order = new Map(itemsOf(book).map((k, i) => [k, i]));
  const map = new Map<string, number>();
  for (const p of progresses) for (const k of reviewOf(book, p)) map.set(k, (map.get(k) ?? 0) + 1);
  return [...map.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
}

// ── PDF 글자에서 정답 읽기(AI 없음) ─────────────────────────

const LABEL = /^\(?(\d{1,3})[).번]?$/;
const NOISE = /정답|해설|풀이|빠른|answer/i;

/**
 * PDF 한 쪽의 글자 줄(위에서 아래, 줄 안은 왼쪽에서 오른쪽) → 묶음별 번호·답. AI 없이.
 * - 번호로 시작하지 않는 짧은 줄은 묶음 제목("이차부등식"). "빠른 정답"·"해설" 같은 머리는 버린다.
 * - 번호로 시작하는 줄은 "번호 답 번호 답 …" — 답은 더 큰 번호가 나올 때까지(그래서 "x = 1"처럼 띄어 쓴 답도 됨), 보기 번호(①)는 한 칸.
 * - 줄 안 번호가 거꾸로 가면 그 줄은 버린다(표가 아닌 글).
 */
export function parseAnswerLines(lines: string[]): AnswerSection[] {
  const out: AnswerSection[] = [];
  let current: AnswerSection = { name: "", answers: [] };
  const flush = () => {
    if (current.answers.length) out.push(current);
  };
  for (const raw of lines) {
    const tokens = raw.normalize("NFC").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    if (!tokens.length) continue;
    if (!LABEL.test(tokens[0])) {
      const line = tokens.join(" ");
      if (/[가-힣a-zA-Z]/.test(line) && line.length <= BOOK_LIMITS.partName && !NOISE.test(line) && !/\d{1,3}\s*[).번]?\s+\S/.test(line)) {
        flush();
        current = { name: line, answers: [] };
      }
      continue;
    }
    const pairs: { n: number; a: string }[] = [];
    let i = 0;
    let ok = true;
    while (i < tokens.length) {
      const m = LABEL.exec(tokens[i]);
      if (!m) {
        ok = false;
        break;
      }
      const n = Number(m[1]);
      if (pairs.length && n <= pairs[pairs.length - 1].n) {
        ok = false;
        break;
      }
      const answer: string[] = [];
      i++;
      while (i < tokens.length) {
        const next = LABEL.exec(tokens[i]);
        if (answer.length && ((next && Number(next[1]) > n) || /^[①-⑳]$/.test(answer[0]))) break;
        answer.push(tokens[i]);
        i++;
      }
      // 답은 짧다(3칸까지) — 문제 본문 줄("01 다음 부등식을 푸시오 …")을 정답으로 읽지 않게
      if (!answer.length || answer.length > 3 || n < 1 || n > BOOK_LIMITS.number) {
        ok = false;
        break;
      }
      pairs.push({ n, a: answer.join(" ").slice(0, BOOK_LIMITS.answer) });
    }
    // "1. 이차부등식"처럼 번호 붙은 제목은 묶음 제목으로
    if (ok && pairs.length === 1 && /^[가-힣·()\s]{2,}$/.test(pairs[0].a) && pairs[0].a.length <= BOOK_LIMITS.partName) {
      flush();
      current = { name: pairs[0].a, answers: [] };
      continue;
    }
    if (ok) current.answers.push(...pairs);
  }
  flush();
  return out;
}
