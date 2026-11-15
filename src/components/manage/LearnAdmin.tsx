"use client";

import { useCallback, useEffect, useState } from "react";
import { learnApi, type ImportReport } from "@/lib/learn/client";
import { importTemplate, type Level, type LearnOutline, type Problem, type ProblemInput } from "@/lib/learn/rules";
import { Button, Chip, ErrorLine, Field, errorText, inputClass } from "../ui";
import { Section, Tabs } from "./parts";
import { Classes } from "./LearnInsight";
import { PlaySettings } from "./LearnPlaySettings";

/**
 * 가게 관리자 "학습" 탭(학습 모듈이 켜진 가게): 반(반 카드 → 학생 프로필 → 학생 리포트·채점 기록, 반에서 채점하기),
 * 문제은행(단원·개념·문제), 붙여넣기·CSV 가져오기, 명단(반 만들기·학생 추가·입장 코드),
 * 풀이(학생 화면 주소, 힌트·해설 공개 설정). 학생은 /learn에서 입장 코드로 푼다.
 */
type Sub = "classes" | "bank" | "import" | "people" | "play";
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

  const reload = useCallback(async () => setOutline(await learnApi.outline()), []);
  useEffect(() => {
    learnApi.outline().then(setOutline, setError);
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
          { id: "bank", label: `문제은행 ${outline ? outline.problemCount : ""}`.trim() },
          { id: "import", label: "가져오기" },
          { id: "people", label: `명단 ${outline ? outline.students.length : ""}`.trim() },
          { id: "play", label: "풀이" },
        ]}
        value={sub}
        onChange={setSub}
      />
      <ErrorLine error={error} />
      {outline === null ? (
        <p className="text-muted">…</p>
      ) : sub === "bank" ? (
        <Bank outline={outline} busy={busy} run={run} />
      ) : sub === "classes" ? (
        <Classes outline={outline} busy={busy} run={run} />
      ) : sub === "import" ? (
        <Import busy={busy} run={run} />
      ) : sub === "play" ? (
        <PlaySettings busy={busy} run={run} />
      ) : (
        <People outline={outline} busy={busy} run={run} />
      )}
    </div>
  );
}

type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;

// ── 문제은행 ─────────────────────────

function Bank({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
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
              key={editing === "new" ? "new" : editing.id}
              initial={editing === "new" ? null : editing}
              busy={busy}
              onCancel={() => setEditing(null)}
              onSave={(input) =>
                run(
                  () => learnApi.saveProblem({ ...input, unit: conceptUnit.id, concept }),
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
                    <p className="flex-1 whitespace-pre-wrap text-[15px]">{p.text}</p>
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

function MiniButton({ label, children, disabled, onClick }: { label: string; children: React.ReactNode; disabled?: boolean; onClick: () => unknown }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={() => void onClick()} className="h-8 w-8 rounded-full text-[14px] text-muted hover:bg-surface disabled:opacity-30">
      {children}
    </button>
  );
}

function AddRow({ placeholder, busy, onAdd }: { placeholder: string; busy: boolean; onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) void onAdd(name).then(() => setName(""));
      }}
    >
      <input className={`${inputClass} py-2`} placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      <Button className="h-10 shrink-0" disabled={busy || !name.trim()}>
        추가
      </Button>
    </form>
  );
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function ProblemForm({
  initial,
  busy,
  onSave,
  onCancel,
}: {
  initial: Problem | null;
  busy: boolean;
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

  return (
    <form
      className="space-y-3 rounded-xl border border-marigold/40 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ level, text, answer, choices: lines(choices), hints: hints.filter((h) => h.trim()), steps: lines(steps), source, ref: initial?.ref ?? "" });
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
        <Button className="flex-1" disabled={busy || !text.trim() || !answer.trim()}>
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
        placeholder={"단원\t개념\t난이도\t문제\t정답\t보기\t힌트1\t힌트2\t힌트3\t해설\t출처"}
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

function People({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
  const [roster, setRoster] = useState("");
  const [classId, setClassId] = useState<string>("");
  const [filter, setFilter] = useState<string>("all");
  const [copied, setCopied] = useState(false);
  const className = (id: string | null) => outline.classes.find((c) => c.id === id)?.name ?? "";
  const shown = outline.students.filter((s) => filter === "all" || (filter === "none" ? s.classId === null : s.classId === filter));

  return (
    <div className="space-y-4">
      <Section title="반">
        <div className="flex flex-wrap gap-2">
          {outline.classes.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-full border border-line py-1 pl-3.5 pr-1 text-[14px]">
              {c.name}
              <MiniButton label={`${c.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${c.name} 지우기`) && run(() => learnApi.removeClass(c.id))}>
                ✕
              </MiniButton>
            </span>
          ))}
        </div>
        <AddRow placeholder="반 이름" busy={busy} onAdd={(name) => run(() => learnApi.addClass(name))} />
      </Section>

      <Section title="학생 추가">
        <textarea className={`${inputClass} min-h-28`} placeholder={"이름\n이름, 반"} value={roster} onChange={(e) => setRoster(e.target.value)} aria-label="학생 명단" />
        <div className="flex gap-2">
          <select className={inputClass} value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="반">
            <option value="">반 없음</option>
            {outline.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <Button
            className="shrink-0"
            disabled={busy || !roster.trim()}
            onClick={() =>
              run(async () => {
                await learnApi.addStudents(roster, classId || null);
                setRoster("");
              })
            }
          >
            추가
          </Button>
        </div>
      </Section>

      <Section title={`학생 ${outline.students.length}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Chip on={filter === "all"} onClick={() => setFilter("all")}>
            전체
          </Chip>
          {outline.classes.map((c) => (
            <Chip key={c.id} on={filter === c.id} onClick={() => setFilter(c.id)}>
              {c.name}
            </Chip>
          ))}
          <Chip on={filter === "none"} onClick={() => setFilter("none")}>
            반 없음
          </Chip>
          <button
            className="ml-auto text-[14px] text-marigold disabled:opacity-40"
            disabled={shown.length === 0}
            onClick={async () => {
              await navigator.clipboard.writeText(shown.map((s) => `${s.name}\t${className(s.classId)}\t${s.code}`).join("\n"));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "복사함" : "코드 복사"}
          </button>
        </div>
        {shown.length === 0 ? (
          <p className="text-muted">학생 없음</p>
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate text-[15px]">{s.name}</span>
                <select
                  className="rounded-lg border border-line bg-surface px-2 py-1 text-[13px]"
                  value={s.classId ?? ""}
                  disabled={busy}
                  onChange={(e) => run(() => learnApi.updateStudent(s.id, { classId: e.target.value || null }))}
                  aria-label={`${s.name} 반`}
                >
                  <option value="">반 없음</option>
                  {outline.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <code className="rounded bg-surface px-2 py-1 text-[14px] tracking-widest">{s.code}</code>
                <MiniButton label={`${s.name} 코드 바꾸기`} disabled={busy} onClick={() => window.confirm(`${s.name} 코드 바꾸기`) && run(() => learnApi.resetCode(s.id))}>
                  ↻
                </MiniButton>
                <MiniButton label={`${s.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${s.name} 지우기`) && run(() => learnApi.removeStudent(s.id))}>
                  ✕
                </MiniButton>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
