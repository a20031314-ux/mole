"use client";

import { useEffect, useState } from "react";
import { copyText } from "@/lib/copy";
import { studentApi, type BookCard, type BookStepInput, type BookView } from "@/lib/learn/client";
import { groupLabels, itemKey, REASON_NAMES, REASONS, type Reason } from "@/lib/learn/book";
import { InkPad } from "./InkPad";
import { Button, Chip, ErrorLine, inputClass } from "../ui";

/**
 * 📘 교재 회독(학생): 내 반이 쓰는 종이 교재를 번호 칸으로 — 풀고 나서 번호를 눌러 답(정답표가 있으면 저절로 채점) 또는 맞음·틀림, ★다시 볼.
 * 다음 회독은 틀린 것과 ★만. 교재가 없으면 아무것도 보이지 않는다.
 */
/** 교재 화면이 부르는 서버 — 학원 학생(입장 코드)과 혼자 쓰기(계정)가 같은 화면을 쓴다. */
export type BookApi = {
  books: () => Promise<{ books: BookCard[] }>;
  open: (id: string) => Promise<{ book: BookView }>;
  step: (book: string, step: BookStepInput) => Promise<{ book: BookView }>;
};
export type { BookStepInput };

export const studentBookApi = (key: string): BookApi => ({
  books: () => studentApi.books(key),
  open: (id) => studentApi.book(key, id),
  step: (book, step) => studentApi.bookStep(key, book, step),
});

export function BookHome({ api, onOpen }: { api: BookApi; onOpen: (book: BookView) => void }) {
  const [books, setBooks] = useState<BookCard[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    api.books().then((r) => setBooks(r.books), () => setBooks([]));
  }, [api]);
  if (!books.length) return null;
  return <BookCards books={books} error={error} onOpen={(id) => api.open(id).then((r) => onOpen(r.book), setError)} />;
}

export function BookCards({ books, error, onOpen }: { books: BookCard[]; error?: unknown; onOpen: (id: string) => void }) {
  return (
    <section className="space-y-2">
      <ErrorLine error={error} />
      <ul className="space-y-2">
        {books.map((b) => (
          <li key={b.id}>
            <button onClick={() => onOpen(b.id)} className="w-full space-y-2 rounded-2xl border border-line p-4 text-left">
              <div className="flex items-baseline justify-between gap-3">
                <b className="text-[16px]">📘 {b.title}</b>
                <span className="shrink-0 text-[14px] text-muted">
                  {b.summary.round}회독 · {b.summary.done}/{b.summary.total}
                  {b.summary.review > 0 && <span className="ml-2 text-marigold">★ {b.summary.review}</span>}
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                <div className="h-full bg-marigold" style={{ width: `${b.summary.total ? (b.summary.done / b.summary.total) * 100 : 0}%` }} />
              </div>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BookDetail({ api, book: initial, onBack, extra }: { api: BookApi; book: BookView; onBack: () => void; extra?: React.ReactNode }) {
  const [book, setBook] = useState(initial);
  const [only, setOnly] = useState<"round" | "review">("round");
  const [at, setAt] = useState<string | null>(null);
  const [given, setGiven] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const shown = new Set(only === "round" ? book.targets : book.review);
  const star = new Set(book.star);
  const order = book.parts.flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => itemKey(p.id, p.from + i))).filter((k) => shown.has(k));
  const label = (k: string) => {
    const [pid, n] = k.split(":");
    return `${book.parts.find((p) => p.id === pid)?.name ?? ""} ${n}번`;
  };

  async function step(s: BookStepInput) {
    setBusy(true);
    setError(null);
    try {
      const { book: next } = await api.step(book.id, s);
      setBook(next);
      return next;
    } catch (caught) {
      setError(caught);
      return null;
    } finally {
      setBusy(false);
    }
  }

  const pick = (k: string | null) => {
    setAt(k);
    setGiven("");
  };
  const nextOpen = () => {
    const i = at ? order.indexOf(at) : -1;
    const after = order.find((k, idx) => idx > i && !book.now[k] && book.targets.includes(k));
    pick(after ?? null);
  };

  const cell = at ? book.now[at] : undefined;
  const keyed = at ? book.keyed.includes(at) : false;
  const finished = book.summary.total > 0 && book.summary.done === book.summary.total;

  return (
    <div className="space-y-4 pb-48">
      <header className="flex items-center gap-3">
        <button className="text-[14px] text-muted" onClick={onBack} aria-label="뒤로">
          ←
        </button>
        <b className="min-w-0 flex-1 truncate text-[18px]">📘 {book.title}</b>
        <span className="shrink-0 text-[14px] text-muted">
          {book.round}회독 · {book.summary.done}/{book.summary.total}
        </span>
        {extra}
      </header>
      <div className="flex gap-2">
        <Chip on={only === "round"} onClick={() => setOnly("round")}>
          {book.round}회독
        </Chip>
        <Chip on={only === "review"} onClick={() => setOnly("review")}>
          ★ 다시 볼 {book.review.length}
        </Chip>
      </div>
      {book.reasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-[13px]">
          {book.reasons.map((r) => (
            <span key={r.reason} className="rounded-full bg-surface px-2.5 py-1 text-muted">
              {REASON_NAMES[r.reason]} <span className="text-marigold">{r.count}</span>
            </span>
          ))}
        </div>
      )}
      <ErrorLine error={error} />
      {only === "review" && book.review.length > 0 && <ReviewList title={book.title} lines={groupLabels(book, book.review)} />}
      {book.parts.map((p) => {
        const nums = Array.from({ length: p.to - p.from + 1 }, (_, i) => p.from + i).filter((n) => shown.has(itemKey(p.id, n)));
        if (!nums.length) return null;
        return (
          <section key={p.id} className="space-y-2">
            <h2 className="text-[14px] text-muted">{p.name}</h2>
            <div className="flex flex-wrap gap-1.5">
              {nums.map((n) => {
                const k = itemKey(p.id, n);
                const c = book.now[k];
                return (
                  <button
                    key={k}
                    onClick={() => pick(at === k ? null : k)}
                    aria-label={`${n}번${c ? (c.r === "o" ? " 맞음" : " 틀림") : ""}${star.has(k) ? " 다시 볼" : ""}${book.notes[k] ? " 메모" : ""}`}
                    className={`relative h-10 min-w-10 rounded-xl border px-2 text-[15px] ${at === k ? "border-ink" : "border-line"} ${c ? (c.r === "o" ? "bg-marigold text-night" : "bg-surface text-muted line-through") : ""}`}
                  >
                    {n}
                    {star.has(k) && <span className="absolute -right-1 -top-1.5 text-[12px] text-marigold">★</span>}
                    {book.notes[k] && <span className="absolute -bottom-1.5 -right-1 text-[11px]" aria-hidden>📝</span>}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      {order.length === 0 && <p className="py-8 text-center text-muted">없음</p>}

      {!at && book.summary.done > 0 && (
        <Button
          tone={finished ? "primary" : "quiet"}
          className="w-full"
          disabled={busy || book.round >= 9}
          onClick={() => {
            if (finished || window.confirm(`${book.round + 1}회독을 시작할까요?`)) void step({ op: "round" }).then(() => setOnly("round"));
          }}
        >
          {book.round + 1}회독 시작 · {book.review.length || book.summary.total}문제
        </Button>
      )}

      {at && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-night/95 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-4 backdrop-blur">
          <div className="mx-auto max-w-xl space-y-3">
            <div className="flex items-center gap-3">
              <b className="min-w-0 flex-1 truncate text-[17px]">{label(at)}</b>
              <button
                disabled={busy}
                className={`text-[22px] ${star.has(at) ? "text-marigold" : "text-muted"}`}
                aria-label="다시 볼"
                aria-pressed={star.has(at)}
                onClick={() => void step({ op: "star", item: at, on: !star.has(at) })}
              >
                {star.has(at) ? "★" : "☆"}
              </button>
              <button className="text-[14px] text-muted" onClick={() => pick(null)} aria-label="닫기">
                ✕
              </button>
            </div>
            {!book.targets.includes(at) ? (
              <p className="text-[14px] text-muted">{book.before[at] === "x" ? "지난 회독 틀림" : ""}</p>
            ) : cell ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className={`text-[17px] font-semibold ${cell.r === "o" ? "text-marigold" : ""}`}>{cell.r === "o" ? "맞음" : "틀림"}</span>
                {cell.a && <span className="text-[15px] text-muted">내 답 {cell.a}</span>}
                {book.answers[at] && <span className="text-[15px]">정답 {book.answers[at]}</span>}
                <button className="ml-auto text-[14px] text-muted" disabled={busy} onClick={() => void step({ op: "clear", item: at })}>
                  지우기
                </button>
                <Button className="h-10" onClick={nextOpen}>
                  다음
                </Button>
              </div>
            ) : keyed ? (
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (given.trim()) void step({ op: "mark", item: at, given });
                }}
              >
                <input className={`${inputClass} py-2`} value={given} onChange={(e) => setGiven(e.target.value)} placeholder="답" maxLength={40} autoFocus aria-label="답" />
                <Button className="h-11 shrink-0" disabled={busy || !given.trim()}>
                  확인
                </Button>
              </form>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Button className="h-11" disabled={busy} onClick={() => void step({ op: "mark", item: at, result: "o" })}>
                  맞음
                </Button>
                <Button tone="quiet" className="h-11" disabled={busy} onClick={() => void step({ op: "mark", item: at, result: "x" })}>
                  틀림
                </Button>
              </div>
            )}
            <NoteEditor key={at} note={book.notes[at]} busy={busy} onSave={(patch) => step({ op: "note", item: at, ...patch })} />
          </div>
        </div>
      )}
    </div>
  );
}

/** 오답노트: 틀린 이유 칩 · 한 줄 메모 · ✏️ 손풀이 필기. 이유는 누르면 바로 저장, 메모·필기는 저장 버튼. */
function NoteEditor({
  note,
  busy,
  onSave,
}: {
  note?: { text: string; reason: Reason | ""; ink: string };
  busy: boolean;
  onSave: (patch: { text?: string; reason?: Reason | ""; ink?: string }) => Promise<unknown>;
}) {
  const [text, setText] = useState(note?.text ?? "");
  const [ink, setInk] = useState(note?.ink ?? "");
  const [drawing, setDrawing] = useState(false);
  const changed = text.trim() !== (note?.text ?? "") || ink !== (note?.ink ?? "");
  return (
    <div className="max-h-[55vh] space-y-2 overflow-y-auto border-t border-line pt-3">
      <div className="flex flex-wrap gap-1.5">
        {REASONS.map((r) => (
          <Chip key={r} on={note?.reason === r} onClick={() => void onSave({ reason: note?.reason === r ? "" : r })}>
            {REASON_NAMES[r]}
          </Chip>
        ))}
      </div>
      <div className="flex gap-2">
        <input className={`${inputClass} py-2`} value={text} onChange={(e) => setText(e.target.value)} placeholder="메모" maxLength={200} aria-label="메모" />
        <button
          type="button"
          aria-label="손풀이"
          aria-pressed={drawing}
          className={`h-10 w-10 shrink-0 rounded-full border ${drawing || ink ? "border-marigold" : "border-line"}`}
          onClick={() => setDrawing(!drawing)}
        >
          ✏️
        </button>
        {changed && (
          <Button className="h-10 shrink-0" disabled={busy} onClick={() => void onSave({ text, ink })}>
            저장
          </Button>
        )}
      </div>
      {drawing && <InkPad value={ink} onChange={setInk} aspect={4 / 3} tools={[0, 1, 2]} />}
    </div>
  );
}

/** 다시 볼 번호를 묶음별 한 줄로 — 복사해서 오답 목록으로. */
function ReviewList({ title, lines }: { title: string; lines: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-3 rounded-xl bg-surface px-4 py-3 text-[14px]">
      <ul className="min-w-0 flex-1 space-y-1">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <button
        className="shrink-0 text-muted"
        onClick={() =>
          void copyText(`${title} 다시 볼\n${lines.join("\n")}`).then(
            (ok) => {
              if (!ok) return void window.prompt("", `${title} 다시 볼\n${lines.join("\n")}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            },
            () => undefined,
          )
        }
      >
        {copied ? "복사함" : "목록 복사"}
      </button>
    </div>
  );
}
