"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  recordApi,
  recordParentUrl,
  type AttendSheet,
  type EntrySheet,
  type RecordClassCard,
  type RecordClassDetail,
  type RecordOutline,
  type RecordStudentDetail,
  type Share,
} from "@/lib/record/client";
import { better, formatValue, parseValue, rowsText, type RecordEvent, type Standard } from "@/lib/record/rules";
import { ATTEND_LABELS, ATTEND_STATUSES, dayLabel, shiftDay, type AttendStatus } from "@/lib/record/attend";
import { ATTEND_CELL, AttendCard } from "../record/AttendCard";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { RecordReport } from "../record/RecordReport";
import { Section, Tabs } from "./parts";
import { MiniButton, People } from "./Roster";

/**
 * 가게 관리자 "기록" 탭(기록 모듈이 켜진 가게 — 체대입시·유소년 스포츠·태권도):
 * 반(반 카드 → 학생 카드·표 → 학생 리포트·출석·목표·코치 한 줄·학부모 링크), 출석(반 × 날짜 출석부),
 * 기록 입력(반 × 종목 × 회차 표), 종목·기준표, 명단(학습 모듈과 같은 명단).
 */
type Sub = "classes" | "attend" | "entry" | "setup" | "people";
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;
type View = { kind: "list" } | { kind: "class"; id: string } | { kind: "student"; id: string; from: string };

const classLabel = (outline: RecordOutline, id: string) => (id === "none" ? "반 없음" : id === "all" ? "전체" : (outline.classes.find((c) => c.id === id)?.name ?? ""));

export function RecordAdmin() {
  const [sub, setSub] = useState<Sub>("classes");
  const [outline, setOutline] = useState<RecordOutline | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<View>({ kind: "list" });
  const [entryClass, setEntryClass] = useState<string | null>(null);

  const reload = useCallback(async () => setOutline(await recordApi.outline()), []);
  useEffect(() => {
    recordApi.outline().then(setOutline, setError);
  }, []);

  const run: Run = async (work, after) => {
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
  };

  return (
    <div className="space-y-4">
      <Tabs
        tabs={[
          { id: "classes", label: "반" },
          { id: "attend", label: "출석" },
          { id: "entry", label: "기록 입력" },
          { id: "setup", label: "종목 · 기준표" },
          { id: "people", label: "명단" },
        ]}
        value={sub}
        onChange={(next) => {
          setSub(next);
          if (next === "classes") setView({ kind: "list" });
        }}
      />
      <ErrorLine error={error} />
      {!outline ? (
        <p className="text-muted">…</p>
      ) : sub === "classes" ? (
        view.kind === "class" ? (
          <ClassView
            outline={outline}
            id={view.id}
            onBack={() => setView({ kind: "list" })}
            onStudent={(id) => setView({ kind: "student", id, from: view.id })}
            onEntry={() => {
              setEntryClass(view.id);
              setSub("entry");
            }}
          />
        ) : view.kind === "student" ? (
          <StudentView id={view.id} busy={busy} run={run} onBack={() => setView({ kind: "class", id: view.from })} />
        ) : (
          <ClassList outline={outline} onOpen={(id) => setView({ kind: "class", id })} />
        )
      ) : sub === "attend" ? (
        <Attend outline={outline} classId={entryClass} onClass={setEntryClass} busy={busy} run={run} />
      ) : sub === "entry" ? (
        <Entry outline={outline} classId={entryClass} onClass={setEntryClass} busy={busy} run={run} />
      ) : sub === "setup" ? (
        <Setup outline={outline} busy={busy} run={run} />
      ) : (
        <People outline={outline} api={recordApi} codes={false} busy={busy} run={run} />
      )}
    </div>
  );
}

// ── 반 목록 ─────────────────────────

function ClassList({ outline, onOpen }: { outline: RecordOutline; onOpen: (id: string) => void }) {
  const [data, setData] = useState<{ classes: RecordClassCard[]; events: RecordEvent[] } | null>(null);
  useEffect(() => {
    let alive = true;
    recordApi.classes().then(
      (next) => alive && setData(next),
      () => alive && setData({ classes: [], events: [] }),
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
        <button key={c.id} onClick={() => onOpen(c.id)} className="space-y-3 rounded-2xl border border-line p-4 text-left transition hover:border-marigold">
          <div className="flex items-baseline justify-between">
            <span className="font-serif text-[20px]">{c.name}</span>
            <span className="text-[13px] text-muted">
              학생 {c.students} · 기록 {c.measured}
            </span>
          </div>
          <ul className="space-y-1 text-[13px]">
            {data.events.slice(0, 4).map((e) => (
              <li key={e.id} className="flex justify-between gap-2">
                <span className="truncate text-muted">{e.name}</span>
                <span>{formatValue(c.averages[e.id], e)}</span>
              </li>
            ))}
          </ul>
          <p className="text-[12px] text-muted">{c.lastSession ? `마지막 ${c.lastSession}` : "기록 없음"}</p>
        </button>
      ))}
    </div>
  );
}

// ── 반 ─────────────────────────

/** 반 평균보다 좋으면 강조색, 나쁘면 옅게(토큰만). */
function cellStyle(event: RecordEvent, value: number | null | undefined, avg: number | null | undefined): React.CSSProperties {
  if (value === null || value === undefined || avg === null || avg === undefined) return {};
  if (better(event, value, avg)) return { background: "color-mix(in srgb, var(--marigold) 35%, var(--surface))" };
  if (better(event, avg, value)) return { background: "var(--surface)" };
  return { background: "color-mix(in srgb, var(--marigold) 12%, var(--surface))" };
}

function ClassView({ outline, id, onBack, onStudent, onEntry }: { outline: RecordOutline; id: string; onBack: () => void; onStudent: (id: string) => void; onEntry: () => void }) {
  const [data, setData] = useState<RecordClassDetail | null>(null);
  const [table, setTable] = useState(false);
  useEffect(() => {
    let alive = true;
    recordApi.classDetail(id).then(
      (next) => alive && setData(next),
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [id]);
  const eventOf = (eventId: string) => data?.events.find((e) => e.id === eventId);
  const standardName = (sid: string) => data?.standards.find((s) => s.id === sid)?.name ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← 반 목록
        </button>
        <h2 className="mr-auto font-serif text-[24px]">{classLabel(outline, id)}</h2>
        <Chip on={table} onClick={() => setTable(!table)}>
          표
        </Chip>
        <Button className="h-10" onClick={onEntry}>
          기록 입력
        </Button>
      </div>
      {data === null ? (
        <p className="text-muted">…</p>
      ) : data.cards.length === 0 ? (
        <p className="text-muted">학생 없음</p>
      ) : table ? (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="border-separate border-spacing-1 text-[13px]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-night" />
                {data.events.map((e) => (
                  <th key={e.id} className="min-w-20 align-bottom font-normal text-muted">
                    {e.name}
                    <span className="block text-[11px]">
                      {e.unit}
                      {e.better === "down" ? " ↓" : ""}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.cards.map((card) => (
                <tr key={card.id}>
                  <th className="sticky left-0 bg-night pr-2 text-left font-normal">
                    <button className="max-w-28 truncate text-marigold" onClick={() => onStudent(card.id)}>
                      {card.name}
                    </button>
                  </th>
                  {data.events.map((e) => (
                    <td key={e.id} className="h-9 rounded-lg px-2 text-center font-semibold" style={cellStyle(e, data.latest[card.id]?.[e.id], data.averages[e.id])}>
                      {data.latest[card.id]?.[e.id] ?? <span className="text-line">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
              <tr>
                <th className="sticky left-0 bg-night pr-2 text-left font-normal text-muted">평균</th>
                {data.events.map((e) => (
                  <td key={e.id} className="h-9 rounded-lg border border-line text-center">
                    {data.averages[e.id] ?? "-"}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.cards.map((card) => {
            const top = card.top ? eventOf(card.top.event) : null;
            return (
              <button key={card.id} onClick={() => onStudent(card.id)} className="space-y-2 rounded-2xl border border-line p-4 text-left transition hover:border-marigold">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[17px] font-semibold">{card.name}</span>
                  <span className="truncate text-[12px] text-muted">{card.score ? standardName(card.score.standard) : ""}</span>
                </div>
                <p className="flex items-end gap-1.5">
                  {card.score ? (
                    <>
                      <span className="text-[28px] font-semibold leading-tight">{card.score.total}</span>
                      <span className="pb-1 text-[13px] text-muted">/ {card.score.max}</span>
                    </>
                  ) : (
                    <span className="text-[28px] font-semibold leading-tight text-muted">-</span>
                  )}
                </p>
                <p className="truncate text-[13px] text-muted">
                  {top && card.top ? (
                    <>
                      {top.name} <span className="text-marigold">▲ {formatValue(card.top.change, top)}</span>
                    </>
                  ) : (
                    "변화 없음"
                  )}
                  {card.latestSession && ` · ${card.latestSession}`}
                </p>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── 학생 ─────────────────────────

function StudentView({ id, busy, run, onBack }: { id: string; busy: boolean; run: Run; onBack: () => void }) {
  const [data, setData] = useState<RecordStudentDetail | null>(null);
  const [note, setNote] = useState("");
  const [share, setShare] = useState<Share | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    Promise.all([recordApi.student(id), recordApi.share(id)]).then(
      ([detail, link]) => {
        if (!alive) return;
        setData(detail);
        setNote(detail.note?.text ?? "");
        setShare(link.share);
      },
      () => alive && setData(null),
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  const again = async () => setVersion((v) => v + 1);
  if (!data) return <p className="text-muted">…</p>;
  const standardName = data.standards.find((s) => s.id === data.target)?.name ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← {data.className || "반"}
        </button>
        <h2 className="mr-auto font-serif text-[26px]">{data.student.name}</h2>
        <select
          className="rounded-xl border border-line bg-surface px-3 py-2 text-[14px]"
          value={data.target ?? ""}
          disabled={busy}
          onChange={(e) => run(() => recordApi.setTarget(id, e.target.value || null), again)}
          aria-label="목표 기준표"
        >
          <option value="">목표 없음</option>
          {data.standards.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <RecordReport
        events={data.events}
        sessions={data.sessions}
        summaries={data.summaries}
        classAverages={data.classAverages}
        score={data.score}
        standardName={standardName}
        goals={data.goals}
        sentence={data.sentence}
        wide
      />

      <div className="max-w-md">
        <AttendCard attendance={data.attendance} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="코치 한 줄">
          <textarea className={`${inputClass} min-h-20`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} aria-label="코치 한 줄" />
          <div className="flex justify-end">
            <Button className="h-10" disabled={busy || note === (data.note?.text ?? "")} onClick={() => run(() => recordApi.setNote(id, note), again)}>
              저장
            </Button>
          </div>
        </Section>
        <Section title="학부모 리포트">
          {share ? (
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-3 py-2 text-[13px]">{recordParentUrl(share.key)}</code>
              <Button
                className="h-10"
                onClick={async () => {
                  await navigator.clipboard.writeText(recordParentUrl(share.key));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? "복사함" : "복사"}
              </Button>
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => recordApi.makeShare(id), again)}>
                새 링크
              </Button>
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => window.confirm("링크 끊기") && run(() => recordApi.removeShare(id), again)}>
                끊기
              </Button>
            </div>
          ) : share === null ? (
            <Button className="h-10" disabled={busy} onClick={() => run(() => recordApi.makeShare(id), again)}>
              링크 만들기
            </Button>
          ) : null}
        </Section>
      </div>

      {data.sessions.length > 0 && (
        <Section title="회차별 기록">
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-muted">
                  <th className="py-1 text-left font-normal">회차</th>
                  {data.events.map((e) => (
                    <th key={e.id} className="px-2 py-1 text-right font-normal">
                      {e.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {[...data.sessions].reverse().map((session) => {
                  const index = data.sessions.indexOf(session);
                  return (
                    <tr key={session}>
                      <td className="py-1.5">{session}</td>
                      {data.events.map((e) => (
                        <td key={e.id} className="px-2 py-1.5 text-right">
                          {formatValue(data.summaries.find((s) => s.event === e.id)?.series[index], e, false)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      )}
    </div>
  );
}

// ── 출석 ─────────────────────────

function Attend({ outline, classId, onClass, busy, run }: { outline: RecordOutline; classId: string | null; onClass: (id: string) => void; busy: boolean; run: Run }) {
  const groups = useMemo(() => [...outline.classes.map((c) => c.id), ...(outline.students.some((s) => s.classId === null) ? ["none"] : [])], [outline]);
  const current = classId && groups.includes(classId) ? classId : (groups[0] ?? null);
  const [day, setDay] = useState("");
  const [sheet, setSheet] = useState<AttendSheet | null>(null);
  const [draft, setDraft] = useState<Record<string, AttendStatus | null>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!current) return;
    let alive = true;
    recordApi.attendSheet(current, day).then(
      (next) => {
        if (!alive) return;
        setSheet(next);
        setDraft({});
      },
      () => alive && setSheet(null),
    );
    return () => {
      alive = false;
    };
  }, [current, day, version]);

  if (!current) return <p className="text-muted">반 없음</p>;
  const statusOf = (id: string) => (id in draft ? draft[id] : (sheet?.marks[id] ?? null));
  const changed = Object.keys(draft).length;
  const go = (by: number) => sheet && setDay(shiftDay(sheet.day, by));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((g) => (
          <Chip key={g} on={g === current} onClick={() => onClass(g)}>
            {classLabel(outline, g)}
          </Chip>
        ))}
      </div>
      {sheet === null ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button tone="quiet" className="h-10 w-10 px-0" onClick={() => go(-1)} aria-label="전날">
              ‹
            </Button>
            <span className="min-w-24 text-center text-[18px] font-semibold">{dayLabel(sheet.day)}</span>
            <Button tone="quiet" className="h-10 w-10 px-0" disabled={sheet.day >= sheet.today} onClick={() => go(1)} aria-label="다음날">
              ›
            </Button>
            {sheet.day !== sheet.today && (
              <Chip on={false} onClick={() => setDay("")}>
                오늘
              </Chip>
            )}
            <Button
              tone="quiet"
              className="ml-auto h-10"
              disabled={sheet.students.every((s) => statusOf(s.id) !== null)}
              onClick={() => setDraft({ ...draft, ...Object.fromEntries(sheet.students.filter((s) => statusOf(s.id) === null).map((s) => [s.id, "in" as const])) })}
            >
              모두 출석
            </Button>
          </div>
          {sheet.students.length === 0 ? (
            <p className="text-muted">학생 없음</p>
          ) : (
            <ul className="divide-y divide-line rounded-2xl border border-line">
              {sheet.students.map((s) => {
                const status = statusOf(s.id);
                const rate = sheet.month[s.id]?.rate;
                return (
                  <li key={s.id} className={`flex flex-wrap items-center gap-2 px-4 py-2.5 ${s.id in draft ? "bg-marigold/5" : ""}`}>
                    <span className="mr-auto min-w-0 truncate text-[15px]">
                      {s.name}
                      {rate !== null && rate !== undefined && <span className="ml-2 text-[12px] text-muted">{rate}%</span>}
                    </span>
                    <span className="flex gap-1">
                      {ATTEND_STATUSES.map((option) => (
                        <button
                          key={option}
                          aria-pressed={status === option}
                          className={`h-9 rounded-lg px-3 text-[14px] transition ${status === option ? ATTEND_CELL[option] : "border border-line text-muted hover:border-marigold"}`}
                          onClick={() => {
                            const next = status === option ? null : option;
                            const original = sheet.marks[s.id] ?? null;
                            const rest = { ...draft };
                            if (next === original) delete rest[s.id];
                            else rest[s.id] = next;
                            setDraft(rest);
                          }}
                        >
                          {ATTEND_LABELS[option]}
                        </button>
                      ))}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex items-center justify-end gap-3">
            {saved && <span className="text-[14px] text-muted">{saved}</span>}
            <Button
              disabled={busy || changed === 0}
              onClick={() =>
                run(async () => {
                  const result = await recordApi.saveAttendance(
                    sheet.day,
                    Object.entries(draft).map(([student, status]) => ({ student, status })),
                  );
                  setSaved(`${dayLabel(result.day, false)} · ${result.saved}명 저장`);
                  setVersion((v) => v + 1);
                })
              }
            >
              저장 {changed > 0 ? changed : ""}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// ── 기록 입력 ─────────────────────────

function Entry({ outline, classId, onClass, busy, run }: { outline: RecordOutline; classId: string | null; onClass: (id: string) => void; busy: boolean; run: Run }) {
  const groups = useMemo(() => [...outline.classes.map((c) => c.id), ...(outline.students.some((s) => s.classId === null) ? ["none"] : [])], [outline]);
  const current = classId && groups.includes(classId) ? classId : (groups[0] ?? null);
  const [session, setSession] = useState("");
  const [sheet, setSheet] = useState<EntrySheet | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!current) return;
    let alive = true;
    recordApi.entrySheet(current, session).then(
      (next) => {
        if (!alive) return;
        setSheet(next);
        setDraft({});
      },
      () => alive && setSheet(null),
    );
    return () => {
      alive = false;
    };
  }, [current, session, version]);

  if (!current) return <p className="text-muted">반 없음</p>;
  if (outline.events.length === 0) return <p className="text-muted">종목 없음</p>;
  const cell = (student: string, event: string) => `${student}:${event}`;
  const shown = (student: string, event: string) => draft[cell(student, event)] ?? (sheet?.values[student]?.[event]?.toString() ?? "");
  const invalid = Object.values(draft).some((v) => {
    const n = parseValue(v);
    return n !== null && Number.isNaN(n);
  });
  const changed = Object.keys(draft).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((g) => (
          <Chip key={g} on={g === current} onClick={() => onClass(g)}>
            {classLabel(outline, g)}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="회차">
          <input className={`${inputClass} py-2`} placeholder={sheet?.session ?? "오늘"} value={session} onChange={(e) => setSession(e.target.value)} maxLength={20} />
        </Field>
        {sheet?.sessions
          .slice(-5)
          .reverse()
          .map((s) => (
            <Chip key={s} on={s === sheet.session} onClick={() => setSession(s)}>
              {s}
            </Chip>
          ))}
      </div>
      {sheet === null ? (
        <p className="text-muted">…</p>
      ) : sheet.students.length === 0 ? (
        <p className="text-muted">학생 없음</p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="border-separate border-spacing-1 text-[14px]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-night" />
                {sheet.events.map((e) => (
                  <th key={e.id} className="min-w-24 align-bottom font-normal text-muted">
                    {e.name}
                    <span className="block text-[11px]">{e.unit}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.students.map((s) => (
                <tr key={s.id}>
                  <th className="sticky left-0 bg-night pr-2 text-left font-normal">{s.name}</th>
                  {sheet.events.map((e) => {
                    const value = shown(s.id, e.id);
                    const n = parseValue(value);
                    const wrong = n !== null && Number.isNaN(n);
                    const dirty = cell(s.id, e.id) in draft;
                    return (
                      <td key={e.id}>
                        <input
                          inputMode="decimal"
                          aria-label={`${s.name} ${e.name}`}
                          className={`h-9 w-24 rounded-lg border bg-surface px-2 text-right outline-none focus:border-marigold ${wrong ? "border-rose" : dirty ? "border-marigold/60" : "border-line"}`}
                          value={value}
                          onChange={(ev) => setDraft({ ...draft, [cell(s.id, e.id)]: ev.target.value })}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex items-center justify-end gap-3">
        {saved && <span className="text-[14px] text-muted">{saved}</span>}
        <Button
          disabled={busy || changed === 0 || invalid}
          onClick={() =>
            run(async () => {
              const rows = Object.entries(draft).map(([key, value]) => {
                const [student, event] = key.split(":");
                return { student, event, value: value.trim() ? value : null };
              });
              const result = await recordApi.saveEntries(sheet?.session ?? session, rows);
              setSaved(`${result.session} · ${result.saved}칸 저장`);
              setVersion((v) => v + 1);
            })
          }
        >
          저장 {changed > 0 ? changed : ""}
        </Button>
      </div>
    </div>
  );
}

// ── 종목 · 기준표 ─────────────────────────

function Setup({ outline, busy, run }: { outline: RecordOutline; busy: boolean; run: Run }) {
  const [editing, setEditing] = useState<Standard | "new" | null>(null);
  return (
    <div className="space-y-4">
      <Section title={`종목 ${outline.events.length}`}>
        <ul className="divide-y divide-line">
          {outline.events.map((e, i) => (
            <li key={e.id} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate text-[15px]">{e.name}</span>
              <span className="text-[13px] text-muted">
                {e.unit || "단위 없음"} · {e.better === "up" ? "클수록 좋음" : "작을수록 좋음"} · 소수 {e.digits}
              </span>
              <MiniButton label={`${e.name} 위로`} disabled={busy || i === 0} onClick={() => run(() => recordApi.moveEvent(e.id, -1))}>
                ↑
              </MiniButton>
              <MiniButton label={`${e.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${e.name} 지우기`) && run(() => recordApi.removeEvent(e.id))}>
                ✕
              </MiniButton>
            </li>
          ))}
        </ul>
        <EventForm busy={busy} run={run} />
      </Section>

      <Section title={`기준표 ${outline.standards.length}`}>
        {editing ? (
          <StandardForm events={outline.events} standard={editing === "new" ? null : editing} busy={busy} run={run} onDone={() => setEditing(null)} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {outline.standards.map((s) => (
                <li key={s.id} className="flex items-center gap-2 py-2">
                  <button className="min-w-0 flex-1 truncate text-left text-[15px] text-marigold" onClick={() => setEditing(s)}>
                    {s.name}
                  </button>
                  <span className="text-[13px] text-muted">종목 {Object.keys(s.rows).length}</span>
                  <MiniButton label={`${s.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${s.name} 지우기`) && run(() => recordApi.removeStandard(s.id))}>
                    ✕
                  </MiniButton>
                </li>
              ))}
            </ul>
            <Button tone="quiet" className="h-10" disabled={outline.events.length === 0} onClick={() => setEditing("new")}>
              기준표 추가
            </Button>
          </>
        )}
      </Section>
    </div>
  );
}

function EventForm({ busy, run }: { busy: boolean; run: Run }) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [dir, setDir] = useState<"up" | "down">("up");
  const [digits, setDigits] = useState<0 | 1 | 2>(0);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        void run(async () => {
          await recordApi.saveEvent({ name, unit, better: dir, digits });
          setName("");
          setUnit("");
        });
      }}
    >
      <span className="w-48">
        <input className={`${inputClass} py-2`} placeholder="종목" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </span>
      <span className="w-24">
        <input className={`${inputClass} py-2`} placeholder="단위" value={unit} maxLength={12} onChange={(e) => setUnit(e.target.value)} />
      </span>
      <Chip on={dir === "up"} onClick={() => setDir("up")}>
        클수록 좋음
      </Chip>
      <Chip on={dir === "down"} onClick={() => setDir("down")}>
        작을수록 좋음
      </Chip>
      <select className="rounded-xl border border-line bg-surface px-3 py-2 text-[14px]" value={digits} onChange={(e) => setDigits(Number(e.target.value) as 0 | 1 | 2)} aria-label="소수 자리">
        <option value={0}>정수</option>
        <option value={1}>소수 1자리</option>
        <option value={2}>소수 2자리</option>
      </select>
      <Button className="h-10" disabled={busy || !name.trim()}>
        추가
      </Button>
    </form>
  );
}

function StandardForm({ events, standard, busy, run, onDone }: { events: RecordEvent[]; standard: Standard | null; busy: boolean; run: Run; onDone: () => void }) {
  const [name, setName] = useState(standard?.name ?? "");
  const [rows, setRows] = useState<Record<string, string>>(() => Object.fromEntries(events.map((e) => [e.id, rowsText(standard?.rows[e.id])])));
  return (
    <div className="space-y-3">
      <Field label="이름">
        <input className={inputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {events.map((e) => (
          <Field key={e.id} label={`${e.name} · 값 점수`}>
            <textarea
              className={`${inputClass} min-h-28 font-mono text-[13px]`}
              placeholder={e.better === "up" ? "250 10\n240 9\n230 8" : "9.5 10\n9.8 9\n10.1 8"}
              value={rows[e.id] ?? ""}
              onChange={(ev) => setRows({ ...rows, [e.id]: ev.target.value })}
            />
          </Field>
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button tone="quiet" className="h-10" onClick={onDone}>
          닫기
        </Button>
        <Button className="h-10" disabled={busy || !name.trim()} onClick={() => run(() => recordApi.saveStandard({ id: standard?.id, name, rows }), async () => onDone())}>
          저장
        </Button>
      </div>
    </div>
  );
}
