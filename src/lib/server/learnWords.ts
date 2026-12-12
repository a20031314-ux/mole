import { kvDelete, kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { cleanLine, nameKey } from "../learn/rules.ts";
import { cleanSession } from "../learn/diagnose.ts";
import type { SheetItem } from "../learn/compose.ts";
import { EN_FORMS, EN_WORDS } from "../learn/data/enWords.ts";
import {
  WORD_LIMITS,
  WORD_TYPE_NAMES,
  WORD_TYPES,
  bankUnitName,
  fillWord,
  makeDict,
  parseWordLine,
  parseWordList,
  pickTest,
  summarizeBook,
  typesFor,
  wordKey,
  wordProblem,
  wrongWords,
  type Dict,
  type ParsedWords,
  type Pick as TestPick,
  type PickWord,
  type WordBook,
  type WordBookSummary,
  type WordEntry,
  type WordType,
  type WordUnit,
} from "../learn/words.ts";
import {
  ensureBankUnit,
  learnId,
  pruneBankUnit,
  putSheets,
  readAttempts,
  readClasses,
  readProblem,
  readStudents,
  removeProblem,
  saveProblem,
  type LearnResult,
  type Sheet,
} from "./learnStore.ts";

/**
 * 📗 단어장 저장소(학습 모듈, 가게별).
 *
 *   learn:v1:wordbooks      WordBookSummary[] (목록 화면용, 작게)
 *   learn:v1:wb:<단어장>    WordBook(단원별 단어·뜻·예문·만든 문제 아이디)
 *
 * 시험 문제는 문제은행의 보통 문제(단원 "📗 <제목>", 개념 = 단원 이름)로, 시험에 처음 낼 때 만든다(단어장 전체를 미리 만들지 않음).
 * 시험지도 보통 시험지(learnStore putSheets) — 학생 화면·인쇄·채점·진단·리포트가 그대로 쓴다.
 * 단어를 지우거나 뜻을 고치면 그 단어로 만든 문제도 지우거나 고친다(풀이 기록은 남음).
 */

const LIST = "learn:v1:wordbooks";
const bookKey = (id: string) => `learn:v1:wb:${id}`;
const isId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{12}$/.test(value);

const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });

let dictCache: Dict | null = null;
const dict = () => (dictCache ??= makeDict(EN_WORDS, EN_FORMS));

/** 단어 열쇠로 정한 시드(같은 단어·유형이면 같은 보기 순서). */
const hashSeed = (text: string) => [...text].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7);

export async function readWordBooks(): Promise<WordBookSummary[]> {
  const list = (await kvGetJson<WordBookSummary[]>(LIST)) ?? [];
  const classes = new Set((await readClasses()).map((c) => c.id));
  return list.map((b) => ({ ...b, classIds: b.classIds.filter((id) => classes.has(id)) }));
}

export async function readWordBook(id: unknown): Promise<WordBook | null> {
  return isId(id) ? kvGetJson<WordBook>(bookKey(id)) : null;
}

/** 붙여넣기 미리 보기: 단원 나누기 + 뜻(빈 것)·예문 채우기. 저장 안 함. */
export function previewWords(text: unknown): { units: { name: string; words: WordEntry[] }[]; errors: ParsedWords["errors"] } {
  const parsed = parseWordList(text);
  return { units: parsed.units.map((u) => ({ name: u.name, words: u.words.map((w) => fillWord(dict(), w)) })), errors: parsed.errors };
}

/** 영→한 보기 후보: 같은 단어장의 다른 뜻, 모자라면 단어 데이터의 뜻. */
function othersFor(book: Pick<WordBook, "units">, entry: WordEntry): string[] {
  const own = [...new Set(book.units.flatMap((u) => u.words.map((w) => w.m)).filter((m) => m && m !== entry.m))];
  if (own.length >= 6) return own;
  const extra: string[] = [];
  const rows = [...dict().rows.values()].filter((r) => r.m);
  let at = Math.abs(hashSeed(entry.w)) % rows.length;
  while (extra.length < 12) {
    const m = rows[at % rows.length].m;
    if (m !== entry.m && !own.includes(m)) extra.push(m);
    at += 97;
  }
  return [...own, ...extra];
}

const sameEntry = (a: WordEntry, b: WordEntry) => a.m === b.m && (a.ex?.text ?? "") === (b.ex?.text ?? "") && (a.ex?.blank ?? "") === (b.ex?.blank ?? "");

type WordBookInput = { id?: unknown; title?: unknown; classIds?: unknown; units?: unknown };

/** 새로 넣거나(id 없음) 고치기. 단원 = { id?, name, words: [{ w, m }] }, 뜻이 비면 단어 데이터에서 채움. */
export async function saveWordBook(input: unknown, now = Date.now()): Promise<LearnResult<WordBook>> {
  const raw = (input && typeof input === "object" ? input : {}) as WordBookInput;
  const title = cleanLine(raw.title, WORD_LIMITS.title);
  if (!title) return fail("NO_TITLE");
  const before = raw.id === undefined ? null : await readWordBook(raw.id);
  if (raw.id !== undefined && !before) return fail("NOT_FOUND");
  const list = (await kvGetJson<WordBookSummary[]>(LIST)) ?? [];
  if (!before && list.length >= WORD_LIMITS.books) return fail("TOO_MANY");
  if (list.some((b) => b.id !== before?.id && nameKey(b.title) === nameKey(title))) return fail("SAME_NAME");
  const classIds = new Set((await readClasses()).map((c) => c.id));

  // 단원·단어 정리
  const unitsIn = (Array.isArray(raw.units) ? raw.units : []).slice(0, WORD_LIMITS.units + 1);
  if (unitsIn.length > WORD_LIMITS.units) return fail("TOO_MANY_UNITS");
  const draft: { id: string | null; name: string; words: { w: string; m: string }[] }[] = [];
  let total = 0;
  for (const [i, value] of unitsIn.entries()) {
    const u = (value && typeof value === "object" ? value : {}) as { id?: unknown; name?: unknown; words?: unknown };
    const name = cleanLine(u.name, WORD_LIMITS.unitName) || String(i + 1);
    if (draft.some((d) => nameKey(d.name) === nameKey(name))) return fail("SAME_UNIT");
    const words: { w: string; m: string }[] = [];
    for (const item of (Array.isArray(u.words) ? u.words : []).slice(0, WORD_LIMITS.perUnit)) {
      const one = (item && typeof item === "object" ? item : {}) as { w?: unknown; m?: unknown };
      const parsed = parseWordLine(`${typeof one.w === "string" ? one.w : ""}\t${cleanLine(one.m, WORD_LIMITS.meaning)}`);
      if (!parsed || words.some((x) => wordKey(x.w) === wordKey(parsed.w))) continue;
      words.push(parsed);
    }
    if (words.length === 0) continue;
    total += words.length;
    draft.push({ id: isId(u.id) && before?.units.some((b) => b.id === u.id) ? u.id : null, name, words });
  }
  if (draft.length === 0) return fail("NO_WORDS");
  if (total > WORD_LIMITS.words) return fail("TOO_MANY_WORDS");

  const bank = await ensureBankUnit(
    before?.unit ?? null,
    bankUnitName(title),
    draft.map((d) => ({ id: before?.units.find((b) => b.id === d.id)?.concept ?? null, name: d.name })),
  );
  if (!bank.ok) return fail(bank.error === "SAME_NAME" ? "SAME_NAME" : bank.error);

  const units: WordUnit[] = draft.map((d, i) => {
    const old = before?.units.find((b) => b.id === d.id);
    return {
      id: d.id ?? learnId(),
      name: d.name,
      concept: bank.value.concepts[i],
      words: d.words.map((w) => {
        const entry = fillWord(dict(), w);
        const prev = old?.words.find((x) => wordKey(x.w) === wordKey(w.w));
        return prev?.q ? { ...entry, q: { ...prev.q } } : entry;
      }),
    };
  });
  const book: WordBook = {
    id: before?.id ?? learnId(),
    title,
    classIds: [...new Set((Array.isArray(raw.classIds) ? raw.classIds : []).filter((id): id is string => typeof id === "string" && classIds.has(id)))],
    unit: bank.value.unit,
    units,
    at: before?.at ?? now,
  };

  // 없어진 단어의 문제는 지우고, 뜻·예문이 바뀐 단어의 문제는 다시 만든다(아이디 그대로 — 지난 풀이 기록과 이어짐).
  if (before) {
    for (const oldUnit of before.units) {
      const newUnit = units.find((u) => u.id === oldUnit.id);
      for (const oldWord of oldUnit.words) {
        if (!oldWord.q) continue;
        const kept = newUnit?.words.find((w) => wordKey(w.w) === wordKey(oldWord.w));
        if (!kept) {
          for (const pid of Object.values(oldWord.q)) if (pid) await removeProblem(pid);
          continue;
        }
        if (sameEntry(kept, oldWord) && before.title === title) continue;
        for (const type of WORD_TYPES) {
          const pid = kept.q?.[type];
          if (!pid) continue;
          const problem = wordProblem(type, kept, othersFor(book, kept), title, hashSeed(`${kept.w}|${type}`));
          if (!problem) {
            await removeProblem(pid);
            delete kept.q![type];
            continue;
          }
          const saved = await saveProblem({ ...problem, id: pid, unit: book.unit, concept: newUnit!.concept });
          if (!saved.ok && saved.error === "NOT_FOUND") delete kept.q![type];
        }
      }
    }
    await pruneBankUnit(book.unit, units.map((u) => u.concept));
  }

  await kvSetJson(bookKey(book.id), book);
  const summary = summarizeBook(book);
  await kvSetJson(LIST, before ? list.map((b) => (b.id === book.id ? summary : b)) : [...list, summary]);
  return done(book);
}

/** 단어장 지우기: 그 단어로 만든 문제·문제은행 단원도 지운다(학생 풀이 기록은 남음). */
export async function removeWordBook(id: unknown): Promise<LearnResult<true>> {
  const book = await readWordBook(id);
  if (!book) return fail("NOT_FOUND");
  for (const unit of book.units) for (const word of unit.words) for (const pid of Object.values(word.q ?? {})) if (pid) await removeProblem(pid);
  await pruneBankUnit(book.unit);
  await kvDelete([bookKey(book.id)]);
  const list = (await kvGetJson<WordBookSummary[]>(LIST)) ?? [];
  await kvSetJson(
    LIST,
    list.filter((b) => b.id !== book.id),
  );
  return done(true);
}

export type WordTestInput = {
  book?: unknown;
  /** 단원 아이디들(비면 전부). */
  units?: unknown;
  types?: unknown;
  count?: unknown;
  /** 반 아이디 또는 "none"(반 없는 학생). */
  classId?: unknown;
  /** "common" 반 공통 한 장 · "each" 학생마다 섞어서 · "wrong" 학생마다 틀린 단어만. */
  mode?: unknown;
  title?: unknown;
  seed?: unknown;
};

/** 단어 시험지 만들기 → 보통 시험지(학생 화면 "오늘 할 것"·인쇄·채점 그대로). skipped = 틀린 단어가 없어 건너뛴 학생 수. */
export async function makeWordTests(input: WordTestInput, now = Date.now()): Promise<LearnResult<{ sheets: Sheet[]; skipped: number }>> {
  const book = await readWordBook(input.book);
  if (!book) return fail("NOT_FOUND");
  const mode = input.mode === "each" || input.mode === "wrong" ? input.mode : "common";
  const types = WORD_TYPES.filter((t) => Array.isArray(input.types) && input.types.includes(t));
  if (types.length === 0) return fail("NO_TYPES");
  const count = Math.max(1, Math.min(WORD_LIMITS.testMax, Math.round(Number(input.count) || 20)));
  const wantUnits = Array.isArray(input.units) ? input.units.filter((id): id is string => typeof id === "string") : [];
  const units = wantUnits.length ? book.units.filter((u) => wantUnits.includes(u.id)) : book.units;
  if (units.length === 0) return fail("NO_UNITS");

  const classes = await readClasses();
  const classId = input.classId === "none" ? null : classes.some((c) => c.id === input.classId) ? (input.classId as string) : undefined;
  if (classId === undefined) return fail("NO_CLASS");
  const students = (await readStudents()).filter((s) => s.classId === classId);
  if (students.length === 0) return fail("NO_STUDENTS");

  const entryOf = new Map<string, { unit: WordUnit; word: WordEntry }>();
  const pickWords: PickWord[] = [];
  for (const unit of units)
    for (const word of unit.words) {
      const key = `${unit.id}|${wordKey(word.w)}`;
      entryOf.set(key, { unit, word });
      pickWords.push({ key, unit: unit.id, types: typesFor(word) });
    }
  const baseSeed = Number.isInteger(input.seed) ? (input.seed as number) : now % 2_147_483_647;

  // 누구에게 무엇을
  const plans: { student: string | null; picks: TestPick[]; wrong: boolean }[] = [];
  let skipped = 0;
  if (mode === "common") {
    plans.push({ student: null, picks: pickTest(pickWords, types, count, baseSeed), wrong: false });
  } else if (mode === "each") {
    students.forEach((s, i) => plans.push({ student: s.id, picks: pickTest(pickWords, types, count, baseSeed + i * 7919), wrong: false }));
  } else {
    const problemWord = new Map<string, string>();
    for (const [key, { word }] of entryOf) for (const pid of Object.values(word.q ?? {})) if (pid) problemWord.set(pid, key);
    for (const [i, s] of students.entries()) {
      const wrong = wrongWords(await readAttempts(s.id), problemWord);
      const picks = pickTest(
        pickWords.filter((w) => wrong.has(w.key)),
        types,
        count,
        baseSeed + i * 7919,
      );
      if (picks.length === 0) skipped++;
      else plans.push({ student: s.id, picks, wrong: true });
    }
    if (plans.length === 0) return fail("NO_WRONG");
  }
  if (plans.every((p) => p.picks.length === 0)) return fail("NO_WORDS");

  // 문제은행에서 강사가 지운 문제는 잊고 다시 만든다
  let changed = false;
  const used = new Set(plans.flatMap((p) => p.picks.map((pick) => entryOf.get(pick.key)!.word.q?.[pick.type]).filter((id): id is string => !!id)));
  for (const pid of used) {
    if (await readProblem(pid)) continue;
    for (const { word } of entryOf.values())
      for (const type of WORD_TYPES)
        if (word.q?.[type] === pid) {
          delete word.q[type];
          changed = true;
        }
  }

  // 처음 내는 단어·유형은 문제은행에 문제를 만든다
  for (const plan of plans)
    for (const pick of plan.picks) {
      const { unit, word } = entryOf.get(pick.key)!;
      if (word.q?.[pick.type]) continue;
      const problem = wordProblem(pick.type, word, othersFor(book, word), book.title, hashSeed(`${word.w}|${pick.type}`));
      if (!problem) continue;
      const saved = await saveProblem({ ...problem, unit: book.unit, concept: unit.concept }, now);
      if (!saved.ok) {
        if (changed) await kvSetJson(bookKey(book.id), book);
        return fail(saved.error);
      }
      word.q = { ...word.q, [pick.type]: saved.value.id };
      changed = true;
    }
  if (changed) await kvSetJson(bookKey(book.id), book);

  const date = cleanSession("", now);
  const unitLabel = units.length === book.units.length && units.length > 1 ? "전체" : units.length > 3 ? `${units[0].name}~${units[units.length - 1].name}` : units.map((u) => u.name).join("·");
  const given = cleanLine(input.title, 60);
  const title = given ? cleanSession(given, now) : `${book.title} ${mode === "wrong" ? "틀린 단어" : unitLabel} ${date}`;
  const batch = learnId();
  const sheets: Sheet[] = plans.map((plan) => {
    const items: SheetItem[] = [];
    for (const pick of plan.picks) {
      const { unit, word } = entryOf.get(pick.key)!;
      const problem = word.q?.[pick.type];
      if (!problem) continue;
      items.push({
        problem,
        concept: unit.concept,
        kind: plan.wrong ? "weak" : "now",
        level: pick.type === "ek" ? 1 : pick.type === "ke" ? 2 : 3,
        reason: plan.wrong ? `지난번에 틀림 · ${WORD_TYPE_NAMES[pick.type]}` : `${unit.name} · ${WORD_TYPE_NAMES[pick.type]}`,
      });
    }
    return {
      id: learnId(),
      title,
      student: plan.student,
      classId,
      batch,
      ratio: plan.wrong ? { weak: 100, review: 0, now: 0, chal: 0 } : { weak: 0, review: 0, now: 100, chal: 0 },
      now: [...new Set(items.map((i) => i.concept))],
      items,
      short: 0,
      at: now,
    };
  });
  await putSheets(sheets);
  return done({ sheets, skipped });
}

export type { WordType };
