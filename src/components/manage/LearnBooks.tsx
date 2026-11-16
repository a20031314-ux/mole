"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { copyText } from "@/lib/copy";
import {
  learnApi,
  type AnswerRead,
  type Book,
  type BookBoard,
} from "@/lib/learn/client";
import { answersText, itemKey, parseAnswerLines, parseAnswers, parseParts, placeAnswers, REASON_NAMES } from "@/lib/learn/book";
import { openPdf, type PdfBook } from "@/lib/learn/pdf";
import type { LearnOutline } from "@/lib/learn/rules";
import { photoToJpeg } from "@/lib/learn/photo";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { MiniButton } from "./Roster";

/**
 * 관리자 '학습 → 📘 교재': 종이 교재를 번호로만 등록(이름·쓰는 반·묶음 번호 범위·개념·정답표).
 * 📷 정답 사진으로 빠른 정답 쪽을 읽어 정답표(묶음이 없으면 묶음까지)를 채운다 — 저장은 확인 뒤.
 * 📄 PDF: 잠금 없는 PDF를 브라우저에서 열어 고른 쪽 범위의 정답을 글자로 읽음(AI 없음), 글자가 없는 쪽(스캔본)만 사진 읽기로. 한 번에 30쪽.
 * 회독 보기: 반 학생마다 회독·진행·다시 볼 번호·틀린 이유, 반에서 많이 틀린 번호(오답 번호 목록 복사)·틀린 이유 합계.
 */
type Run = (
  work: () => Promise<unknown>,
  after?: () => Promise<void>,
) => Promise<void>;
export type DraftPart = {
  id: string;
  name: string;
  from: number;
  to: number;
  concept: string;
  answers: string;
};
export type Draft = {
  id?: string;
  title: string;
  classIds: string[];
  parts: DraftPart[];
};

const partId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

export function draftOf(book: Book | null): Draft {
  if (!book) return { title: "", classIds: [], parts: [] };
  return {
    id: book.id,
    title: book.title,
    classIds: book.classIds,
    parts: book.parts.map((p) => ({ ...p, answers: answersText(book, p) })),
  };
}

export function bookOf(draft: Draft) {
  const answers: Record<string, string> = {};
  for (const p of draft.parts)
    for (const [n, a] of Object.entries(parseAnswers(p.answers)))
      if (Number(n) >= p.from && Number(n) <= p.to)
        answers[itemKey(p.id, Number(n))] = a;
  return {
    id: draft.id,
    title: draft.title,
    classIds: draft.classIds,
    parts: draft.parts.map(({ id, name, from, to, concept }) => ({
      id,
      name,
      from,
      to,
      concept,
    })),
    answers,
  };
}

const box = inputClass
  .replace("w-full", "w-full min-w-0")
  .replace("px-4 py-3", "px-3 py-2");
/** 읽은 정답(사진·PDF) → 묶음별 정답 칸에 합치기(같은 번호는 새 값), 맞는 묶음이 없는 구역은 새 묶음. */
export function mergeRead(parts: DraftPart[], got: AnswerRead): DraftPart[] {
  const merged = parts.map((p) => {
    const answers = { ...parseAnswers(p.answers) };
    for (const [k, a] of Object.entries(got.answers)) if (k.startsWith(`${p.id}:`)) answers[Number(k.split(":")[1])] = a;
    return { ...p, answers: Object.entries(answers).sort((a, b) => Number(a[0]) - Number(b[0])).map(([n, a]) => `${n} ${a}`).join("\n") };
  });
  const added = got.newParts.map((p) => ({
    id: partId(),
    name: p.name,
    from: p.from,
    to: p.to,
    concept: "",
    answers: Object.entries(p.answers).map(([n, a]) => `${n} ${a}`).join("\n"),
  }));
  return [...merged, ...added];
}

/** PDF 한 번에 읽는 쪽 수(스캔본이면 쪽마다 AI 한 번). */
const PDF_MAX_PAGES = 30;

const answerCount = (p: DraftPart) =>
  Object.keys(parseAnswers(p.answers)).filter(
    (n) => Number(n) >= p.from && Number(n) <= p.to,
  ).length;

export function BooksView({
  outline,
  busy,
  run,
  ai,
}: {
  outline: LearnOutline;
  busy: boolean;
  run: Run;
  ai: boolean;
}) {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [board, setBoard] = useState<string | null>(null);
  const load = async () => setBooks((await learnApi.books()).books);
  useEffect(() => {
    learnApi.books().then(
      (r) => setBooks(r.books),
      () => setBooks([]),
    );
  }, []);

  if (!books) return <p className="text-muted">…</p>;
  if (editing)
    return (
      <BookForm
        initial={editing}
        outline={outline}
        busy={busy}
        readAnswers={ai ? learnApi.readAnswers : undefined}
        onCancel={() => setEditing(null)}
        onSave={(draft) =>
          run(
            () => learnApi.saveBook(bookOf(draft)),
            async () => {
              setEditing(null);
              await load();
            },
          )
        }
        onRemove={
          editing.id
            ? () => {
                if (
                  window.confirm(
                    `'${editing.title}' 교재와 학생 회독 기록을 지울까요?`,
                  )
                )
                  void run(
                    () => learnApi.removeBook(editing.id!),
                    async () => {
                      setEditing(null);
                      await load();
                    },
                  );
              }
            : undefined
        }
      />
    );
  const shown = books.find((b) => b.id === board);
  if (shown)
    return (
      <BookBoardView
        book={shown}
        outline={outline}
        onBack={() => setBoard(null)}
      />
    );

  const className = (id: string) =>
    outline.classes.find((c) => c.id === id)?.name ?? "";
  return (
    <div className="space-y-3">
      <Button className="h-10" onClick={() => setEditing(draftOf(null))}>
        + 교재
      </Button>
      {books.length === 0 ? (
        <p className="text-muted">교재 없음</p>
      ) : (
        <ul className="space-y-2">
          {books.map((b) => {
            const total = b.parts.reduce((s, p) => s + p.to - p.from + 1, 0);
            return (
              <li
                key={b.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line p-4"
              >
                <div className="min-w-0 flex-1">
                  <b className="text-[16px]">📘 {b.title}</b>
                  <p className="text-[13px] text-muted">
                    {b.classIds.map(className).filter(Boolean).join(" · ") ||
                      "반 없음"}{" "}
                    · {total}문제 · 정답 {Object.keys(b.answers).length}
                  </p>
                </div>
                <Button className="h-10" onClick={() => setBoard(b.id)}>
                  회독 보기
                </Button>
                <Button
                  tone="quiet"
                  className="h-10"
                  onClick={() => setEditing(draftOf(b))}
                >
                  고치기
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** 교재 고치기 — 학원 관리자(반·개념 있음)와 혼자 쓰기(outline 없음: 반·개념 칸 숨김)가 같이 쓴다. readAnswers가 없으면 정답 사진 버튼을 숨긴다. */
export function BookForm({
  initial,
  outline,
  busy,
  readAnswers,
  onCancel,
  onSave,
  onRemove,
}: {
  initial: Draft;
  outline?: LearnOutline;
  busy: boolean;
  readAnswers?: (
    parts: DraftPart[],
    image: string,
  ) => Promise<{ read: AnswerRead }>;
  onCancel: () => void;
  onSave: (draft: Draft) => Promise<void>;
  onRemove?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [lines, setLines] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const photo = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const [pdf, setPdf] = useState<{ book: PdfBook; name: string; from: number; to: number } | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const parsed = parseParts(lines);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setPart = (id: string, patch: Partial<DraftPart>) =>
    set({
      parts: draft.parts.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });

  const addLines = () => {
    set({
      parts: [
        ...draft.parts,
        ...parsed.parts.map((p) => ({
          ...p,
          id: partId(),
          concept: "",
          answers: "",
        })),
      ],
    });
    setLines("");
  };

  /** 빠른 정답 사진 → 묶음별 정답 칸에 합치기(같은 번호는 새 값), 맞는 묶음이 없는 구역은 새 묶음. */
  const readPhoto = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      const image = await photoToJpeg(file);
      const { read: got } = await readAnswers!(draft.parts, image);
      setDraft((d) => ({ ...d, parts: mergeRead(d.parts, got) }));
      setRead(got.count);
    } catch (caught) {
      setError(caught);
    } finally {
      setReading(false);
      if (photo.current) photo.current.value = "";
    }
  };

  const pickPdf = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      pdf?.book.close();
      const book = await openPdf(file);
      setPdf({ book, name: file.name, from: Math.max(1, book.pages - 9), to: book.pages });
    } catch (caught) {
      setError(caught instanceof Error && /password|encrypt/i.test(caught.message) ? new Error("PDF_LOCKED") : new Error("PDF_UNREADABLE"));
    } finally {
      if (pdfInput.current) pdfInput.current.value = "";
    }
  };

  /** PDF 쪽 범위 → 쪽마다 글자로 읽고(AI 없음), 글자가 없는 쪽(스캔본)은 사진 읽기로. 쪽마다 바로 합친다. */
  const readPdf = async () => {
    if (!pdf) return;
    const from = Math.max(1, Math.min(pdf.from, pdf.to));
    const to = Math.min(pdf.book.pages, Math.max(pdf.from, pdf.to), from + PDF_MAX_PAGES - 1);
    setReading(true);
    setError(null);
    let parts = draft.parts;
    let count = 0;
    try {
      for (let n = from; n <= to; n++) {
        setProgress(`${n - from + 1}/${to - from + 1}`);
        const text = await pdf.book.lines(n);
        let got: AnswerRead | null = null;
        // 글자가 있는 쪽은 글자로만(문제 쪽이면 0개) — AI는 글자가 없는 쪽(스캔본)에만
        if (text.join("").length >= 20) got = placeAnswers(parts, parseAnswerLines(text));
        else if (readAnswers) got = (await readAnswers(parts, await pdf.book.jpeg(n))).read;
        if (!got) continue;
        parts = mergeRead(parts, got);
        count += got.count;
        const next = parts;
        setDraft((d) => ({ ...d, parts: next }));
        setRead(count);
      }
    } catch (caught) {
      setError(caught);
    } finally {
      setReading(false);
      setProgress(null);
      setRead(count);
    }
  };

  return (
    <div className="space-y-4">
      <Field label="교재 이름">
        <input
          className={inputClass}
          value={draft.title}
          onChange={(e) => set({ title: e.target.value })}
          maxLength={60}
        />
      </Field>
      {outline && (
        <div className="space-y-1.5">
          <span className="block text-[13px] text-muted">쓰는 반</span>
          <div className="flex flex-wrap gap-2">
            {outline.classes.map((c) => (
              <Chip
                key={c.id}
                on={draft.classIds.includes(c.id)}
                onClick={() =>
                  set({
                    classIds: draft.classIds.includes(c.id)
                      ? draft.classIds.filter((x) => x !== c.id)
                      : [...draft.classIds, c.id],
                  })
                }
              >
                {c.name}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-muted">
            묶음 {draft.parts.length}
          </span>
          <input ref={pdfInput} type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => void pickPdf(e.target.files?.[0])} aria-label="PDF" />
          <Button tone="quiet" className="ml-auto h-9 text-[14px]" disabled={reading} onClick={() => pdfInput.current?.click()}>
            📄 PDF
          </Button>
          {readAnswers && (
            <>
              <input
                ref={photo}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => void readPhoto(e.target.files?.[0])}
                aria-label="정답 사진"
              />
              <Button
                tone="quiet"
                className="h-9 text-[14px]"
                disabled={reading}
                onClick={() => photo.current?.click()}
              >
                {reading ? "읽는 중…" : "📷 정답 사진"}
              </Button>
            </>
          )}
        </div>
        {pdf && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface px-3 py-2 text-[14px]">
            <span className="min-w-0 flex-1 truncate">📄 {pdf.name}</span>
            <span className="shrink-0 text-muted">{pdf.book.pages}쪽</span>
            <input className={`${box.replace("w-full", "")} w-20 text-center`} type="number" min={1} max={pdf.book.pages} value={pdf.from} onChange={(e) => setPdf({ ...pdf, from: Number(e.target.value) })} aria-label="첫 쪽" />
            <span className="text-muted">~</span>
            <input className={`${box.replace("w-full", "")} w-20 text-center`} type="number" min={1} max={pdf.book.pages} value={pdf.to} onChange={(e) => setPdf({ ...pdf, to: Number(e.target.value) })} aria-label="끝 쪽" />
            <Button className="h-9 text-[14px]" disabled={reading} onClick={() => void readPdf()}>
              {progress ? `읽는 중 ${progress}` : "읽기"}
            </Button>
            <button
              className="text-muted"
              aria-label="PDF 닫기"
              disabled={reading}
              onClick={() => {
                pdf.book.close();
                setPdf(null);
              }}
            >
              ✕
            </button>
          </div>
        )}
        {read !== null && (
          <p className="text-[14px] text-marigold">정답 {read}개 읽음</p>
        )}
        <ErrorLine error={error} />
        {draft.parts.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {draft.parts.map((p) => (
              <li key={p.id} className="space-y-2 p-3">
                <div className="grid grid-cols-[1fr_4.5rem_auto_4.5rem_auto] items-center gap-2">
                  <input
                    className={`${box}`}
                    value={p.name}
                    onChange={(e) => setPart(p.id, { name: e.target.value })}
                    maxLength={40}
                    aria-label="묶음 이름"
                  />
                  <input
                    className={`${box} text-center`}
                    type="number"
                    min={1}
                    value={p.from}
                    onChange={(e) =>
                      setPart(p.id, { from: Number(e.target.value) })
                    }
                    aria-label="첫 번호"
                  />
                  <span className="text-muted">~</span>
                  <input
                    className={`${box} text-center`}
                    type="number"
                    min={1}
                    value={p.to}
                    onChange={(e) =>
                      setPart(p.id, { to: Number(e.target.value) })
                    }
                    aria-label="끝 번호"
                  />
                  <MiniButton
                    label="묶음 지우기"
                    onClick={() =>
                      set({ parts: draft.parts.filter((x) => x.id !== p.id) })
                    }
                  >
                    ✕
                  </MiniButton>
                </div>
                <div className="flex items-center gap-3">
                  {outline ? (
                    <select
                      className={`${box} flex-1`}
                      value={p.concept}
                      onChange={(e) =>
                        setPart(p.id, { concept: e.target.value })
                      }
                      aria-label="개념"
                    >
                      <option value="">개념 없음</option>
                      {outline.units.map((u) => (
                        <optgroup key={u.id} label={u.name}>
                          {u.concepts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  ) : (
                    <span className="flex-1" />
                  )}
                  <button
                    className="shrink-0 text-[14px] text-muted"
                    onClick={() => setOpen(open === p.id ? null : p.id)}
                    aria-expanded={open === p.id}
                  >
                    정답 {answerCount(p)}/{Math.max(0, p.to - p.from + 1)}
                  </button>
                </div>
                {open === p.id && (
                  <textarea
                    className={`${inputClass} min-h-28 font-mono text-[14px]`}
                    value={p.answers}
                    onChange={(e) => setPart(p.id, { answers: e.target.value })}
                    placeholder={`${p.from} ③\n${p.from + 1} -2`}
                    aria-label="정답표"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <textarea
            className={`${inputClass} min-h-12 py-2`}
            value={lines}
            onChange={(e) => setLines(e.target.value)}
            placeholder={"이차방정식 1~48\n이차함수 49~96"}
            aria-label="묶음 추가"
          />
          <Button
            tone="quiet"
            className="h-10 shrink-0 self-end"
            disabled={!parsed.parts.length}
            onClick={addLines}
          >
            추가
          </Button>
        </div>
        {parsed.errors.length > 0 && (
          <p className="text-[14px] text-muted">
            {parsed.errors.join(", ")}번째 줄을 읽지 못했어요
          </p>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          disabled={busy || !draft.title.trim()}
          onClick={() => void onSave(draft)}
        >
          저장
        </Button>
        <Button tone="quiet" onClick={onCancel}>
          취소
        </Button>
        {onRemove && (
          <Button
            tone="danger"
            className="ml-auto"
            disabled={busy}
            onClick={onRemove}
          >
            지우기
          </Button>
        )}
      </div>
    </div>
  );
}

function BookBoardView({
  book,
  outline,
  onBack,
}: {
  book: Book;
  outline: LearnOutline;
  onBack: () => void;
}) {
  const classes = outline.classes.filter((c) => book.classIds.includes(c.id));
  const [classId, setClassId] = useState(classes[0]?.id ?? "all");
  const [board, setBoard] = useState<BookBoard | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    learnApi.bookBoard(book.id, classId).then(
      (next) => alive && setBoard(next),
      (e) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [book.id, classId]);

  const copy = (id: string, text: string) =>
    copyText(text).then(
      (ok) => {
        if (!ok) return void window.prompt("", text);
        setCopied(id);
        setTimeout(() => setCopied(null), 1500);
      },
      () => undefined,
    );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <button className="text-[14px] text-muted" onClick={onBack}>
          ← 교재
        </button>
        <b className="text-[18px]">📘 {book.title}</b>
      </div>
      <div className="flex flex-wrap gap-2">
        {classes.map((c) => (
          <Chip
            key={c.id}
            on={classId === c.id}
            onClick={() => setClassId(c.id)}
          >
            {c.name}
          </Chip>
        ))}
        <Chip on={classId === "all"} onClick={() => setClassId("all")}>
          전체
        </Chip>
      </div>
      <ErrorLine error={error} />
      {!board ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          {board.missed.length > 0 && (
            <section className="space-y-2 rounded-2xl border border-line p-4">
              <div className="flex items-baseline justify-between gap-3">
                <b className="text-[15px]">많이 틀린 번호</b>
                <button
                  className="text-[14px] text-muted"
                  onClick={() =>
                    void copy(
                      "missed",
                      `${book.title} 오답\n${board.missed.map((m) => `${m.label} (${m.count}명)`).join("\n")}`,
                    )
                  }
                >
                  {copied === "missed" ? "복사함" : "목록 복사"}
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[14px]">
                {board.missed.slice(0, 12).map((m) => (
                  <span
                    key={m.key}
                    className="rounded-full bg-surface px-3 py-1"
                  >
                    {m.label} <span className="text-marigold">{m.count}</span>
                  </span>
                ))}
              </div>
            </section>
          )}
          {board.reasons.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[14px]">
              <b className="mr-1 text-[15px]">틀린 이유</b>
              {board.reasons.map((r) => (
                <span key={r.reason} className="rounded-full bg-surface px-3 py-1">
                  {REASON_NAMES[r.reason]} <span className="text-marigold">{r.count}</span>
                </span>
              ))}
            </div>
          )}
          {board.rows.length === 0 ? (
            <p className="text-muted">학생 없음</p>
          ) : (
            <table className="w-full text-[15px]">
              <thead className="text-left text-[13px] text-muted">
                <tr>
                  <th className="py-2 font-normal">학생</th>
                  <th className="font-normal">회독</th>
                  <th className="font-normal">진행</th>
                  <th className="font-normal">맞음</th>
                  <th className="font-normal">다시 볼</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {board.rows.map((r) => (
                  <Fragment key={r.student}>
                    <tr>
                      <td className="py-2.5">{r.name}</td>
                      <td>{r.summary.round}</td>
                      <td className="text-muted">
                        {r.summary.done}/{r.summary.total}
                      </td>
                      <td className="text-muted">
                        {r.summary.done
                          ? `${Math.round((r.summary.right / r.summary.done) * 100)}%`
                          : "—"}
                      </td>
                      <td>
                        <button
                          disabled={!r.count}
                          className={r.count ? "text-marigold" : "text-muted"}
                          onClick={() =>
                            setOpen(open === r.student ? null : r.student)
                          }
                          aria-expanded={open === r.student}
                        >
                          {r.count}
                        </button>
                      </td>
                    </tr>
                    {open === r.student && (
                      <tr>
                        <td colSpan={5} className="pb-3">
                          <div className="flex items-start gap-3 rounded-xl bg-surface px-4 py-3 text-[14px]">
                            <ul className="min-w-0 flex-1 space-y-1">
                              {r.review.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                              {r.reasons.length > 0 && (
                                <li className="text-muted">
                                  {r.reasons.map((x) => `${REASON_NAMES[x.reason]} ${x.count}`).join(" · ")}
                                </li>
                              )}
                            </ul>
                            <button
                              className="shrink-0 text-[14px] text-muted"
                              onClick={() =>
                                void copy(
                                  r.student,
                                  `${r.name} · ${book.title} 다시 볼\n${r.review.join("\n")}`,
                                )
                              }
                            >
                              {copied === r.student ? "복사함" : "목록 복사"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
