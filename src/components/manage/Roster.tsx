"use client";

import { useState } from "react";
import { copyText } from "@/lib/copy";
import type { LearnClass, Student } from "@/lib/learn/rules";
import { Button, Chip, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 반·학생 명단(학습·기록 모듈이 같이 쓰는 learn:v1:classes·students). 고치는 API만 모듈마다 다르게 넘긴다.
 * codes: 입장 코드 보이기(학습 — 학생이 /learn에 들어올 때 씀).
 */
export type RosterApi = {
  addClass: (name: string) => Promise<unknown>;
  removeClass: (id: string) => Promise<unknown>;
  addStudents: (text: string, classId: string | null) => Promise<unknown>;
  updateStudent: (id: string, patch: { name?: string; classId?: string | null }) => Promise<unknown>;
  resetCode: (id: string) => Promise<unknown>;
  removeStudent: (id: string) => Promise<unknown>;
};
type Run = (work: () => Promise<unknown>) => Promise<void>;

export function MiniButton({ label, children, disabled, onClick }: { label: string; children: React.ReactNode; disabled?: boolean; onClick: () => unknown }) {
  return (
    <button aria-label={label} title={label} disabled={disabled} onClick={() => void onClick()} className="h-8 w-8 rounded-full text-[14px] text-muted hover:bg-surface disabled:opacity-30">
      {children}
    </button>
  );
}

export function AddRow({ placeholder, busy, onAdd }: { placeholder: string; busy: boolean; onAdd: (name: string) => Promise<void> }) {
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

export function People({ outline, api, codes = true, busy, run }: { outline: { classes: LearnClass[]; students: Student[] }; api: RosterApi; codes?: boolean; busy: boolean; run: Run }) {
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
              <MiniButton label={`${c.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${c.name} 지우기`) && run(() => api.removeClass(c.id))}>
                ✕
              </MiniButton>
            </span>
          ))}
        </div>
        <AddRow placeholder="반 이름" busy={busy} onAdd={(name) => run(() => api.addClass(name))} />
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
                await api.addStudents(roster, classId || null);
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
              await copyText(shown.map((s) => [s.name, className(s.classId), ...(codes ? [s.code] : [])].join("\t")).join("\n"));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "복사함" : codes ? "코드 복사" : "명단 복사"}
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
                  onChange={(e) => run(() => api.updateStudent(s.id, { classId: e.target.value || null }))}
                  aria-label={`${s.name} 반`}
                >
                  <option value="">반 없음</option>
                  {outline.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {codes && (
                  <>
                    <code className="rounded bg-surface px-2 py-1 text-[14px] tracking-widest">{s.code}</code>
                    <MiniButton label={`${s.name} 코드 바꾸기`} disabled={busy} onClick={() => window.confirm(`${s.name} 코드 바꾸기`) && run(() => api.resetCode(s.id))}>
                      ↻
                    </MiniButton>
                  </>
                )}
                <MiniButton label={`${s.name} 지우기`} disabled={busy} onClick={() => window.confirm(`${s.name} 지우기`) && run(() => api.removeStudent(s.id))}>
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
