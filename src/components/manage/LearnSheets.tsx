"use client";

import { useEffect, useMemo, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { learnApi, type Sheet, type SheetDetail } from "@/lib/learn/client";
import { KINDS, PRESETS, type Kind, type Ratio } from "@/lib/learn/compose";
import type { LearnOutline } from "@/lib/learn/rules";
import { Button, Chip, Field, inputClass } from "../ui";
import { Section } from "./parts";
import { SheetHints } from "./LearnPlaySettings";
import { GraphView } from "../learn/GraphView";

/**
 * 시험지(M3): 만들기(유형·비율·문항 수·이번 진도), 보기(문항마다 고른 이유), 그 자리 채점(O/X → 회차 = 시험지 이름), 인쇄(/learn/print).
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;

export const KIND_LABEL: Record<Kind, string> = { weak: "취약 보충", review: "복습", now: "이번 진도", chal: "도전" };
const PRESET_LABEL: Record<string, string> = { fill: "보충형", exam: "내신 대비형", top: "상위권형" };
const LEVEL_LABEL = ["", "기본", "중간", "심화"];
/** 몫 색: 강조색 진하기로만 나눈다(토큰). */
const KIND_SHADE: Record<Kind, number> = { weak: 100, review: 65, now: 40, chal: 20 };
export const kindStyle = (kind: Kind): React.CSSProperties => ({ background: `color-mix(in srgb, var(--marigold) ${KIND_SHADE[kind]}%, var(--surface))`, color: KIND_SHADE[kind] > 60 ? "var(--night)" : "var(--ink)" });

export function printUrl(by: { ids?: string[]; batch?: string }, answers: boolean): string {
  const query = new URLSearchParams();
  if (by.batch) query.set("batch", by.batch);
  if (by.ids) query.set("ids", by.ids.join(","));
  if (answers) query.set("answers", "1");
  return withTenantQuery(`/learn/print?${query.toString()}`);
}

// ── 만들기 ─────────────────────────

export function SheetMaker({
  outline,
  target,
  busy,
  run,
  onMade,
  onCancel,
}: {
  outline: LearnOutline;
  target: { student: string; name: string } | { classId: string; name: string };
  busy: boolean;
  run: Run;
  onMade: (sheets: Sheet[]) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState("fill");
  const [ratio, setRatio] = useState<Ratio>({ ...PRESETS.fill });
  const [count, setCount] = useState(10);
  const [now, setNow] = useState<string[]>([]);
  const [mode, setMode] = useState<"each" | "common">("each");
  const total = KINDS.reduce((sum, k) => sum + ratio[k], 0) || 1;
  const isClass = "classId" in target;

  return (
    <Section title={`${target.name} · 시험지 만들기`}>
      <Field label="시험지 이름 (채점 회차)">
        <input className={inputClass} placeholder="비우면 오늘 날짜" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
      </Field>
      {isClass && (
        <div className="flex flex-wrap gap-2">
          <Chip on={mode === "each"} onClick={() => setMode("each")}>
            학생마다 각자
          </Chip>
          <Chip on={mode === "common"} onClick={() => setMode("common")}>
            반 공통 한 장
          </Chip>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {Object.keys(PRESETS).map((id) => (
          <Chip
            key={id}
            on={preset === id}
            onClick={() => {
              setPreset(id);
              setRatio({ ...PRESETS[id] });
            }}
          >
            {PRESET_LABEL[id]}
          </Chip>
        ))}
        <Chip on={preset === "custom"} onClick={() => setPreset("custom")}>
          직접
        </Chip>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {KINDS.map((k) => (
          <label key={k} className="grid gap-1 rounded-xl bg-surface px-3 py-2 text-[13px] text-muted">
            {KIND_LABEL[k]}
            <b className="text-[20px] text-ink">{Math.round((ratio[k] / total) * 100)}%</b>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={ratio[k]}
              onChange={(e) => {
                setPreset("custom");
                setRatio({ ...ratio, [k]: Number(e.target.value) });
              }}
              aria-label={`${KIND_LABEL[k]} 비율`}
              className="accent-marigold"
            />
          </label>
        ))}
      </div>
      <div className="flex h-3 overflow-hidden rounded-full">
        {KINDS.map((k) => (
          <div key={k} style={{ ...kindStyle(k), width: `${(ratio[k] / total) * 100}%` }} />
        ))}
      </div>
      <Field label="문항 수">
        <input className={`${inputClass} w-28`} type="number" min={3} max={40} value={count} onChange={(e) => setCount(Number(e.target.value))} />
      </Field>
      <div className="space-y-2">
        <p className="text-[14px] text-muted">이번 진도</p>
        {outline.units.map((u) =>
          u.concepts.length === 0 ? null : (
            <div key={u.id} className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-muted">{u.name}</span>
              {u.concepts.map((c) => (
                <Chip key={c.id} on={now.includes(c.id)} onClick={() => setNow(now.includes(c.id) ? now.filter((x) => x !== c.id) : [...now, c.id])}>
                  {c.name}
                </Chip>
              ))}
            </div>
          ),
        )}
      </div>
      <div className="flex gap-2">
        <Button
          className="flex-1 sm:flex-none sm:px-10"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const base = { title, ratio, count, now };
              const result = isClass
                ? await learnApi.makeSheets({ ...base, mode, classId: target.classId })
                : await learnApi.makeSheets({ ...base, mode: "student", student: target.student });
              onMade(result.sheets);
            })
          }
        >
          만들기
        </Button>
        <Button tone="quiet" onClick={onCancel}>
          취소
        </Button>
      </div>
    </Section>
  );
}

// ── 묶음(반 학생마다) ─────────────────────────

export function BatchView({ sheets, names, onOpen }: { sheets: Sheet[]; names: Record<string, string>; onOpen: (id: string) => void }) {
  const batch = sheets[0]?.batch;
  return (
    <Section title={`${sheets[0]?.title ?? ""} · ${sheets.length}장`}>
      <div className="flex flex-wrap gap-2">
        <a className="inline-flex h-10 items-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night" href={printUrl({ batch }, false)} target="_blank" rel="noopener">
          모두 인쇄
        </a>
        <a className="inline-flex h-10 items-center rounded-full border border-line px-5 text-[15px]" href={printUrl({ batch }, true)} target="_blank" rel="noopener">
          정답지 포함 인쇄
        </a>
      </div>
      <ul className="divide-y divide-line">
        {sheets.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-2">
            <span className="flex-1 text-[15px]">{s.student ? names[s.student] : "반 공통"}</span>
            <KindBar sheet={s} />
            <button className="text-[14px] text-marigold" onClick={() => onOpen(s.id)}>
              보기
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function KindBar({ sheet }: { sheet: Sheet }) {
  const n = (k: Kind) => sheet.items.filter((i) => i.kind === k).length;
  return (
    <span className="flex gap-1 text-[12px]">
      {KINDS.filter((k) => n(k) > 0).map((k) => (
        <span key={k} className="rounded-full px-2 py-0.5" style={kindStyle(k)} title={KIND_LABEL[k]}>
          {n(k)}
        </span>
      ))}
    </span>
  );
}

// ── 시험지 한 장 ─────────────────────────

export function SheetView({ id, busy, run, onBack, backLabel }: { id: string; busy: boolean; run: Run; onBack: () => void; backLabel: string }) {
  const [sheet, setSheet] = useState<SheetDetail | null>(null);
  const [grading, setGrading] = useState(false);
  const [marks, setMarks] = useState<Record<string, boolean | undefined>>({});
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    learnApi.getSheets({ ids: [id] }).then(
      (r) => alive && setSheet(r.sheets[0] ?? null),
      () => alive && setSheet(null),
    );
    return () => {
      alive = false;
    };
  }, [id]);

  const counts = useMemo(() => (sheet ? KINDS.map((k) => [k, sheet.items.filter((i) => i.kind === k).length] as const) : []), [sheet]);
  if (!sheet) return <p className="text-muted">…</p>;
  const marked = Object.values(marks).filter((v) => v !== undefined).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← {backLabel}
        </button>
        <h2 className="mr-auto font-serif text-[24px]">
          {sheet.title}
          <span className="ml-2 text-[15px] text-muted">{sheet.studentName || "반 공통"}</span>
        </h2>
        <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]" href={printUrl({ ids: [sheet.id] }, false)} target="_blank" rel="noopener">
          인쇄
        </a>
        <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[14px]" href={printUrl({ ids: [sheet.id] }, true)} target="_blank" rel="noopener">
          정답지 포함
        </a>
        <SheetHints id={sheet.id} open={sheet.hintsOpen === true} busy={busy} run={run} />
        {sheet.student && (
          <Chip on={grading} onClick={() => setGrading(!grading)}>
            채점
          </Chip>
        )}
      </div>
      <div className="flex flex-wrap gap-2 text-[13px]">
        {counts
          .filter(([, n]) => n > 0)
          .map(([k, n]) => (
            <span key={k} className="rounded-full px-3 py-1" style={kindStyle(k)}>
              {KIND_LABEL[k]} {n}
            </span>
          ))}
        {sheet.short > 0 && <span className="rounded-full border border-line px-3 py-1 text-muted">문제 부족 {sheet.short}</span>}
      </div>
      <ol className="space-y-2">
        {sheet.items.map((item, i) => {
          const p = sheet.problems[item.problem];
          const mark = marks[item.problem];
          return (
            <li key={item.problem} className="rounded-xl bg-surface px-3 py-3">
              <div className="flex gap-3">
                <span className="w-6 shrink-0 text-[15px] font-semibold text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="whitespace-pre-wrap text-[15px]">{p.text}</p>
                  <GraphView source={p.graph} width={220} />
                  {p.choices.length > 0 && (
                    <p className="text-[14px] text-muted">
                      {p.choices.map((c, j) => `${"①②③④⑤⑥⑦⑧"[j]} ${c}`).join("   ")}
                    </p>
                  )}
                  <p className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
                    <span className="rounded-full px-2 py-0.5" style={kindStyle(item.kind)}>
                      {KIND_LABEL[item.kind]}
                    </span>
                    <span>{LEVEL_LABEL[item.level]}</span>
                    <span>{item.reason}</span>
                    <span>정답 {p.answer}</span>
                  </p>
                </div>
                {grading && (
                  <div className="flex shrink-0 gap-1">
                    {[true, false].map((v) => (
                      <button
                        key={String(v)}
                        aria-label={`${i + 1}번 ${v ? "맞음" : "틀림"}`}
                        onClick={() => setMarks({ ...marks, [item.problem]: mark === v ? undefined : v })}
                        className={`h-9 w-9 rounded-lg border text-[15px] font-semibold ${mark === v ? (v ? "border-marigold text-marigold" : "border-ink text-ink") : "border-line text-muted"}`}
                      >
                        {v ? "O" : "X"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {grading && sheet.student && (
        <div className="flex items-center gap-3">
          <Button
            className="flex-1 sm:flex-none sm:px-10"
            disabled={busy || marked === 0}
            onClick={() =>
              run(async () => {
                const list = Object.entries(marks)
                  .filter(([, v]) => v !== undefined)
                  .map(([problem, correct]) => ({ student: sheet.student!, problem, correct: correct as boolean }));
                const result = await learnApi.saveMarks(sheet.title, list);
                setSaved(`${result.session} · ${result.saved}문항 저장함`);
              })
            }
          >
            {marked ? `${marked}문항 저장` : "저장"}
          </Button>
          {saved && <span className="text-[14px] text-muted">{saved}</span>}
        </div>
      )}
    </div>
  );
}

// ── 목록 ─────────────────────────

export function SheetList({ filter, busy, run, onOpen }: { filter: { student?: string; classId?: string }; busy: boolean; run: Run; onOpen: (id: string) => void }) {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const key = JSON.stringify(filter);
  useEffect(() => {
    let alive = true;
    learnApi.sheets(JSON.parse(key)).then(
      (r) => alive && setSheets(r.sheets),
      () => alive && setSheets([]),
    );
    return () => {
      alive = false;
    };
  }, [key]);

  if (sheets === null) return <p className="text-muted">…</p>;
  if (sheets.length === 0) return <p className="text-muted">시험지 없음</p>;
  return (
    <ul className="divide-y divide-line">
      {sheets.map((s) => (
        <li key={s.id} className="flex items-center gap-3 py-2">
          <button className="min-w-0 flex-1 truncate text-left text-[15px]" onClick={() => onOpen(s.id)}>
            {s.title}
            <span className="ml-2 text-[13px] text-muted">{new Date(s.at).toLocaleDateString("ko-KR")}</span>
          </button>
          <KindBar sheet={s} />
          <button
            className="text-[13px] text-muted hover:text-ink"
            disabled={busy}
            onClick={() =>
              window.confirm(`${s.title} 지우기`) &&
              run(
                () => learnApi.removeSheet(s.id),
                async () => setSheets(sheets.filter((x) => x.id !== s.id)),
              )
            }
          >
            지우기
          </button>
        </li>
      ))}
    </ul>
  );
}
