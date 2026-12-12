"use client";

import { useCallback, useEffect, useState } from "react";
import { SLOTS_PER_DAY, cellKind, slotIndexAt, type SlotKind } from "@/lib/ideas/availability";
import { downloadIcs, timeApi, type Invite, type SlotView, type TeamMember, type TeamState } from "@/lib/ideas/timeClient";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../../ui";
import { BUSY_CELL, DAY_NAME, KIND_CELL, STATUS_LABEL, StatusDot, localTimeZone, whenLocal } from "./common";

/**
 * 팀 시간표(프로젝트 방 "일정" · 공간 블록 "팀 시간표") — 멤버 지금 상태, 고른 날의 멤버별 시간 띠(내 시간대로 맞춤)와 모두 되는 시간,
 * 회의 잡기(참석자·길이 → 추천 시각 → 잡기 → .ics·구글 캘린더), 잡힌 회의.
 * voiceBlock = 공간의 보이스룸 블록 id(있으면 잡는 회의의 회의실로).
 */
const SLOT_MS = 30 * 60_000;
const LENGTHS = [30, 60, 90, 120];

type Cell = SlotKind | "busy" | null;

function dayStart(offset: number, now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
}

function cellsOf(m: TeamMember, start: number): Cell[] {
  return Array.from({ length: SLOTS_PER_DAY }, (_, s) => {
    const t = start + s * SLOT_MS;
    if (m.busy.some((b) => b.start < t + SLOT_MS && t < b.end)) return "busy";
    return m.week && m.tz ? cellKind(m.week, slotIndexAt(t, m.tz)) : null;
  });
}

function localClock(tz: string | null, now: number): string {
  if (!tz) return "";
  try {
    return new Intl.DateTimeFormat("ko-KR", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(now));
  } catch {
    return "";
  }
}

export function TeamTime({ cardId, voiceBlock = null }: { cardId: string; voiceBlock?: string | null }) {
  const [state, setState] = useState<TeamState | null>(null);
  const [offset, setOffset] = useState(0);
  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    timeApi.team(cardId).then(
      (r) => alive && (setState(r), setError(null)),
      (caught) => alive && setError(caught),
    );
    const timer = setInterval(() => timeApi.team(cardId).then((r) => alive && setState(r), () => {}), 60_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [cardId, version]);

  if (!state) return <ErrorLine error={error} />;
  const myTz = localTimeZone();
  const start = dayStart(offset, state.now);
  const rows = state.members.map((m) => ({ m, cells: cellsOf(m, start) }));
  const known = rows.filter((r) => r.m.week);
  const together = Array.from({ length: SLOTS_PER_DAY }, (_, s) => known.length > 1 && known.every((r) => r.cells[s] === "work"));
  const nowSlot = offset === 0 ? Math.floor((state.now - start) / SLOT_MS) : -1;
  const dayBookings = state.bookings.filter((b) => b.end > start && b.start < start + 86_400_000);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setError(null);
      reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <ul className="space-y-2">
        {state.members.map((m) => (
          <li key={m.id} className="flex items-center gap-2.5 text-[14px]">
            <StatusDot status={m.status} />
            <span className="min-w-0 flex-1 truncate">
              {m.name}
              {m.me && <span className="text-muted"> · 나</span>}
            </span>
            {m.tz && m.tz !== myTz && <span className="text-[12px] tabular-nums text-muted">{localClock(m.tz, state.now)}</span>}
            <span className="text-[13px] text-muted">{m.week ? STATUS_LABEL[m.status] : "시간표 없음"}</span>
          </li>
        ))}
      </ul>

      <div className="space-y-3">
        <nav className="flex gap-2 overflow-x-auto [&_button]:shrink-0">
          {Array.from({ length: 7 }, (_, i) => {
            const d = new Date(dayStart(i, state.now));
            return (
              <Chip key={i} on={offset === i} onClick={() => setOffset(i)}>
                {i === 0 ? "오늘" : i === 1 ? "내일" : `${d.getMonth() + 1}/${d.getDate()}(${DAY_NAME[d.getDay()]})`}
              </Chip>
            );
          })}
        </nav>
        <div className="grid grid-cols-[4.5rem_1fr] items-center gap-x-2 gap-y-1.5">
          <span />
          <div className="relative h-3">
            {[0, 6, 12, 18].map((h) => (
              <span key={h} className="absolute text-[10px] tabular-nums text-muted" style={{ left: `${(h / 24) * 100}%` }}>
                {h}
              </span>
            ))}
          </div>
          {rows.map(({ m, cells }) => (
            <TimeBar key={m.id} label={m.name} cells={cells} nowSlot={nowSlot} />
          ))}
          {known.length > 1 && (
            <>
              <span className="truncate text-[12px] font-semibold">모두</span>
              <div className="relative flex h-4 overflow-hidden rounded-sm border border-marigold/50">
                {together.map((on, s) => (
                  <span key={s} className={`flex-1 ${on ? "bg-marigold" : ""}`} />
                ))}
                {dayBookings.map((b) => {
                  const a = Math.max(0, (b.start - start) / 86_400_000);
                  const z = Math.min(1, (b.end - start) / 86_400_000);
                  return <span key={b.id} title={b.title} className="absolute inset-y-0 border-2 border-ink" style={{ left: `${a * 100}%`, width: `${(z - a) * 100}%` }} />;
                })}
              </div>
            </>
          )}
        </div>
      </div>

      <Button className="h-11 w-full" onClick={() => setPlanning(true)}>
        회의 잡기
      </Button>

      {state.bookings.length > 0 && (
        <ul className="space-y-2">
          {state.bookings.map((b) => (
            <li key={b.id} className="rounded-xl border border-line px-4 py-3 text-[14px]">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{b.title}</span>
                <span className="tabular-nums text-muted">
                  {whenLocal(b.start)} · {Math.round((b.end - b.start) / 60_000)}분
                </span>
              </div>
              <p className="mt-1 truncate text-[13px] text-muted">{b.attendeeNames.join(" · ")}</p>
              <div className="mt-2 flex gap-2">
                <Button tone="quiet" className="h-9 text-[13px]" disabled={busy} onClick={() => run(async () => downloadIcs((await timeApi.ics(cardId, b.id)).ics, b.title))}>
                  캘린더
                </Button>
                {b.canCancel && (
                  <Button tone="danger" className="h-9 text-[13px]" disabled={busy} onClick={() => run(() => timeApi.cancel(cardId, b.id))}>
                    취소
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ErrorLine error={error} />

      {planning && (
        <Sheet open onClose={() => setPlanning(false)}>
          <Planner cardId={cardId} members={state.members} voiceBlock={voiceBlock} onBooked={reload} />
        </Sheet>
      )}
    </div>
  );
}

function TimeBar({ label, cells, nowSlot }: { label: string; cells: Cell[]; nowSlot: number }) {
  return (
    <>
      <span className="truncate text-[12px] text-muted">{label}</span>
      <div className="relative flex h-4 overflow-hidden rounded-sm border border-line">
        {cells.map((c, s) => (
          <span key={s} className={`flex-1 ${c === "busy" ? BUSY_CELL : c ? KIND_CELL[c] : ""}`} />
        ))}
        {nowSlot >= 0 && <span className="absolute inset-y-0 w-px bg-ink" style={{ left: `${(nowSlot / SLOTS_PER_DAY) * 100}%` }} />}
      </div>
    </>
  );
}

function Planner({ cardId, members, voiceBlock, onBooked }: { cardId: string; members: TeamMember[]; voiceBlock: string | null; onBooked: () => void }) {
  const [attendees, setAttendees] = useState<string[]>(members.map((m) => m.id));
  const [minutes, setMinutes] = useState(60);
  const [title, setTitle] = useState("");
  const [slots, setSlots] = useState<{ rows: SlotView[]; unknown: string[] } | null>(null);
  const [pick, setPick] = useState<SlotView | null>(null);
  const [done, setDone] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try {
      await work();
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }
  const toggle = (id: string) => {
    setAttendees((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
    setSlots(null);
    setPick(null);
  };

  if (done && pick) {
    return (
      <div className="space-y-4">
        <h3 className="font-serif text-[20px]">{title.trim() || "회의"}</h3>
        <p className="tabular-nums text-muted">
          {whenLocal(pick.start)} · {minutes}분
        </p>
        <div className="flex flex-wrap gap-2">
          <Button className="h-11" onClick={() => downloadIcs(done.ics, title.trim() || "회의")}>
            .ics 받기
          </Button>
          <a className="flex h-11 items-center rounded-full border border-line px-5 text-[15px]" href={done.google} target="_blank" rel="noreferrer">
            구글 캘린더 ↗
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="font-serif text-[20px]">회의 잡기</h3>
      <Field label="참석자">
        <div className="flex flex-wrap gap-2">
          {members.map((m) => (
            <Chip key={m.id} on={attendees.includes(m.id)} onClick={() => toggle(m.id)}>
              {m.name}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="길이">
        <div className="flex flex-wrap gap-2">
          {LENGTHS.map((n) => (
            <Chip key={n} on={minutes === n} onClick={() => (setMinutes(n), setSlots(null), setPick(null))}>
              {n}분
            </Chip>
          ))}
        </div>
      </Field>
      <Button
        tone="quiet"
        className="h-11 w-full"
        disabled={busy || attendees.length === 0}
        onClick={() =>
          run(async () => {
            const r = await timeApi.suggest(cardId, attendees, minutes);
            setSlots({ rows: r.slots, unknown: r.unknown });
            setPick(r.slots[0] ?? null);
          })
        }
      >
        겹치는 시간 찾기
      </Button>
      {slots && (
        <div className="space-y-2">
          {slots.rows.length === 0 && <p className="text-[14px] text-muted">7일 안에 겹치는 시간 없음</p>}
          {slots.rows.map((s) => (
            <button
              key={s.start}
              type="button"
              aria-pressed={pick?.start === s.start}
              onClick={() => setPick(s)}
              className={`flex w-full items-baseline justify-between gap-2 rounded-xl border px-4 py-3 text-left text-[14px] ${pick?.start === s.start ? "border-marigold" : "border-line"}`}
            >
              <span className="tabular-nums">{whenLocal(s.start)}</span>
              {s.missing.length > 0 && <span className="truncate text-[12px] text-muted">빠짐 {s.missing.join(" · ")}</span>}
            </button>
          ))}
          {slots.unknown.length > 0 && <p className="text-[12px] text-muted">시간표 없음 {slots.unknown.join(" · ")}</p>}
        </div>
      )}
      {pick && (
        <>
          <Field label="제목">
            <input className={inputClass} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="회의" />
          </Field>
          <Button
            className="h-11 w-full"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const r = await timeApi.book(cardId, { title: title.trim(), start: pick.start, minutes, attendees, ...(voiceBlock ? { voiceBlock } : {}) });
                setDone({ ics: r.ics, google: r.google });
                onBooked();
              })
            }
          >
            잡기
          </Button>
        </>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
