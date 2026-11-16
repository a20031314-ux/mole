"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { studentApi, studentKey, type BookView, type HomeSheet, type ItemView, type MyAsk, type PlaySheet, type SnapView, type StudentHome } from "@/lib/learn/client";
import { maskParts } from "@/lib/learn/solve";
import { ApiError } from "@community/core/api.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import { loadTenantConfig } from "@/lib/tenant/client";
import { Button, ErrorLine, inputClass } from "../ui";
import { GraphTool } from "./GraphTool";
import { SnapDetail, SnapHome } from "./SnapParts";
import { InkPad } from "./InkPad";
import { BookDetail, BookHome, studentBookApi } from "./BookParts";

/**
 * 학생 화면(/learn?t=<가게>): 입장 코드 → 내 시험지 → 한 문제씩 풀기(힌트 단계 공개, 다 푼 뒤 정답·해설 단계, 해설 숫자 가리기).
 * 계정 없음. 열쇠는 이 기기 브라우저에만 둔다(client.ts studentKey).
 */
const CHOICE = "①②③④⑤⑥⑦⑧";
const LEVEL = ["", "기본", "중간", "심화"];

type Stage =
  | { kind: "loading" }
  | { kind: "login"; academy: string }
  | { kind: "home"; key: string; home: StudentHome }
  | { kind: "sheet"; key: string; sheet: PlaySheet; home: StudentHome }
  | { kind: "snap"; key: string; snap: SnapView }
  | { kind: "book"; key: string; book: BookView };

export function StudentApp() {
  const [stage, setStage] = useState<Stage>({ kind: "loading" });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const toLogin = () => {
    studentKey.write(null);
    studentApi.academy().then(
      (r) => setStage({ kind: "login", academy: r.academy }),
      (e) => {
        setError(e);
        setStage({ kind: "login", academy: "" });
      },
    );
  };

  useEffect(() => {
    void loadTenantConfig(); // 가게 색·창 제목
    const saved = studentKey.read();
    if (!saved) {
      toLogin();
      return;
    }
    studentApi.home(saved).then(
      (home) => setStage({ kind: "home", key: saved, home }),
      () => toLogin(),
    );
  }, []);

  async function act(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "SIGNED_OUT") toLogin();
      else setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const goHome = (key: string) => act(async () => setStage({ kind: "home", key, home: await studentApi.home(key) }));
  const openSheet = (key: string, home: StudentHome, id: string) => act(async () => setStage({ kind: "sheet", key, home, sheet: await studentApi.sheet(key, id) }));

  return (
    <main className="mx-auto min-h-dvh max-w-xl px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      {stage.kind === "loading" ? (
        <p className="text-muted">…</p>
      ) : stage.kind === "login" ? (
        <Login academy={stage.academy} busy={busy} error={error} onLogin={(code) => act(async () => {
          const { key } = await studentApi.login(code);
          studentKey.write(key);
          setStage({ kind: "home", key, home: await studentApi.home(key) });
        })} />
      ) : stage.kind === "home" ? (
        <Home
          studentKey={stage.key}
          onSnap={(snap) => setStage({ kind: "snap", key: stage.key, snap })}
          onBook={(book) => setStage({ kind: "book", key: stage.key, book })}
          home={stage.home}
          busy={busy}
          error={error}
          onOpen={(id) => openSheet(stage.key, stage.home, id)}
          onPractice={() =>
            act(async () => {
              const { id } = await studentApi.practice(stage.key);
              const home = await studentApi.home(stage.key);
              setStage({ kind: "sheet", key: stage.key, home, sheet: await studentApi.sheet(stage.key, id) });
            })
          }
          onLogout={() =>
            act(async () => {
              await studentApi.logout(stage.key).catch(() => undefined);
              toLogin();
            })
          }
        />
      ) : stage.kind === "book" ? (
        <BookDetail key={stage.book.id} api={studentBookApi(stage.key)} book={stage.book} onBack={() => goHome(stage.key)} />
      ) : stage.kind === "snap" ? (
        <SnapDetail key={stage.snap.id} studentKey={stage.key} snap={stage.snap} onBack={() => goHome(stage.key)} />
      ) : (
        <Solve key={stage.sheet.id} studentKey={stage.key} sheet={stage.sheet} error={error} onError={setError} onBack={() => goHome(stage.key)} />
      )}
    </main>
  );
}

function Login({ academy, busy, error, onLogin }: { academy: string; busy: boolean; error: unknown; onLogin: (code: string) => void }) {
  const [code, setCode] = useState("");
  const clean = code.replace(/[\s-]/g, "").toUpperCase();
  return (
    <form
      className="mx-auto mt-[18vh] max-w-xs space-y-5 text-center"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean.length === 6) onLogin(clean);
      }}
    >
      <h1 className="font-serif text-[28px]">{academy}</h1>
      <input
        className={`${inputClass} text-center text-[24px] uppercase tracking-[0.4em]`}
        value={code}
        onChange={(e) => setCode(e.target.value.slice(0, 8))}
        placeholder="입장 코드"
        aria-label="입장 코드"
        autoComplete="off"
        autoCapitalize="characters"
        inputMode="text"
        autoFocus
      />
      <ErrorLine error={error} />
      <Button className="w-full" disabled={busy || clean.length !== 6}>
        입장
      </Button>
    </form>
  );
}

function Home({
  studentKey: key,
  home,
  busy,
  error,
  onOpen,
  onSnap,
  onBook,
  onPractice,
  onLogout,
}: {
  studentKey: string;
  home: StudentHome;
  busy: boolean;
  error: unknown;
  onOpen: (id: string) => void;
  onSnap: (snap: SnapView) => void;
  onBook: (book: BookView) => void;
  onPractice: () => void;
  onLogout: () => void;
}) {
  const bookApi = useMemo(() => studentBookApi(key), [key]);
  // 오늘 할 것 = 아직 다 안 푼 시험지(내 시험지 먼저, 새것 먼저). 끝낸 것은 아래 접어 둔다.
  const todo = home.sheets.filter((s) => s.total === 0 || s.done < s.total).sort((a, b) => Number(b.mine) - Number(a.mine) || b.at - a.at);
  const finished = home.sheets.filter((s) => s.total > 0 && s.done === s.total).sort((a, b) => b.at - a.at);
  const sheetCard = (s: HomeSheet) => {
    const over = s.total > 0 && s.done === s.total;
    return (
      <li key={s.id}>
        <button disabled={busy} onClick={() => onOpen(s.id)} className="w-full space-y-2 rounded-2xl border border-line bg-surface p-4 text-left disabled:opacity-60">
          <div className="flex items-baseline justify-between gap-3">
            <b className="text-[16px]">{s.title}</b>
            <span className="text-[14px] text-muted">{over ? `${s.correct}/${s.total}` : `${s.done}/${s.total}`}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
            <div className="h-full bg-marigold" style={{ width: `${s.total ? (s.done / s.total) * 100 : 0}%` }} />
          </div>
        </button>
      </li>
    );
  };
  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-muted">{home.academy}</p>
          <h1 className="font-serif text-[26px]">
            {home.name}
            {home.className && <span className="ml-2 text-[15px] text-muted">{home.className}</span>}
          </h1>
        </div>
        <button className="text-[14px] text-muted" onClick={onLogout}>
          나가기
        </button>
      </header>
      <ErrorLine error={error} />
      <AttendCode studentKey={key} open={Boolean(home.attendOpen)} />

      <section className="space-y-2">
        <h2 className="text-[15px] font-semibold">오늘 할 것 {todo.length > 0 && <span className="text-muted">{todo.length}</span>}</h2>
        {todo.length > 0 ? <ul className="space-y-2">{todo.map(sheetCard)}</ul> : <p className="rounded-2xl border border-line px-4 py-3 text-[15px] text-muted">다 했어요</p>}
        <Button tone="quiet" className="w-full" disabled={busy || home.practiceLeft === 0} onClick={onPractice}>
          맞춤 연습 {home.practiceLeft}/3
        </Button>
      </section>

      <BookHome api={bookApi} onOpen={onBook} />
      <SnapHome studentKey={key} onOpen={onSnap} />

      {home.notices && home.notices.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[15px] font-semibold">공지</h2>
          <ul className="space-y-2">
            {home.notices.map((n) => (
              <li key={n.id} className="space-y-1 rounded-2xl border border-marigold/40 bg-marigold/5 p-4">
                <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{n.text}</p>
                <p className="text-[12px] text-muted">{new Date(n.at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" })}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {finished.length > 0 && (
        <details className="group space-y-2">
          <summary className="cursor-pointer list-none text-[15px] font-semibold">
            끝낸 시험지 <span className="text-muted">{finished.length}</span>
          </summary>
          <ul className="mt-2 space-y-2">{finished.map(sheetCard)}</ul>
        </details>
      )}
    </div>
  );
}

function Solve({ studentKey: key, sheet, error, onError, onBack }: { studentKey: string; sheet: PlaySheet; error: unknown; onError: (e: unknown) => void; onBack: () => void }) {
  const [items, setItems] = useState<ItemView[]>(sheet.items);
  const [at, setAt] = useState(() => Math.max(0, sheet.items.findIndex((i) => !i.done)));
  const [busy, setBusy] = useState(false);
  const shownAt = useRef(0);
  const item = items[at];
  const finished = items.every((i) => i.done);

  useEffect(() => {
    shownAt.current = Date.now();
  }, [at]);

  async function step(work: () => Promise<{ item: ItemView }>) {
    setBusy(true);
    onError(null);
    try {
      const { item: next } = await work();
      setItems((list) => list.map((i) => (i.problem === next.problem ? next : i)));
    } catch (caught) {
      onError(caught);
    } finally {
      setBusy(false);
    }
  }

  const nextOpen = () => {
    const after = items.findIndex((i, idx) => idx > at && !i.done);
    const any = items.findIndex((i) => !i.done);
    setAt(after >= 0 ? after : any >= 0 ? any : at);
  };

  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ←
        </button>
        <h1 className="mr-auto font-serif text-[22px]">{sheet.title}</h1>
        <span className="text-[14px] text-muted">
          {items.filter((i) => i.done && i.correct).length}/{items.length}
        </span>
      </header>

      <nav className="flex flex-wrap gap-1.5" aria-label="문항">
        {items.map((i, idx) => (
          <button
            key={i.problem}
            onClick={() => setAt(idx)}
            aria-label={`${i.number}번${i.done ? (i.correct ? " 맞음" : " 틀림") : ""}`}
            aria-current={idx === at}
            className={`h-9 min-w-9 rounded-full border px-2 text-[14px] ${idx === at ? "border-ink" : "border-line"} ${i.done ? (i.correct ? "bg-marigold text-night" : "bg-surface text-muted line-through") : ""}`}
          >
            {i.number}
          </button>
        ))}
      </nav>

      <ErrorLine error={error} />
      {item && (
        <Problem
          scratch={`${sheet.id}:${item.problem}`}
          key={item.problem}
          item={item}
          mask={sheet.mask}
          busy={busy}
          onHint={() => step(() => studentApi.hint(key, sheet.id, item.problem))}
          onAnswer={(given) => step(() => studentApi.answer(key, sheet.id, item.problem, given, Date.now() - shownAt.current))}
          onAsk={async (at, text) => {
            onError(null);
            try {
              const { ask } = await studentApi.ask(key, sheet.id, item.problem, at, text);
              setItems((list) => list.map((i) => (i.problem === item.problem ? { ...i, asks: [...i.asks, ask] } : i)));
              return true;
            } catch (caught) {
              onError(caught);
              return false;
            }
          }}
          onNext={finished ? undefined : nextOpen}
        />
      )}
      {finished && (
        <Button tone="quiet" className="w-full" onClick={onBack}>
          목록
        </Button>
      )}
    </div>
  );
}

function Problem({
  item,
  scratch,
  mask,
  busy,
  onHint,
  onAnswer,
  onAsk,
  onNext,
}: {
  item: ItemView;
  /** 연습장 필기를 이 기기에 둘 자리(시험지:문제). */
  scratch: string;
  mask: boolean;
  busy: boolean;
  onHint: () => void;
  onAnswer: (given: string) => void;
  onAsk: (step: number | null, text: string) => Promise<boolean>;
  onNext?: () => void;
}) {
  const [given, setGiven] = useState("");
  const [shownSteps, setShownSteps] = useState(1);
  const last = item.given[item.given.length - 1];
  const wrongOnce = !item.done && item.tries > 0;

  return (
    <article className="space-y-4">
      <div className="space-y-2 rounded-2xl border border-line bg-surface p-5">
        <p className="text-[13px] text-muted">
          {item.number}번 · {LEVEL[item.level]}
        </p>
        <p className="whitespace-pre-wrap text-[18px] leading-relaxed">{item.text}</p>
        {item.graph && (
          <GraphTool source={item.graph} locked={!item.done} className="mx-auto pt-2" onUse={!item.done && item.choices.length === 0 ? setGiven : undefined} />
        )}
      </div>
      <Scratch key={scratch} id={scratch} />

      {item.hints.length > 0 && (
        <ol className="space-y-1.5">
          {item.hints.map((h, i) => (
            <li key={i} className="rounded-xl border border-marigold/50 px-4 py-2.5 text-[15px]">
              <span className="mr-2 text-[13px] text-marigold">힌트 {i + 1}</span>
              {h}
            </li>
          ))}
        </ol>
      )}

      {!item.done && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (given.trim()) {
              onAnswer(given.trim());
              setGiven("");
            }
          }}
        >
          {item.choices.length > 0 ? (
            <div className="grid gap-2">
              {item.choices.map((c, i) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setGiven(c)}
                  aria-pressed={given === c}
                  className={`rounded-xl border px-4 py-3 text-left text-[16px] ${given === c ? "border-marigold bg-marigold/15" : "border-line"}`}
                >
                  <span className="mr-2 text-muted">{CHOICE[i]}</span>
                  {c}
                </button>
              ))}
            </div>
          ) : (
            <input className={`${inputClass} text-[18px]`} value={given} onChange={(e) => setGiven(e.target.value)} placeholder="답" aria-label="답" autoComplete="off" />
          )}
          {wrongOnce && (
            <p className="text-[14px] text-muted">
              {last} ✕ · 남은 기회 {item.triesLeft}
            </p>
          )}
          <div className="flex gap-2">
            {item.hintsTotal > item.hints.length && (
              <Button type="button" tone="quiet" disabled={busy || !item.canHint} onClick={onHint}>
                힌트 {item.hints.length + 1}/{item.hintsTotal}
              </Button>
            )}
            <Button className="flex-1" disabled={busy || !given.trim()}>
              제출
            </Button>
          </div>
        </form>
      )}

      {item.done && (
        <div className="space-y-3">
          <div className={`rounded-2xl p-4 ${item.correct ? "bg-marigold/15" : "bg-surface"}`}>
            <p className="text-[18px] font-semibold">{item.correct ? "맞음" : "틀림"}</p>
            <p className="text-[15px]">
              정답 <b>{item.answer}</b>
              {!item.correct && last && <span className="ml-3 text-muted">내 답 {last}</span>}
            </p>
          </div>
          {item.steps && item.steps.length > 0 && (
            <div className="space-y-2">
              <ol className="space-y-1.5">
                {item.steps.slice(0, shownSteps).map((s, i) => (
                  <li key={i} className="rounded-xl border border-line px-4 py-2.5 text-[15px] leading-relaxed">
                    <span className="mr-2 text-[13px] text-muted">{i + 1}</span>
                    {mask ? <Masked text={s} /> : s}
                  </li>
                ))}
              </ol>
              {shownSteps < item.steps.length && (
                <Button tone="quiet" className="h-10" onClick={() => setShownSteps(shownSteps + 1)}>
                  해설 {shownSteps + 1}/{item.steps.length}
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      <Questions asks={item.asks} steps={item.done ? (item.steps?.slice(0, shownSteps) ?? []) : []} onAsk={onAsk} />

      {item.done && onNext && (
        <Button className="w-full" onClick={onNext}>
          다음
        </Button>
      )}
    </article>
  );
}

/** 해설 속 숫자를 가려 두고, 누르면 그 숫자만 보인다. */
function Masked({ text }: { text: string }) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  return (
    <>
      {maskParts(text).map((part, i) =>
        !part.num || open.has(i) ? (
          <span key={i}>{part.text}</span>
        ) : (
          <button key={i} type="button" onClick={() => setOpen(new Set(open).add(i))} aria-label="숫자 보기" className="mx-0.5 inline-block min-w-7 rounded bg-line px-1.5 text-center text-line">
            {"0".repeat(Math.min(part.text.length, 4))}
          </button>
        ),
      )}
    </>
  );
}

const STATUS: Record<MyAsk["status"], string> = { open: "질문함", class: "수업에서 다룸", answered: "답장" };

/** 내 질문: 이 문제(또는 연 해설 단계)에 질문 달기, 강사 답 보기. */
function Questions({ asks, steps, onAsk }: { asks: MyAsk[]; steps: string[]; onAsk: (step: number | null, text: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  return (
    <section className="space-y-2">
      {asks.map((a) => (
        <div key={a.id} className="space-y-1 rounded-xl border border-line p-3 text-[15px]">
          <div className="flex items-center justify-between gap-2 text-[13px]">
            <span className="text-muted">{a.step === null ? "문제" : `해설 ${a.step + 1}단계`}</span>
            <span className={a.status === "open" ? "text-muted" : "text-marigold"}>{STATUS[a.status]}</span>
          </div>
          <p className="whitespace-pre-wrap">{a.text}</p>
          {a.reply && <p className="whitespace-pre-wrap rounded-lg bg-surface px-3 py-2 text-[14px]">{a.reply}</p>}
        </div>
      ))}
      {open ? (
        <form
          className="space-y-2 rounded-xl border border-line p-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim() || sending) return;
            setSending(true);
            const sent = await onAsk(at, text.trim());
            setSending(false);
            if (sent) {
              setText("");
              setOpen(false);
              setAt(null);
            }
          }}
        >
          {steps.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {[null, ...steps.map((_, i) => i)].map((i) => (
                <button
                  type="button"
                  key={String(i)}
                  aria-pressed={at === i}
                  onClick={() => setAt(i)}
                  className={`rounded-full border px-3 py-1 text-[13px] ${at === i ? "border-marigold text-marigold" : "border-line text-muted"}`}
                >
                  {i === null ? "문제" : `해설 ${i + 1}`}
                </button>
              ))}
            </div>
          )}
          <textarea
            className={`${inputClass} min-h-20 py-2 text-[15px]`}
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 300))}
            placeholder="궁금한 점"
            aria-label="질문"
          />
          <div className="flex gap-2">
            <Button type="button" tone="quiet" className="h-10" onClick={() => setOpen(false)}>
              닫기
            </Button>
            <Button className="h-10 flex-1" disabled={sending || !text.trim()}>
              보내기
            </Button>
          </div>
        </form>
      ) : (
        <button className="text-[14px] text-marigold" onClick={() => setOpen(true)}>
          질문 남기기
        </button>
      )}
    </section>
  );
}

/**
 * 수업 출결 번호 — 내 반에 출결이 열려 있을 때만 보인다(15초마다 확인). 강사가 띄운 4자리를 넣으면 출석(지각 시각이 지났으면 지각).
 */
function AttendCode({ studentKey: key, open: openAtLoad }: { studentKey: string; open: boolean }) {
  const [open, setOpen] = useState(openAtLoad);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<{ status: "in" | "late"; at: number } | null>(null);

  useEffect(() => {
    if (done) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      studentApi.attendState(key).then(
        (r) => setOpen(r.open),
        () => undefined,
      );
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [key, done]);

  if (done) {
    const time = new Date(done.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
    return (
      <div className="flex items-center justify-between rounded-2xl border border-marigold/60 bg-marigold/10 px-4 py-3">
        <span className="text-[16px] font-semibold">{done.status === "late" ? "지각" : "출석"}</span>
        <span className="text-[14px] text-muted">{time}</span>
      </div>
    );
  }
  if (!open) return null;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result = await studentApi.attend(key, code);
      setDone({ status: result.status, at: Date.now() });
    } catch (caught) {
      setError(caught);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border border-marigold/60 p-4">
      <div className="flex items-center gap-2">
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={4}
          placeholder="출결 번호"
          aria-label="출결 번호"
          className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 text-center text-[22px] font-semibold tracking-[0.3em] outline-none focus:border-marigold"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
          onKeyDown={(e) => e.key === "Enter" && code.length === 4 && void submit()}
        />
        <Button className="h-12 px-5" disabled={busy || code.length !== 4} onClick={() => void submit()}>
          출석
        </Button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/** ✏️ 연습장 — 문제 아래 손으로 푸는 칸. 이 기기 브라우저에만 둔다(서버에 안 올림, 문제마다). */
function Scratch({ id }: { id: string }) {
  const store = `learn-ink:${clientTenant() ?? "main"}:${id}`;
  const [open, setOpen] = useState(false);
  const [ink, setInk] = useState(() => {
    try {
      return typeof window !== "undefined" ? (window.localStorage.getItem(store) ?? "") : "";
    } catch {
      return "";
    }
  });
  const save = (next: string) => {
    setInk(next);
    try {
      if (next) window.localStorage.setItem(store, next);
      else window.localStorage.removeItem(store);
    } catch {
      /* 저장 못 하는 브라우저: 이 화면 동안만 */
    }
  };
  return open ? (
    <InkPad value={ink} onChange={save} aspect={4 / 3} tools={[0, 1, 2]} />
  ) : (
    <button className="text-[14px] text-marigold" onClick={() => setOpen(true)}>
      ✏️ 연습장{ink ? " ·" : ""}
    </button>
  );
}
