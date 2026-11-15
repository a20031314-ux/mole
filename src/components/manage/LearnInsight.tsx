"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { learnApi, type ClassCard, type ClassDetail, type GradeSheet, type Mark, type RecordRow, type StudentDetail } from "@/lib/learn/client";
import type { ConceptRef } from "@/lib/learn/diagnose";
import type { LearnOutline } from "@/lib/learn/rules";
import { Button, Chip, inputClass } from "../ui";
import { Section } from "./parts";
import { BatchView, SheetList, SheetMaker, SheetView } from "./LearnSheets";
import type { Sheet } from "@/lib/learn/client";

/**
 * 학습 탭의 "반" 화면: 반 카드 → 반(학생 프로필 카드·숙달도 표·채점하기) → 학생(리포트·회차별 채점 기록을 바로 고치기).
 * 학생이 앱에서 직접 푼 기록(M5)도 같은 풀이 기록으로 들어와 여기 그대로 보인다.
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;
type View =
  | { kind: "list" }
  | { kind: "class"; id: string }
  | { kind: "grade"; id: string }
  | { kind: "student"; id: string; from: string }
  | { kind: "make"; target: { student: string; name: string } | { classId: string; name: string }; back: View }
  | { kind: "batch"; sheets: Sheet[]; back: View }
  | { kind: "sheet"; id: string; back: View; label: string };

/** 숙달도 칸 색: 부족할수록 강조색이 진하다(토큰만 씀). */
function cellStyle(value: number | null | undefined): React.CSSProperties {
  if (value === null || value === undefined) return { background: "transparent" };
  const strength = Math.round(Math.max(0, Math.min(100, 100 - value)) * 0.9);
  return { background: `color-mix(in srgb, var(--marigold) ${strength}%, var(--surface))` };
}

const conceptName = (concepts: ConceptRef[], id: string | undefined) => concepts.find((c) => c.id === id)?.name ?? "";
const className = (outline: LearnOutline, id: string) => (id === "none" ? "반 없음" : (outline.classes.find((c) => c.id === id)?.name ?? ""));

export function Classes({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
  const [view, setView] = useState<View>({ kind: "list" });
  const names = Object.fromEntries(outline.students.map((s) => [s.id, s.name]));
  const openSheet = (id: string, back: View, label: string) => setView({ kind: "sheet", id, back, label });

  if (view.kind === "class") {
    const label = className(outline, view.id);
    return (
      <ClassView
        outline={outline}
        id={view.id}
        busy={busy}
        run={run}
        onBack={() => setView({ kind: "list" })}
        onGrade={() => setView({ kind: "grade", id: view.id })}
        onMake={() => setView({ kind: "make", target: { classId: view.id, name: label }, back: view })}
        onSheet={(id) => openSheet(id, view, label)}
        onStudent={(id) => setView({ kind: "student", id, from: view.id })}
      />
    );
  }
  if (view.kind === "grade") return <Grading outline={outline} classId={view.id} busy={busy} run={run} onBack={() => setView({ kind: "class", id: view.id })} />;
  if (view.kind === "student")
    return (
      <StudentView
        outline={outline}
        id={view.id}
        busy={busy}
        run={run}
        onBack={() => setView({ kind: "class", id: view.from })}
        onMake={() => setView({ kind: "make", target: { student: view.id, name: names[view.id] ?? "" }, back: view })}
        onSheet={(id) => openSheet(id, view, names[view.id] ?? "")}
      />
    );
  if (view.kind === "make")
    return (
      <SheetMaker
        outline={outline}
        target={view.target}
        busy={busy}
        run={run}
        onCancel={() => setView(view.back)}
        onMade={(sheets) =>
          sheets.length === 1 ? openSheet(sheets[0].id, view.back, view.target.name) : setView({ kind: "batch", sheets, back: view.back })
        }
      />
    );
  if (view.kind === "batch")
    return (
      <div className="space-y-4">
        <button className="text-[14px] text-marigold" onClick={() => setView(view.back)}>
          ← 돌아가기
        </button>
        <BatchView sheets={view.sheets} names={names} onOpen={(id) => openSheet(id, view, "시험지 묶음")} />
      </div>
    );
  if (view.kind === "sheet") return <SheetView id={view.id} busy={busy} run={run} onBack={() => setView(view.back)} backLabel={view.label} />;
  return <ClassList outline={outline} onOpen={(id) => setView({ kind: "class", id })} />;
}

// ── 반 목록 ─────────────────────────

function ClassList({ outline, onOpen }: { outline: LearnOutline; onOpen: (id: string) => void }) {
  const [data, setData] = useState<{ classes: ClassCard[]; concepts: ConceptRef[] } | null>(null);
  useEffect(() => {
    let alive = true;
    learnApi.classes().then(
      (next) => alive && setData(next),
      () => alive && setData({ classes: [], concepts: [] }),
    );
    return () => {
      alive = false;
    };
  }, [outline]);

  if (data === null) return <p className="text-muted">…</p>;
  if (data.classes.length === 0) return <p className="text-muted">반 없음</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {data.classes.map((c) => (
        <button key={c.id} onClick={() => onOpen(c.id)} className="space-y-2 rounded-2xl border border-line p-4 text-left transition hover:border-marigold">
          <div className="flex items-baseline justify-between">
            <span className="font-serif text-[20px]">{c.id === "none" ? "반 없음" : c.name}</span>
            <span className="text-[13px] text-muted">학생 {c.students}</span>
          </div>
          <div className="flex items-end justify-between">
            <span className="text-[32px] font-semibold leading-none">{c.avg ?? "-"}</span>
            <span className="text-[12px] text-muted">채점 {c.graded}명</span>
          </div>
          <p className="truncate text-[13px] text-muted">{c.weakest ? `${conceptName(data.concepts, c.weakest.concept)} ${c.weakest.mastery}` : "채점 기록 없음"}</p>
        </button>
      ))}
    </div>
  );
}

// ── 반 ─────────────────────────

function ClassView({
  outline,
  id,
  busy,
  run,
  onBack,
  onGrade,
  onMake,
  onSheet,
  onStudent,
}: {
  outline: LearnOutline;
  id: string;
  busy: boolean;
  run: Run;
  onBack: () => void;
  onGrade: () => void;
  onMake: () => void;
  onSheet: (id: string) => void;
  onStudent: (id: string) => void;
}) {
  const [data, setData] = useState<ClassDetail | null>(null);
  const [table, setTable] = useState(false);
  useEffect(() => {
    let alive = true;
    learnApi.classReport(id).then(
      (next) => alive && setData(next),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const used = data ? data.concepts.filter((c) => data.report.avg[c.id] !== undefined) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← 반 목록
        </button>
        <h2 className="mr-auto font-serif text-[24px]">{className(outline, id)}</h2>
        <Chip on={table} onClick={() => setTable(!table)}>
          표
        </Chip>
        <Button tone="quiet" className="h-10" onClick={onGrade}>
          채점하기
        </Button>
        <Button className="h-10" onClick={onMake}>
          시험지 만들기
        </Button>
      </div>
      {data === null ? (
        <p className="text-muted">…</p>
      ) : data.students.length === 0 ? (
        <p className="text-muted">학생 없음</p>
      ) : table ? (
        used.length === 0 ? (
          <p className="text-muted">채점 기록 없음</p>
        ) : (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="border-separate border-spacing-1 text-[13px]">
              <thead>
                <tr>
                  <th className="sticky left-0 bg-night" />
                  {used.map((c) => (
                    <th key={c.id} className="min-w-14 align-bottom font-normal text-muted">
                      <span className="block text-[11px]">{c.unit}</span>
                      {c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.report.rows.map((row) => (
                  <tr key={row.student}>
                    <th className="sticky left-0 bg-night pr-2 text-left font-normal">
                      <button className="max-w-28 truncate text-marigold" onClick={() => onStudent(row.student)}>
                        {data.students.find((s) => s.id === row.student)?.name}
                      </button>
                    </th>
                    {used.map((c) => (
                      <td key={c.id} className="h-9 rounded-lg text-center font-semibold" style={cellStyle(row.now[c.id])}>
                        {row.now[c.id] ?? <span className="text-line">·</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <th className="sticky left-0 bg-night pr-2 text-left font-normal text-muted">평균</th>
                  {used.map((c) => (
                    <td key={c.id} className="h-9 rounded-lg border border-line text-center">
                      {data.report.avg[c.id]}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.students.map((s) => {
            const sum = data.summaries[s.id];
            return (
              <button key={s.id} onClick={() => onStudent(s.id)} className="space-y-2 rounded-2xl border border-line p-4 text-left transition hover:border-marigold">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[17px] font-semibold">{s.name}</span>
                  <code className="text-[12px] tracking-widest text-muted">{s.code}</code>
                </div>
                <div className="flex items-end gap-2">
                  <span className="rounded-lg px-2 text-[28px] font-semibold leading-tight" style={cellStyle(sum?.avg)}>
                    {sum?.avg ?? "-"}
                  </span>
                  {sum?.delta !== null && sum?.delta !== undefined && sum.delta !== 0 && (
                    <span className="pb-1 text-[13px] text-muted">
                      {sum.delta > 0 ? "▲" : "▼"} {Math.abs(sum.delta)}
                    </span>
                  )}
                </div>
                <p className="truncate text-[13px] text-muted">
                  {sum?.weakest ? `${conceptName(data.concepts, sum.weakest.concept)} ${sum.weakest.mastery}` : "채점 기록 없음"}
                  {sum?.lastSession && ` · ${sum.lastSession}`}
                </p>
              </button>
            );
          })}
        </div>
      )}
      <Section title="시험지">
        <SheetList filter={{ classId: id }} busy={busy} run={run} onOpen={onSheet} />
      </Section>
    </div>
  );
}

// ── 학생 ─────────────────────────

function StudentView({
  outline,
  id,
  busy,
  run,
  onBack,
  onMake,
  onSheet,
}: {
  outline: LearnOutline;
  id: string;
  busy: boolean;
  run: Run;
  onBack: () => void;
  onMake: () => void;
  onSheet: (id: string) => void;
}) {
  const [data, setData] = useState<StudentDetail | null>(null);
  const load = useCallback(async () => setData(await learnApi.studentReport(id)), [id]);
  useEffect(() => {
    let alive = true;
    learnApi.studentReport(id).then(
      (next) => alive && setData(next),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  if (!data) return <p className="text-muted">…</p>;
  const { student, concepts, report, records } = data;
  const used = concepts.filter((c) => report.grid[c.id]?.some((v) => v !== null));
  const ref = (cid: string) => concepts.find((c) => c.id === cid);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← {className(outline, student.classId ?? "none")}
        </button>
        <h2 className="mr-auto font-serif text-[24px]">{student.name}</h2>
        <code className="rounded bg-surface px-2 py-1 text-[14px] tracking-widest">{student.code}</code>
        <Button className="h-10" onClick={onMake}>
          맞춤 시험지
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="리포트">
          <p className="rounded-xl bg-surface p-3 text-[15px] leading-relaxed">{report.sentence}</p>
          <p className="text-[13px] text-muted">
            풀이 {report.attempts} · 정답률 {report.correctRate ?? "-"}% · 회차 {report.sessions.length}
          </p>
          {report.sessions.length > 0 && <Trend sessions={report.sessions} values={report.trend} />}
          {report.weak.length > 0 && (
            <ul className="space-y-1.5">
              {report.weak.map((w) => (
                <li key={w.concept} className="flex justify-between rounded-xl bg-surface px-3 py-2 text-[14px]">
                  <span>
                    {ref(w.concept)?.name} <span className="text-[12px] text-muted">{ref(w.concept)?.unit}</span>
                  </span>
                  <span>
                    <b className="text-marigold">{w.mastery}</b>
                    {w.classAvg !== null && <span className="text-muted"> · 반 {w.classAvg}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="개념 × 회차">
          {used.length === 0 ? (
            <p className="text-muted">채점 기록 없음</p>
          ) : (
            <div className="-mx-1 overflow-x-auto px-1">
              <table className="border-separate border-spacing-1 text-[13px]">
                <thead>
                  <tr>
                    <th />
                    {report.sessions.map((s) => (
                      <th key={s} className="min-w-12 font-normal text-muted">
                        {s}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {used.map((c) => (
                    <tr key={c.id}>
                      <th className="pr-2 text-left font-normal">
                        {c.name} <span className="text-[11px] text-muted">{c.unit}</span>
                      </th>
                      {report.grid[c.id].map((v, i) => (
                        <td key={i} className="h-9 rounded-lg text-center font-semibold" style={cellStyle(v)}>
                          {v ?? <span className="text-line">·</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Records records={records} concepts={concepts} studentId={student.id} busy={busy} run={run} reload={load} />
        <Section title="시험지">
          <SheetList filter={{ student: student.id }} busy={busy} run={run} onOpen={onSheet} />
        </Section>
      </div>
    </div>
  );
}

/** 회차별 채점 기록. 칸을 누르면 그 자리에서 O ↔ X로 고친다. */
function Records({
  records,
  concepts,
  studentId,
  busy,
  run,
  reload,
}: {
  records: RecordRow[];
  concepts: ConceptRef[];
  studentId: string;
  busy: boolean;
  run: Run;
  reload: () => Promise<void>;
}) {
  const sessions = useMemo(() => {
    const out: { session: string; rows: RecordRow[] }[] = [];
    for (const r of records) {
      let group = out.find((g) => g.session === r.session);
      if (!group) out.push((group = { session: r.session, rows: [] }));
      group.rows.push(r);
    }
    return out;
  }, [records]);

  return (
    <Section title="채점 기록">
      {sessions.length === 0 ? (
        <p className="text-muted">채점 기록 없음</p>
      ) : (
        <ul className="space-y-3">
          {sessions.map(({ session, rows }) => {
            const byConcept = new Map<string, RecordRow[]>();
            for (const r of rows) byConcept.set(r.concept, [...(byConcept.get(r.concept) ?? []), r]);
            const right = rows.filter((r) => r.correct).length;
            return (
              <li key={session} className="space-y-2 rounded-xl bg-surface p-3">
                <div className="flex justify-between text-[14px]">
                  <b>{session}</b>
                  <span className="text-muted">
                    {right}/{rows.length}
                  </span>
                </div>
                {[...byConcept].map(([concept, list]) => (
                  <div key={concept} className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[13px] text-muted">{conceptName(concepts, concept)}</span>
                    {[...list]
                      .sort((a, b) => a.number - b.number)
                      .map((r) => (
                        <button
                          key={r.problem}
                          title={r.text}
                          disabled={busy}
                          aria-label={`${r.number}번 ${r.correct ? "맞음" : "틀림"}`}
                          onClick={() => run(() => learnApi.saveMarks(session, [{ student: studentId, problem: r.problem, correct: !r.correct }]), reload)}
                          className={`h-8 min-w-12 rounded-lg border px-2 text-[13px] ${r.correct ? "border-marigold text-marigold" : "border-line text-muted"}`}
                        >
                          {r.number} {r.correct ? "O" : "X"}
                        </button>
                      ))}
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function Trend({ sessions, values }: { sessions: string[]; values: (number | null)[] }) {
  const w = 320;
  const h = 140;
  const pad = 40;
  const step = sessions.length > 1 ? (w - pad * 2) / (sessions.length - 1) : 0;
  const x = (i: number) => (sessions.length > 1 ? pad + i * step : w / 2);
  const y = (v: number) => h - 24 - (v / 100) * (h - 44);
  const points = values.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="회차별 평균 숙달도">
      {[50, 100].map((v) => (
        <line key={v} x1="20" x2={w - 8} y1={y(v)} y2={y(v)} stroke="var(--line)" />
      ))}
      <polyline fill="none" stroke="var(--marigold)" strokeWidth="2.5" points={points.join(" ")} />
      {values.map((v, i) =>
        v === null ? null : (
          <g key={i}>
            <circle cx={x(i)} cy={y(v)} r="3.5" fill="var(--marigold)" />
            <text x={x(i)} y={y(v) - 8} textAnchor="middle" fontSize="10" fill="var(--ink)">
              {v}
            </text>
          </g>
        ),
      )}
      {sessions.map((s, i) => (
        <text key={s} x={x(i)} y={h - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
          {s.length > 8 ? s.slice(0, 8) + "…" : s}
        </text>
      ))}
    </svg>
  );
}

// ── 채점(반 하나) ─────────────────────────

type Cell = boolean | null;
const nextCell = (cell: Cell | undefined): Cell => (cell === undefined || cell === null ? true : cell === true ? false : null);

function Grading({ outline, classId, busy, run, onBack }: { outline: LearnOutline; classId: string; busy: boolean; run: Run; onBack: () => void }) {
  const [concept, setConcept] = useState(outline.units.find((u) => u.concepts.length)?.concepts[0]?.id ?? "");
  const [session, setSession] = useState("");
  const [sheet, setSheet] = useState<GradeSheet | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, Cell>>>({});
  const [saved, setSaved] = useState<string | null>(null);

  const apply = (next: GradeSheet) => {
    setSheet(next);
    setDraft(next.marks);
    setSaved(null);
  };
  const load = useCallback(async () => {
    if (!concept) return;
    const next = await learnApi.gradeSheet(classId, concept, session);
    setSheet(next);
    setDraft(next.marks);
    setSaved(null);
  }, [classId, concept, session]);

  useEffect(() => {
    if (!concept) return;
    let alive = true;
    learnApi.gradeSheet(classId, concept, session).then(
      (next) => alive && apply(next),
      () => alive && setSheet(null),
    );
    return () => {
      alive = false;
    };
    // 회차 이름은 입력 중에 매번 부르지 않고 "불러오기"로.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, concept]);

  const changes = useMemo(() => {
    if (!sheet) return [] as Mark[];
    const out: Mark[] = [];
    for (const student of sheet.students) {
      for (const problem of sheet.problems) {
        const before = sheet.marks[student.id]?.[problem.id];
        const after = draft[student.id]?.[problem.id];
        if ((before ?? null) !== (after ?? null)) out.push({ student: student.id, problem: problem.id, correct: after ?? null });
      }
    }
    return out;
  }, [sheet, draft]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← {className(outline, classId)}
        </button>
        <h2 className="mr-auto font-serif text-[24px]">채점</h2>
      </div>
      {!outline.units.some((u) => u.concepts.length) ? (
        <p className="text-muted">문제 없음</p>
      ) : (
        <Section title={className(outline, classId)}>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <select className={inputClass} value={concept} onChange={(e) => setConcept(e.target.value)} aria-label="개념">
              {outline.units.map((u) => (
                <optgroup key={u.id} label={u.name}>
                  {u.concepts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({u.counts[c.id] ?? 0})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <input className={inputClass} placeholder={sheet?.session ?? "회차"} value={session} onChange={(e) => setSession(e.target.value)} maxLength={40} aria-label="회차" />
            <Button tone="quiet" disabled={busy} onClick={() => run(load)}>
              불러오기
            </Button>
          </div>

          {sheet && (
            <>
              <p className="text-[13px] text-muted">
                회차 <b className="text-ink">{sheet.session}</b> · 학생 {sheet.students.length} · 문제 {sheet.problems.length}
              </p>
              {sheet.students.length === 0 || sheet.problems.length === 0 ? (
                <p className="text-muted">{sheet.students.length === 0 ? "학생 없음" : "문제 없음"}</p>
              ) : (
                <div className="-mx-1 overflow-x-auto px-1">
                  <table className="border-separate border-spacing-1 text-[14px]">
                    <thead>
                      <tr>
                        <th className="sticky left-0 bg-night" />
                        {sheet.problems.map((p, i) => (
                          <th key={p.id} title={p.text} className="w-9 text-center font-normal text-muted">
                            {i + 1}
                          </th>
                        ))}
                        <th className="pl-2 text-left font-normal text-muted">맞음</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sheet.students.map((s) => {
                        const row = draft[s.id] ?? {};
                        const right = Object.values(row).filter((v) => v === true).length;
                        return (
                          <tr key={s.id}>
                            <th className="sticky left-0 max-w-28 truncate bg-night pr-2 text-left font-normal">{s.name}</th>
                            {sheet.problems.map((p, i) => {
                              const cell = row[p.id];
                              return (
                                <td key={p.id}>
                                  <button
                                    aria-label={`${s.name} ${i + 1}번 ${cell === true ? "맞음" : cell === false ? "틀림" : "안 함"}`}
                                    className={`h-9 w-9 rounded-lg border text-[15px] font-semibold ${cell === true ? "border-marigold text-marigold" : cell === false ? "border-line bg-surface text-muted" : "border-line text-transparent"}`}
                                    onClick={() => setDraft({ ...draft, [s.id]: { ...row, [p.id]: nextCell(cell) } })}
                                  >
                                    {cell === true ? "O" : cell === false ? "X" : "·"}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="pl-2 text-muted">
                              {right}/{sheet.problems.length}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="flex items-center gap-3">
                <Button
                  className="flex-1 sm:flex-none sm:px-10"
                  disabled={busy || changes.length === 0}
                  onClick={() =>
                    run(async () => {
                      const result = await learnApi.saveMarks(sheet.session, changes);
                      await load();
                      setSaved(`${result.saved}칸 저장함`);
                    })
                  }
                >
                  {changes.length ? `${changes.length}칸 저장` : "저장"}
                </Button>
                {saved && <span className="text-[14px] text-muted">{saved}</span>}
              </div>
            </>
          )}
        </Section>
      )}
    </div>
  );
}
