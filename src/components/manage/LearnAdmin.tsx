"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { learnApi, type ImportReport } from "@/lib/learn/client";
import { importTemplate, type Level, type LearnOutline, type Problem, type ProblemInput } from "@/lib/learn/rules";
import { Button, Chip, ErrorLine, Field, errorText, inputClass } from "../ui";
import { Section, Tabs } from "./parts";
import { AddRow, MiniButton, People } from "./Roster";
import { Classes } from "./LearnInsight";
import { PlaySettings } from "./LearnPlaySettings";
import { GraphView } from "../learn/GraphView";
import { GraphTool } from "../learn/GraphTool";
import { InkPad, inkToJpeg } from "../learn/InkPad";
import { parseGraph } from "@/lib/learn/graph";
import { photoToJpeg } from "@/lib/learn/photo";
import { SnapBoardView, draftOf } from "./LearnSnaps";
import { BooksView } from "./LearnBooks";
import { WordsView } from "./LearnWords";
import { attendApiFor } from "@/lib/record/attendClient";
import { AttendBoard } from "./AttendBoard";

/**
 * 가게 관리자 "학습" 탭(학습 모듈이 켜진 가게): 반(반 카드 → 학생 프로필 → 학생 리포트·채점 기록, 반에서 채점하기),
 * 문제은행(단원·개념·문제), 붙여넣기·CSV 가져오기, 명단(반 만들기·학생 추가·입장 코드),
 * 📘 교재(종이 교재 번호·정답표·회독 보기), 📗 단어(단어장 붙여넣기 → 단어 시험지), 풀이(학생 화면 주소, 힌트·해설 공개 설정), 그래프(수업 화면용 그래프 도구). 학생은 /learn에서 입장 코드로 푼다.
 */
type Sub = "classes" | "attend" | "bank" | "books" | "words" | "snaps" | "import" | "people" | "play" | "graph";
const attendApi = attendApiFor("/api/learn");
const LEVELS: { id: Level; label: string }[] = [
  { id: 1, label: "기본" },
  { id: 2, label: "중간" },
  { id: 3, label: "심화" },
];
const COLUMN_NAMES: Record<string, string> = { unit: "단원", concept: "개념", text: "문제", answer: "정답" };

function lineError(code: string): string {
  if (code.startsWith("NO_COLUMN:")) return `'${COLUMN_NAMES[code.slice(10)] ?? code.slice(10)}' 칸이 없어요`;
  if (code === "TOO_MANY_ROWS") return "한 번에 2,000줄까지예요";
  if (code === "NO_UNIT") return "단원이 비었어요";
  if (code === "NO_CONCEPT") return "개념이 비었어요";
  return errorText(new Error(code));
}

export function LearnAdmin() {
  const [sub, setSub] = useState<Sub>("classes");
  const [outline, setOutline] = useState<LearnOutline | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState(false);
  const [attendClass, setAttendClass] = useState<string | null>(null);

  const reload = useCallback(async () => setOutline(await learnApi.outline()), []);
  useEffect(() => {
    learnApi.outline().then(setOutline, setError);
    learnApi.ai().then((r) => setAi(r.enabled), () => setAi(false));
  }, []);

  /** 작업 → (화면 정리) → 단원·명단 다시 읽기. */
  async function run(work: () => Promise<unknown>, after?: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await after?.();
      await reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Tabs
        tabs={[
          { id: "classes", label: "반" },
          { id: "attend", label: "출석" },
          { id: "bank", label: `문제은행 ${outline ? outline.problemCount : ""}`.trim() },
          { id: "books", label: "📘 교재" },
          { id: "words", label: "📗 단어" },
          ...(ai ? [{ id: "snaps" as const, label: "📷 질문" }] : []),
          { id: "import", label: "가져오기" },
          { id: "people", label: `명단 ${outline ? outline.students.length : ""}`.trim() },
          { id: "play", label: "풀이" },
          { id: "graph", label: "그래프" },
        ]}
        value={sub}
        onChange={setSub}
      />
      <ErrorLine error={error} />
      {outline === null ? (
        <p className="text-muted">…</p>
      ) : sub === "attend" ? (
        <AttendBoard api={attendApi} classes={outline.classes} unassigned={outline.students.some((s) => s.classId === null)} classId={attendClass} onClass={setAttendClass} />
      ) : sub === "bank" ? (
        <Bank outline={outline} busy={busy} run={run} ai={ai} />
      ) : sub === "books" ? (
        <BooksView outline={outline} busy={busy} run={run} ai={ai} />
      ) : sub === "words" ? (
        <WordsView outline={outline} busy={busy} run={run} />
      ) : sub === "snaps" ? (
        <SnapBoardView outline={outline} busy={busy} run={run} />
      ) : sub === "classes" ? (
        <Classes outline={outline} busy={busy} run={run} />
      ) : sub === "import" ? (
        <Import busy={busy} run={run} />
      ) : sub === "play" ? (
        <PlaySettings busy={busy} run={run} />
      ) : sub === "graph" ? (
        <GraphTool width={640} />
      ) : (
        <People outline={outline} api={learnApi} busy={busy} run={run} />
      )}
    </div>
  );
}

type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;

// ── 문제은행 ─────────────────────────

function Bank({ outline, busy, run, ai }: { outline: LearnOutline; busy: boolean; run: Run; ai: boolean }) {
  const photo = useRef<HTMLInputElement>(null);
  const [unitName, setUnitName] = useState("");
  const [open, setOpen] = useState<string | null>(outline.units[0]?.id ?? null);
  const [concept, setConcept] = useState<string | null>(null);
  const [problems, setProblems] = useState<Problem[] | null>(null);
  const [editing, setEditing] = useState<Problem | "new" | null>(null);

  const loadProblems = useCallback(async (id: string) => setProblems((await learnApi.problems(id)).problems), []);
  const choose = (id: string | null) => {
    setConcept(id);
    setEditing(null);
    setProblems(null);
    if (id) void loadProblems(id).catch(() => setProblems([]));
  };

  const conceptUnit = outline.units.find((u) => u.concepts.some((c) => c.id === concept));
  const conceptName = conceptUnit?.concepts.find((c) => c.id === concept)?.name;

  return (
    <div className="space-y-4">
      <Section title="단원·개념">
        <ul className="space-y-2">
          {outline.units.map((unit, index) => (
            <li key={unit.id} className="rounded-xl border border-line">
              <div className="flex items-center gap-2 px-3 py-2">
                <button className="flex-1 text-left text-[15px]" onClick={() => setOpen(open === unit.id ? null : unit.id)} aria-expanded={open === unit.id}>
                  {unit.name}
                  <span className="ml-2 text-[13px] text-muted">{Object.values(unit.counts).reduce((a, b) => a + b, 0)}</span>
                </button>
                <MiniButton label="위로" disabled={busy || index === 0} onClick={() => run(() => learnApi.moveUnit(unit.id, -1))}>
                  ↑
                </MiniButton>
                <MiniButton label="아래로" disabled={busy || index === outline.units.length - 1} onClick={() => run(() => learnApi.moveUnit(unit.id, 1))}>
                  ↓
                </MiniButton>
                <MiniButton
                  label="이름 바꾸기"
                  disabled={busy}
                  onClick={() => {
                    const name = window.prompt("단원 이름", unit.name);
                    if (name) void run(() => learnApi.renameUnit(unit.id, name));
                  }}
                >
                  ✎
                </MiniButton>
                <MiniButton label="지우기" disabled={busy} onClick={() => window.confirm(`${unit.name} 지우기`) && run(() => learnApi.removeUnit(unit.id))}>
                  ✕
                </MiniButton>
              </div>
              {open === unit.id && (
                <div className="space-y-2 border-t border-line px-3 py-2">
                  <div className="flex flex-wrap gap-2">
                    {unit.concepts.map((c) => (
                      <Chip key={c.id} on={concept === c.id} onClick={() => choose(concept === c.id ? null : c.id)}>
                        {c.name} {unit.counts[c.id] ?? 0}
                      </Chip>
                    ))}
                  </div>
                  <AddRow placeholder="개념 이름" busy={busy} onAdd={(name) => run(() => learnApi.addConcept(unit.id, name))} />
                </div>
              )}
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (unitName.trim()) void run(() => learnApi.addUnit(unitName), async () => setUnitName(""));
          }}
        >
          <input className={inputClass} placeholder="단원 이름" value={unitName} onChange={(e) => setUnitName(e.target.value)} maxLength={60} />
          <Button className="shrink-0" disabled={busy || !unitName.trim()}>
            단원 추가
          </Button>
        </form>
      </Section>

      {concept && conceptUnit && (
        <Section title={`${conceptUnit.name} › ${conceptName}`}>
          <div className="flex flex-wrap gap-2">
            <Button className="h-10" disabled={busy} onClick={() => setEditing("new")}>
              문제 추가
            </Button>
            {ai && (
              <>
                <input
                  ref={photo}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  aria-label="사진"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file)
                      void run(async () => {
                        const { read } = await learnApi.readPhoto(await photoToJpeg(file));
                        setEditing(draftOf(read, conceptUnit.id, concept));
                      });
                  }}
                />
                <Button tone="quiet" className="h-10" disabled={busy} onClick={() => photo.current?.click()}>
                  📷 사진으로
                </Button>
              </>
            )}
            <Button
              tone="quiet"
              className="h-10"
              disabled={busy}
              onClick={() => {
                const name = window.prompt("개념 이름", conceptName);
                if (name) void run(() => learnApi.renameConcept(concept, name));
              }}
            >
              이름 바꾸기
            </Button>
            <Button
              tone="danger"
              className="h-10"
              disabled={busy}
              onClick={() => window.confirm(`${conceptName} 지우기`) && run(() => learnApi.removeConcept(concept), async () => choose(null))}
            >
              개념 지우기
            </Button>
          </div>
          {editing && (
            <ProblemForm
              key={editing === "new" ? "new" : editing.id || `photo-${editing.text.slice(0, 20)}`}
              initial={editing === "new" ? null : editing}
              busy={busy}
              ai={ai}
              onCancel={() => setEditing(null)}
              onSave={(input) =>
                run(
                  () => learnApi.saveProblem({ ...input, unit: conceptUnit.id, concept, ...(editing !== "new" && editing.id ? { id: editing.id } : {}) }),
                  async () => {
                    setEditing(null);
                    await loadProblems(concept);
                  },
                )
              }
            />
          )}
          {problems === null ? (
            <p className="text-muted">…</p>
          ) : problems.length === 0 ? (
            <p className="text-muted">문제 없음</p>
          ) : (
            <ol className="space-y-2">
              {problems.map((p, i) => (
                <li key={p.id} className="rounded-xl bg-surface px-3 py-2.5">
                  <div className="flex gap-2">
                    <span className="w-6 shrink-0 text-[13px] text-muted">{problems.length - i}</span>
                    <div className="flex-1 space-y-2">
                      <p className="whitespace-pre-wrap text-[15px]">{p.text}</p>
                      <GraphView source={p.graph} width={220} />
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 pl-8 text-[13px] text-muted">
                    <span>{LEVELS[p.level - 1].label}</span>
                    <span>
                      정답 <b className="text-ink">{p.answer}</b>
                    </span>
                    {p.choices.length > 0 && <span>보기 {p.choices.length}</span>}
                    <span>힌트 {p.hints.length}</span>
                    <span>해설 {p.steps.length}</span>
                    {p.source && <span>{p.source}</span>}
                    <span className="ml-auto flex gap-3">
                      <button className="text-marigold" onClick={() => setEditing(p)} disabled={busy}>
                        고치기
                      </button>
                      <button
                        className="text-muted hover:text-ink"
                        disabled={busy}
                        onClick={() =>
                          window.confirm("문제 지우기") &&
                          run(
                            () => learnApi.removeProblem(p.id),
                            () => loadProblems(concept),
                          )
                        }
                      >
                        지우기
                      </button>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Section>
      )}
    </div>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

export function ProblemForm({
  initial,
  busy,
  ai = false,
  onSave,
  onCancel,
}: {
  initial: Problem | null;
  busy: boolean;
  /** AI 키가 있으면 그래프 칸에 ✏️ 손그림(→ 그래프 글). */
  ai?: boolean;
  onSave: (input: Omit<ProblemInput, "unit" | "concept">) => void;
  onCancel: () => void;
}) {
  const [level, setLevel] = useState<Level>(initial?.level ?? 2);
  const [text, setText] = useState(initial?.text ?? "");
  const [answer, setAnswer] = useState(initial?.answer ?? "");
  const [choices, setChoices] = useState((initial?.choices ?? []).join("\n"));
  const [hints, setHints] = useState<string[]>([0, 1, 2].map((i) => initial?.hints[i] ?? ""));
  const [steps, setSteps] = useState((initial?.steps ?? []).join("\n"));
  const [source, setSource] = useState(initial?.source ?? "");
  const [graph, setGraph] = useState(initial?.graph ?? "");
  const graphErrors = graph.trim() ? parseGraph(graph).errors : [];

  return (
    <form
      className="space-y-3 rounded-xl border border-marigold/40 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ level, text, answer, choices: lines(choices), hints: hints.filter((h) => h.trim()), steps: lines(steps), source, ref: initial?.ref ?? "", graph });
      }}
    >
      <div className="flex gap-2">
        {LEVELS.map((l) => (
          <Chip key={l.id} on={level === l.id} onClick={() => setLevel(l.id)}>
            {l.label}
          </Chip>
        ))}
      </div>
      <Field label="문제">
        <textarea className={`${inputClass} min-h-24`} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} required />
      </Field>
      {ai && <SketchToGraph onRead={(g) => setGraph(g)} />}
      <Field label="그래프 (줄마다 하나, 비우면 없음)">
        <textarea
          className={`${inputClass} min-h-20 font-mono text-[13px]`}
          value={graph}
          onChange={(e) => setGraph(e.target.value)}
          maxLength={2000}
          placeholder={"범위 x -1~5, y -4~4\n곡선 y = x² - 4x + 1\n점 P(2, -3)"}
        />
      </Field>
      {graphErrors.length > 0 ? (
        <p className="text-[13px] text-rose">{graphErrors.map((e) => `${e.line}줄`).join(", ")}: {errorText(new Error("BAD_GRAPH"))}</p>
      ) : (
        <GraphView source={graph} width={260} />
      )}
      <Field label="정답">
        <input className={inputClass} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={200} required />
      </Field>
      <Field label="보기 (줄마다 하나, 비우면 단답형)">
        <textarea className={`${inputClass} min-h-20`} value={choices} onChange={(e) => setChoices(e.target.value)} />
      </Field>
      {hints.map((hint, i) => (
        <Field key={i} label={`힌트 ${i + 1}`}>
          <input className={inputClass} value={hint} onChange={(e) => setHints(hints.map((h, j) => (j === i ? e.target.value : h)))} maxLength={500} />
        </Field>
      ))}
      <Field label="해설 (줄마다 한 단계)">
        <textarea className={`${inputClass} min-h-20`} value={steps} onChange={(e) => setSteps(e.target.value)} />
      </Field>
      <Field label="출처">
        <input className={inputClass} value={source} onChange={(e) => setSource(e.target.value)} maxLength={60} />
      </Field>
      <div className="flex gap-2">
        <Button className="flex-1" disabled={busy || !text.trim() || !answer.trim() || graphErrors.length > 0}>
          저장
        </Button>
        <Button type="button" tone="quiet" onClick={onCancel}>
          취소
        </Button>
      </div>
    </form>
  );
}

// ── 가져오기 ─────────────────────────

function Import({ busy, run }: { busy: boolean; run: Run }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [result, setResult] = useState<ImportReport | null>(null);

  const download = () => {
    const url = URL.createObjectURL(new Blob([importTemplate()], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "문제_양식.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Section title="가져오기">
      <div className="flex flex-wrap gap-2">
        <Button tone="quiet" className="h-10" onClick={download}>
          양식 받기
        </Button>
        <label className="inline-flex h-10 cursor-pointer items-center rounded-full border border-line px-5 text-[15px] hover:bg-surface">
          파일 열기
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setText(await file.text());
              setPreview(null);
              setResult(null);
              event.target.value = "";
            }}
          />
        </label>
      </div>
      <textarea
        className={`${inputClass} min-h-48 font-mono text-[13px]`}
        placeholder={"단원\t개념\t난이도\t문제\t정답\t보기\t힌트1\t힌트2\t힌트3\t해설\t출처\t그래프"}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPreview(null);
          setResult(null);
        }}
        aria-label="붙여넣기"
      />
      <div className="flex gap-2">
        <Button tone="quiet" className="flex-1" disabled={busy || !text.trim()} onClick={() => run(async () => setPreview(await learnApi.importText(text, true)))}>
          미리 보기
        </Button>
        <Button
          className="flex-1"
          disabled={busy || !preview || preview.added === 0}
          onClick={() =>
            run(async () => {
              setResult(await learnApi.importText(text, false));
              setPreview(null);
              setText("");
            })
          }
        >
          {preview ? `${preview.added}문제 넣기` : "넣기"}
        </Button>
      </div>
      {(preview ?? result) && <ImportSummary report={(preview ?? result)!} done={!preview} />}
    </Section>
  );
}

function ImportSummary({ report, done }: { report: ImportReport; done: boolean }) {
  return (
    <div className="space-y-2 rounded-xl bg-surface p-3 text-[14px]">
      <p>
        {done ? "넣음" : "넣을 문제"} <b>{report.added}</b>
        {report.errors.length > 0 && (
          <>
            {" · "}
            <span className="text-rose">건너뜀 {report.errors.length}</span>
          </>
        )}
      </p>
      {report.newUnits.length > 0 && <p className="text-muted">새 단원: {report.newUnits.join(", ")}</p>}
      {report.newConcepts.length > 0 && <p className="text-muted">새 개념: {report.newConcepts.join(", ")}</p>}
      {report.errors.length > 0 && (
        <ul className="max-h-48 space-y-0.5 overflow-y-auto text-[13px] text-rose">
          {report.errors.map((e) => (
            <li key={`${e.line}-${e.error}`}>
              {e.line}줄: {lineError(e.error)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── 반·학생 ─────────────────────────

/**
 * ✏️ 손그림 → 문제 그래프: 화면에 대충 그리거나(필기) 종이에 그린 걸 찍으면 AI가 그래프 글로(아래 그래프 칸을 채움, 저장은 문제 저장 때).
 * 손그림은 서버에 남기지 않는다.
 */
function SketchToGraph({ onRead }: { onRead: (graph: string) => void }) {
  const [open, setOpen] = useState(false);
  const [ink, setInk] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [dropped, setDropped] = useState<number | null>(null);
  const photo = useRef<HTMLInputElement>(null);
  const read = async (image: string) => {
    setReading(true);
    setError(null);
    try {
      const r = await learnApi.readSketch(image);
      onRead(r.graph);
      setDropped(r.dropped);
      setOpen(false);
      setInk("");
    } catch (caught) {
      setError(caught);
    } finally {
      setReading(false);
    }
  };
  if (!open)
    return (
      <div className="flex items-center gap-3 text-[14px]">
        <button type="button" className="text-marigold" onClick={() => setOpen(true)}>
          ✏️ 손그림으로 그래프
        </button>
        {dropped !== null && dropped > 0 && <span className="text-muted">{dropped}줄 못 읽음</span>}
      </div>
    );
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <InkPad value={ink} onChange={setInk} aspect={1} tools={[0]} />
      <ErrorLine error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-10" disabled={reading || !ink} onClick={() => void read(inkToJpeg(ink))}>
          {reading ? "읽는 중…" : "그래프로"}
        </Button>
        <input
          ref={photo}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-label="손그림 사진"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void photoToJpeg(file).then(read, setError);
            e.target.value = "";
          }}
        />
        <Button type="button" tone="quiet" className="h-10" disabled={reading} onClick={() => photo.current?.click()}>
          📷 종이 그림
        </Button>
        <Button type="button" tone="quiet" className="ml-auto h-10" onClick={() => setOpen(false)}>
          닫기
        </Button>
      </div>
    </div>
  );
}
