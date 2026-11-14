"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { learnApi, type GradeSheet, type Mark } from "@/lib/learn/client";
import type { ClassReport, ConceptRef, StudentReport } from "@/lib/learn/diagnose";
import type { LearnOutline, Student } from "@/lib/learn/rules";
import { Button, Chip, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 학습 탭의 채점(학생 × 문제 O/X, 회차별)과 진단(반 숙달도 표 → 학생 리포트).
 * 학생이 앱에서 직접 푼 기록(M5)도 같은 풀이 기록으로 들어와 여기 그대로 보인다.
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;

/** 숙달도 칸 색: 부족할수록 강조색이 진하다(토큰만 씀). */
function cellStyle(value: number | null | undefined): React.CSSProperties {
  if (value === null || value === undefined) return { background: "transparent" };
  const strength = Math.round(Math.max(0, Math.min(100, 100 - value)) * 0.9);
  return { background: `color-mix(in srgb, var(--marigold) ${strength}%, var(--surface))` };
}

function ClassPicker({ outline, value, onChange }: { outline: LearnOutline; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Chip on={value === "all"} onClick={() => onChange("all")}>
        전체
      </Chip>
      {outline.classes.map((c) => (
        <Chip key={c.id} on={value === c.id} onClick={() => onChange(c.id)}>
          {c.name}
        </Chip>
      ))}
      {outline.students.some((s) => s.classId === null) && (
        <Chip on={value === "none"} onClick={() => onChange("none")}>
          반 없음
        </Chip>
      )}
    </div>
  );
}

// ── 채점 ─────────────────────────

type Cell = boolean | null;
const nextCell = (cell: Cell | undefined): Cell => (cell === undefined || cell === null ? true : cell === true ? false : null);

export function Grading({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
  const [classId, setClassId] = useState("all");
  const [concept, setConcept] = useState(outline.units.find((u) => u.concepts.length)?.concepts[0]?.id ?? "");
  const [session, setSession] = useState("");
  const [sheet, setSheet] = useState<GradeSheet | null>(null);
  const [draft, setDraft] = useState<Record<string, Record<string, Cell>>>({});
  const [saved, setSaved] = useState<string | null>(null);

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
      (next) => {
        if (!alive) return;
        setSheet(next);
        setDraft(next.marks);
        setSaved(null);
      },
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

  if (!outline.units.some((u) => u.concepts.length)) return <p className="text-muted">문제 없음</p>;

  return (
    <Section title="채점">
      <ClassPicker outline={outline} value={classId} onChange={setClassId} />
      <div className="flex gap-2">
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
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run(load);
        }}
      >
        <input className={inputClass} placeholder={sheet?.session ?? "회차"} value={session} onChange={(e) => setSession(e.target.value)} maxLength={40} aria-label="회차" />
        <Button tone="quiet" className="shrink-0" disabled={busy}>
          불러오기
        </Button>
      </form>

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
              className="flex-1"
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
  );
}

// ── 진단 ─────────────────────────

type ClassData = { students: Student[]; concepts: ConceptRef[]; report: ClassReport };
type StudentData = { student: Student; concepts: ConceptRef[]; report: StudentReport };

export function Diagnosis({ outline }: { outline: LearnOutline }) {
  const [classId, setClassId] = useState("all");
  const [data, setData] = useState<ClassData | null>(null);
  const [picked, setPicked] = useState<StudentData | null>(null);

  useEffect(() => {
    let alive = true;
    learnApi.classReport(classId).then(
      (next) => alive && setData(next),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [classId]);

  const open = async (id: string) => setPicked(await learnApi.studentReport(id));

  if (picked) return <StudentView data={picked} onBack={() => setPicked(null)} />;

  // 이 반에서 누군가 푼 개념만 칸으로.
  const used = data ? data.concepts.filter((c) => data.report.avg[c.id] !== undefined) : [];

  return (
    <Section title="진단">
      <ClassPicker outline={outline} value={classId} onChange={setClassId} />
      {data === null ? (
        <p className="text-muted">…</p>
      ) : used.length === 0 ? (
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
              {data.report.rows.map((row) => {
                const student = data.students.find((s) => s.id === row.student);
                return (
                  <tr key={row.student}>
                    <th className="sticky left-0 bg-night pr-2 text-left font-normal">
                      <button className="max-w-28 truncate text-marigold" onClick={() => void open(row.student)}>
                        {student?.name}
                      </button>
                    </th>
                    {used.map((c) => (
                      <td key={c.id} className="h-9 rounded-lg text-center font-semibold" style={cellStyle(row.now[c.id])}>
                        {row.now[c.id] ?? <span className="text-line">·</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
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
      )}
    </Section>
  );
}

function StudentView({ data, onBack }: { data: StudentData; onBack: () => void }) {
  const { student, concepts, report } = data;
  const used = concepts.filter((c) => report.grid[c.id]?.some((v) => v !== null));
  const name = (id: string) => concepts.find((c) => c.id === id);
  return (
    <Section title={student.name}>
      <button className="text-[14px] text-marigold" onClick={onBack}>
        ← 반으로
      </button>
      <p className="rounded-xl bg-surface p-3 text-[15px] leading-relaxed">{report.sentence}</p>
      <p className="text-[13px] text-muted">
        풀이 {report.attempts} · 정답률 {report.correctRate ?? "-"}% · 회차 {report.sessions.length}
      </p>

      {report.sessions.length > 0 && <Trend sessions={report.sessions} values={report.trend} />}

      {used.length > 0 && (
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

      {report.weak.length > 0 && (
        <ul className="space-y-1.5">
          {report.weak.map((w) => (
            <li key={w.concept} className="flex justify-between rounded-xl bg-surface px-3 py-2 text-[14px]">
              <span>
                {name(w.concept)?.name} <span className="text-[12px] text-muted">{name(w.concept)?.unit}</span>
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
