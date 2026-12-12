"use client";

import { useEffect, useMemo, useState } from "react";
import { learnApi, type Sheet, type WordPreview, type WordTestRequest } from "@/lib/learn/client";
import { nameKey, type LearnOutline } from "@/lib/learn/rules";
import { WORD_TYPE_NAMES, WORD_TYPES, typesFor, type WordBook, type WordBookSummary, type WordEntry, type WordType } from "@/lib/learn/words";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { Section } from "./parts";
import { BatchView, SheetView } from "./LearnSheets";

/**
 * 관리자 '학습 → 📗 단어': 학원 단어장(교재 단어)을 붙여넣어 등록 — 단원(Day·Unit) 제목 줄로 나누고, 빈 뜻·예문은 영어 단어 데이터에서 채움.
 * 시험지 만들기: 단원·유형(영→한 객관식, 한→영 쓰기, 예문 빈칸)·문항 수·반·방식(반 공통 / 학생마다 / 틀린 단어만) → 보통 시험지
 * (학생 화면 "오늘 할 것"·인쇄·채점·진단 그대로).
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;
type DraftUnit = { id?: string; name: string; words: WordEntry[] };
type Draft = { id?: string; title: string; classIds: string[]; text: string; units: DraftUnit[] | null };

const box = inputClass.replace("px-4 py-3", "px-3 py-2");

/** 단어장 → 붙여넣기 글(고칠 때 처음 글). */
const textOf = (units: { name: string; words: { w: string; m: string }[] }[]) =>
  units.map((u) => [`# ${u.name}`, ...u.words.map((w) => (w.m ? `${w.w}\t${w.m}` : w.w))].join("\n")).join("\n\n");

export function WordsView({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
  const [books, setBooks] = useState<WordBookSummary[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [testing, setTesting] = useState<WordBookSummary | null>(null);
  const load = async () => setBooks((await learnApi.wordBooks()).books);
  useEffect(() => {
    learnApi.wordBooks().then(
      (r) => setBooks(r.books),
      () => setBooks([]),
    );
  }, []);
  const className = (id: string) => outline.classes.find((c) => c.id === id)?.name ?? "";

  if (!books) return <p className="text-muted">…</p>;
  if (editing) return <WordForm initial={editing} outline={outline} busy={busy} run={run} onDone={async () => { setEditing(null); await load(); }} />;
  if (testing) return <WordTest book={testing} outline={outline} busy={busy} run={run} onBack={() => setTesting(null)} />;
  return (
    <div className="space-y-3">
      <Button className="h-10" onClick={() => setEditing({ title: "", classIds: [], text: "", units: null })}>
        + 단어장
      </Button>
      {books.length === 0 ? (
        <p className="text-muted">단어장 없음</p>
      ) : (
        <ul className="space-y-2">
          {books.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line p-4">
              <div className="min-w-0 flex-1">
                <b className="text-[16px]">📗 {b.title}</b>
                <p className="text-[13px] text-muted">
                  {[b.classIds.map(className).filter(Boolean).join(", ") || "반 없음", `단원 ${b.units.length}`, `단어 ${b.count}`].join(" · ")}
                  {b.units.some((u) => u.noMeaning > 0) && <span className="text-rose"> · 뜻 없음 {b.units.reduce((n, u) => n + u.noMeaning, 0)}</span>}
                </p>
              </div>
              <Button className="h-10" onClick={() => setTesting(b)}>
                시험지 만들기
              </Button>
              <Button
                tone="quiet"
                className="h-10"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const { book } = await learnApi.wordBook(b.id);
                    setEditing({ id: book.id, title: book.title, classIds: book.classIds, text: textOf(book.units), units: book.units });
                  })
                }
              >
                고치기
              </Button>
              <Button
                tone="danger"
                className="h-10"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`"${b.title}" 단어장과 이 단어로 만든 문제를 지울까요? 학생 풀이 기록은 남아요.`)) void run(() => learnApi.removeWordBook(b.id), load);
                }}
              >
                지우기
              </Button>
            </li>
          ))}
        </ul>
      )}
      <a className="inline-block text-[12px] text-muted underline" href="/credits/en-words.txt" target="_blank" rel="noopener">
        단어 데이터 출처
      </a>
    </div>
  );
}

// ── 단어장 등록·고치기 ─────────────────────────

function WordForm({ initial, outline, busy, run, onDone }: { initial: Draft; outline: LearnOutline; busy: boolean; run: Run; onDone: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<WordPreview["errors"]>([]);
  const [error, setError] = useState<unknown>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const total = draft.units?.reduce((n, u) => n + u.words.length, 0) ?? 0;
  const missing = draft.units?.reduce((n, u) => n + u.words.filter((w) => !w.m).length, 0) ?? 0;

  async function readText() {
    setError(null);
    try {
      const preview = await learnApi.previewWords(draft.text);
      // 같은 이름의 단원은 예전 아이디를 이어 받는다(만든 문제·풀이 기록과 이어지게).
      const old = initial.units ?? [];
      set({ units: preview.units.map((u) => ({ ...u, id: old.find((o) => nameKey(o.name) === nameKey(u.name))?.id })) });
      setErrors(preview.errors);
    } catch (caught) {
      setError(caught);
    }
  }

  const setMeaning = (ui: number, wi: number, m: string) =>
    set({ units: draft.units!.map((u, i) => (i !== ui ? u : { ...u, words: u.words.map((w, j) => (j !== wi ? w : { ...w, m })) })) });

  return (
    <div className="space-y-4">
      <Field label="단어장 이름">
        <input className={box} value={draft.title} maxLength={50} onChange={(e) => set({ title: e.target.value })} placeholder="워드마스터 중등 고난도" />
      </Field>
      <Field label="쓰는 반">
        <div className="flex flex-wrap gap-2">
          {outline.classes.map((c) => (
            <Chip key={c.id} on={draft.classIds.includes(c.id)} onClick={() => set({ classIds: draft.classIds.includes(c.id) ? draft.classIds.filter((x) => x !== c.id) : [...draft.classIds, c.id] })}>
              {c.name}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="단어">
        <textarea
          className={`${box} min-h-[220px] font-mono text-[14px]`}
          value={draft.text}
          onChange={(e) => set({ text: e.target.value, units: null })}
          placeholder={"# Day 1\nabandon 포기하다\nability\n\n# Day 2\naccept 받아들이다"}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button tone="quiet" className="h-10" disabled={busy || !draft.text.trim()} onClick={() => void readText()}>
          단어 읽기
        </Button>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => void onDone()}>
          취소
        </Button>
      </div>
      <ErrorLine error={error} />
      {errors.length > 0 && (
        <p className="text-[13px] text-rose">
          못 읽은 줄 {errors.length}: {errors.slice(0, 5).map((e) => `${e.line}번 "${e.text}"`).join(", ")}
          {errors.length > 5 ? " …" : ""}
        </p>
      )}
      {draft.units && (
        <Section title={`단원 ${draft.units.length} · 단어 ${total}${missing ? ` · 뜻 없음 ${missing}` : ""}`}>
          {draft.units.map((u, ui) => (
            <div key={`${u.name}-${ui}`} className="space-y-1">
              <h3 className="text-[15px] font-semibold">{u.name}</h3>
              <table className="w-full text-[14px]">
                <tbody className="divide-y divide-line">
                  {u.words.map((w, wi) => (
                    <tr key={`${w.w}-${wi}`}>
                      <td className="w-[28%] py-1 pr-2 font-mono">{w.w}</td>
                      <td className="w-[32%] py-1 pr-2">
                        <input
                          aria-label={`${w.w} 뜻`}
                          className={`${box} py-1 ${w.m ? "" : "border-rose/60"}`}
                          value={w.m}
                          maxLength={80}
                          onChange={(e) => setMeaning(ui, wi, e.target.value)}
                          placeholder="뜻"
                        />
                      </td>
                      <td className="py-1 text-[13px] text-muted">{w.ex?.text ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <Button
            className="h-10"
            disabled={busy || !draft.title.trim() || total === 0}
            onClick={() =>
              run(
                () =>
                  learnApi.saveWordBook({
                    id: draft.id,
                    title: draft.title,
                    classIds: draft.classIds,
                    units: draft.units!.map((u) => ({ id: u.id, name: u.name, words: u.words.map((w) => ({ w: w.w, m: w.m })) })),
                  }),
                onDone,
              )
            }
          >
            저장
          </Button>
        </Section>
      )}
    </div>
  );
}

// ── 시험지 만들기 ─────────────────────────

type Mode = WordTestRequest["mode"];
const MODES: { id: Mode; label: string }[] = [
  { id: "common", label: "반 공통 한 장" },
  { id: "each", label: "학생마다 섞어서" },
  { id: "wrong", label: "틀린 단어만" },
];

function WordTest({ book: summary, outline, busy, run, onBack }: { book: WordBookSummary; outline: LearnOutline; busy: boolean; run: Run; onBack: () => void }) {
  const [book, setBook] = useState<WordBook | null>(null);
  const [units, setUnits] = useState<string[]>([]);
  const [types, setTypes] = useState<WordType[]>(["ek", "ke"]);
  const [count, setCount] = useState(20);
  const firstClass = summary.classIds[0] ?? outline.classes[0]?.id ?? "none";
  const [classId, setClassId] = useState(firstClass);
  const [mode, setMode] = useState<Mode>("common");
  const [made, setMade] = useState<{ sheets: Sheet[]; skipped: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    learnApi.wordBook(summary.id).then((r) => {
      setBook(r.book);
      setUnits(r.book.units.slice(0, 1).map((u) => u.id));
    }, setError);
  }, [summary.id]);
  const names = useMemo(() => Object.fromEntries(outline.students.map((s) => [s.id, s.name])), [outline.students]);
  const chosen = book?.units.filter((u) => units.includes(u.id)) ?? [];
  const usable = chosen.flatMap((u) => u.words).filter((w) => typesFor(w).some((t) => types.includes(t))).length;
  const fillCount = chosen.flatMap((u) => u.words).filter((w) => typesFor(w).includes("fill")).length;

  if (open) return <SheetView id={open} busy={busy} run={run} onBack={() => setOpen(null)} backLabel="만든 시험지" />;
  if (made)
    return (
      <div className="space-y-3">
        <button className="text-[14px] text-muted" onClick={() => setMade(null)}>
          ← 📗 {summary.title}
        </button>
        {made.skipped > 0 && <p className="text-[14px] text-muted">틀린 단어 없는 학생 {made.skipped}명은 뺐어요</p>}
        <BatchView sheets={made.sheets} names={names} onOpen={setOpen} />
      </div>
    );
  return (
    <div className="space-y-4">
      <button className="text-[14px] text-muted" onClick={onBack}>
        ← 단어장
      </button>
      <h2 className="font-serif text-[20px]">📗 {summary.title}</h2>
      <ErrorLine error={error} />
      {!book ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          <Field label="단원">
            <div className="flex flex-wrap gap-2">
              <Chip on={units.length === book.units.length} onClick={() => setUnits(units.length === book.units.length ? [] : book.units.map((u) => u.id))}>
                전체
              </Chip>
              {book.units.map((u) => (
                <Chip key={u.id} on={units.includes(u.id)} onClick={() => setUnits(units.includes(u.id) ? units.filter((x) => x !== u.id) : [...units, u.id])}>
                  {u.name} {u.words.length}
                </Chip>
              ))}
            </div>
          </Field>
          <Field label="문제 유형">
            <div className="flex flex-wrap gap-2">
              {WORD_TYPES.map((t) => (
                <Chip key={t} on={types.includes(t)} onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}>
                  {WORD_TYPE_NAMES[t]}
                  {t === "fill" ? ` ${fillCount}` : ""}
                </Chip>
              ))}
            </div>
          </Field>
          <div className="flex flex-wrap gap-4">
            <Field label="문항 수(최대 40)">
              <input className={`${box} w-28`} type="number" min={1} max={40} value={count} onChange={(e) => setCount(Math.max(1, Math.min(40, Number(e.target.value) || 1)))} />
            </Field>
            <Field label="반">
              <select className={`${box} w-48`} value={classId} onChange={(e) => setClassId(e.target.value)}>
                {outline.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="none">반 없는 학생</option>
              </select>
            </Field>
          </div>
          <Field label="방식">
            <div className="flex flex-wrap gap-2">
              {MODES.map((m) => (
                <Chip key={m.id} on={mode === m.id} onClick={() => setMode(m.id)}>
                  {m.label}
                </Chip>
              ))}
            </div>
          </Field>
          <Button
            className="h-11"
            disabled={busy || units.length === 0 || types.length === 0 || (mode !== "wrong" && usable === 0)}
            onClick={() =>
              run(async () => {
                setError(null);
                try {
                  setMade(await learnApi.wordTest({ book: book.id, units, types, count, classId, mode }));
                } catch (caught) {
                  setError(caught);
                }
              })
            }
          >
            {mode === "wrong" ? "틀린 단어 시험지 만들기" : `시험지 만들기 · ${Math.min(count, usable)}문항`}
          </Button>
        </>
      )}
    </div>
  );
}
