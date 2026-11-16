"use client";

import { useEffect, useState } from "react";
import type { AttendSheet } from "@/lib/record/client";
import type { AttendApi, CodeOptions, CodeView } from "@/lib/record/attendClient";
import { ATTEND_LABELS, ATTEND_STATUSES, dayLabel, shiftDay, type AttendStatus } from "@/lib/record/attend";
import { Button, Chip, ErrorLine } from "../ui";
import { ATTEND_CELL } from "../record/AttendCard";

/**
 * 출석부(기록 "출석" 탭·학습 "출석" 탭이 같이 씀): 반 × 날짜, 학생마다 출석·지각·결석·사유, "모두 출석", 바꾼 학생만 저장.
 * 오늘이면 "출결 번호": 4자리 번호를 띄우고(30초마다 바뀌게 할 수 있음) 학생이 학생 화면에서 넣으면 출석 — 들어온 학생이 실시간으로 채워진다.
 */
export function AttendBoard({
  api,
  classes,
  unassigned,
  classId,
  onClass,
}: {
  api: AttendApi;
  classes: { id: string; name: string }[];
  /** 반 없는 학생이 있으면 "반 없음" 칩. */
  unassigned: boolean;
  classId: string | null;
  onClass: (id: string) => void;
}) {
  const groups = [...classes.map((c) => c.id), ...(unassigned ? ["none"] : [])];
  const label = (id: string) => (id === "none" ? "반 없음" : (classes.find((c) => c.id === id)?.name ?? ""));
  const current = classId && groups.includes(classId) ? classId : (groups[0] ?? null);
  const [day, setDay] = useState("");
  const [sheet, setSheet] = useState<AttendSheet | null>(null);
  const [draft, setDraft] = useState<Record<string, AttendStatus | null>>({});
  const [saved, setSaved] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [code, setCode] = useState<"closed" | "setup" | "panel">("closed");

  useEffect(() => {
    if (!current) return;
    let alive = true;
    api.sheet(current, day).then(
      (next) => {
        if (!alive) return;
        setSheet(next);
        setDraft({});
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [api, current, day, version]);

  if (!current) return <p className="text-muted">반 없음</p>;
  const statusOf = (id: string) => (id in draft ? draft[id] : (sheet?.marks[id] ?? null));
  const changed = Object.keys(draft).length;
  const go = (by: number) => sheet && setDay(shiftDay(sheet.day, by));

  async function save() {
    if (!sheet) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.save(
        sheet.day,
        Object.entries(draft).map(([student, status]) => ({ student, status })),
      );
      setSaved(`${dayLabel(result.day, false)} · ${result.saved}명 저장`);
      setVersion((v) => v + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  async function openCode() {
    setError(null);
    try {
      const { view } = await api.codeView(current!);
      setCode(view?.open ? "panel" : "setup");
    } catch (caught) {
      setError(caught);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((g) => (
          <Chip key={g} on={g === current} onClick={() => onClass(g)}>
            {label(g)}
          </Chip>
        ))}
      </div>
      <ErrorLine error={error} />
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
            <span className="ml-auto flex flex-wrap gap-2">
              {sheet.day === sheet.today && current !== "none" && (
                <Button className="h-10" onClick={() => void openCode()}>
                  출결 번호
                </Button>
              )}
              <Button
                tone="quiet"
                className="h-10"
                disabled={sheet.students.every((s) => statusOf(s.id) !== null)}
                onClick={() => setDraft({ ...draft, ...Object.fromEntries(sheet.students.filter((s) => statusOf(s.id) === null).map((s) => [s.id, "in" as const])) })}
              >
                모두 출석
              </Button>
            </span>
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
            <Button disabled={busy || changed === 0} onClick={() => void save()}>
              저장 {changed > 0 ? changed : ""}
            </Button>
          </div>
        </>
      )}
      {code === "setup" && (
        <CodeSetup
          className={label(current)}
          onCancel={() => setCode("closed")}
          onStart={async (options) => {
            setError(null);
            try {
              await api.codeStart(current, options);
              setCode("panel");
            } catch (caught) {
              setError(caught);
              setCode("closed");
            }
          }}
        />
      )}
      {code === "panel" && (
        <CodePanel
          api={api}
          classId={current}
          className={label(current)}
          onClose={() => {
            setCode("closed");
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

// ── 출결 번호 ─────────────────────────

function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-night" role="dialog">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col gap-6 px-6 py-8">{children}</div>
    </div>
  );
}

function CodeSetup({ className, onCancel, onStart }: { className: string; onCancel: () => void; onStart: (options: CodeOptions) => Promise<void> }) {
  const [minutes, setMinutes] = useState(10);
  const [lateAfter, setLateAfter] = useState(5);
  const [rotate, setRotate] = useState(true);
  const [busy, setBusy] = useState(false);
  return (
    <Overlay>
      <div className="flex items-center justify-between">
        <h2 className="font-serif text-[28px]">{className} 출결</h2>
        <button className="text-[15px] text-muted" onClick={onCancel}>
          닫기
        </button>
      </div>
      <div className="max-w-md space-y-6">
        <section className="space-y-2">
          <h3 className="text-[14px] text-muted">열어 둘 시간</h3>
          <div className="flex flex-wrap gap-2">
            {[5, 10, 15, 30].map((m) => (
              <Chip key={m} on={minutes === m} onClick={() => setMinutes(m)}>
                {m}분
              </Chip>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="text-[14px] text-muted">지각</h3>
          <div className="flex flex-wrap gap-2">
            {[0, 3, 5, 10].map((m) => (
              <Chip key={m} on={lateAfter === m} onClick={() => setLateAfter(m)}>
                {m === 0 ? "없음" : `${m}분 뒤부터`}
              </Chip>
            ))}
          </div>
        </section>
        <section className="space-y-2">
          <h3 className="text-[14px] text-muted">번호</h3>
          <div className="flex flex-wrap gap-2">
            <Chip on={rotate} onClick={() => setRotate(true)}>
              30초마다 바뀜
            </Chip>
            <Chip on={!rotate} onClick={() => setRotate(false)}>
              고정
            </Chip>
          </div>
        </section>
        <Button
          className="w-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onStart({ minutes, lateAfter: Math.min(lateAfter, minutes), rotate });
            setBusy(false);
          }}
        >
          출결 시작
        </Button>
      </div>
    </Overlay>
  );
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const timeOf = (at: number) => new Date(at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });

function CodePanel({ api, classId, className, onClose }: { api: AttendApi; classId: string; className: string; onClose: () => void }) {
  const [view, setView] = useState<CodeView | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.codeView(classId).then(
        (r) => alive && setView(r.view),
        (caught) => alive && setError(caught),
      );
    void load();
    const poll = window.setInterval(load, 2000);
    const tick = window.setInterval(() => setNow(Date.now()), 500);
    return () => {
      alive = false;
      window.clearInterval(poll);
      window.clearInterval(tick);
    };
  }, [api, classId]);

  const open = Boolean(view?.open && now < view.endsAt);
  return (
    <Overlay>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-serif text-[28px]">{className} 출결</h2>
        <div className="flex gap-2">
          {open && (
            <Button
              tone="quiet"
              className="h-10"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  setView((await api.codeStop(classId)).view);
                } catch (caught) {
                  setError(caught);
                } finally {
                  setBusy(false);
                }
              }}
            >
              마감
            </Button>
          )}
          <Button tone="quiet" className="h-10" onClick={onClose}>
            닫기
          </Button>
        </div>
      </div>
      <ErrorLine error={error} />
      {!view ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          <section className="flex flex-col items-center gap-3 py-4">
            {open && view.code ? (
              <>
                <p className="font-mono text-[min(28vw,180px)] font-semibold leading-none tracking-[0.12em]">{view.code}</p>
                {view.rotate && view.nextAt && (
                  <div className="h-1.5 w-64 overflow-hidden rounded-full bg-surface" aria-hidden>
                    <div className="h-full rounded-full bg-marigold transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, ((view.nextAt - now) / 30_000) * 100))}%` }} />
                  </div>
                )}
                <p className="text-[16px] text-muted">
                  남은 시간 {clock(view.endsAt - now)}
                  {view.lateAt && now < view.lateAt && ` · 지각까지 ${clock(view.lateAt - now)}`}
                  {view.lateAt && now >= view.lateAt && " · 지금부터 지각"}
                </p>
              </>
            ) : (
              <p className="py-10 font-serif text-[40px] text-muted">마감</p>
            )}
            <p className="text-[22px]">
              <span className="font-semibold">{view.checkins.length}</span>
              <span className="text-muted"> / {view.total}</span>
            </p>
          </section>
          <div className="grid gap-4 md:grid-cols-2">
            <section className="space-y-2 rounded-2xl border border-line p-4">
              <h3 className="text-[14px] text-muted">들어옴</h3>
              <ul className="flex flex-wrap gap-2">
                {view.checkins.map((c) => (
                  <li key={c.id} className={`rounded-lg px-3 py-1.5 text-[15px] ${ATTEND_CELL[c.status]}`}>
                    {c.name} <span className="text-[12px] opacity-80">{timeOf(c.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
            <section className="space-y-2 rounded-2xl border border-line p-4">
              <h3 className="text-[14px] text-muted">아직</h3>
              <ul className="flex flex-wrap gap-2">
                {view.missing.map((m) => (
                  <li key={m.id} className="rounded-lg border border-line px-3 py-1.5 text-[15px] text-muted">
                    {m.name}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </>
      )}
    </Overlay>
  );
}
