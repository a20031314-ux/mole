"use client";

import { useEffect, useRef, useState } from "react";
import { SLOTS_PER_DAY, defaultWeek, paint, type Availability, type PresenceStatus, type SlotKind } from "@/lib/ideas/availability";
import { timeApi } from "@/lib/ideas/timeClient";
import { Button, Chip, ErrorLine, Field, inputClass } from "../../ui";
import { DAY_NAME, DAY_ORDER, KIND_CELL, KIND_LABEL, STATUS_LABEL, StatusDot, hhmm, localTimeZone, timeZones, whenLocal } from "./common";

/**
 * 내 시간표(프로필 타임라인) — 요일 7줄 × 30분 칸 48개를 끌어서 칠한다(업무·집중·개인·지우기), 시간대, 캘린더(iCal 비공개 주소) 연결.
 * 칠하기는 누른 칸과 지금 칸을 꼭짓점으로 한 네모(여러 요일을 한 번에).
 */
type Brush = SlotKind | "erase";
const BRUSHES: Brush[] = ["work", "focus", "personal", "erase"];
const SYNC_ERROR: Record<string, string> = { FETCH_FAILED: "캘린더를 읽지 못함", NOT_ICS: "캘린더 주소가 아님" };

export function WeekEditor() {
  const [avail, setAvail] = useState<Availability | null>(null);
  const [status, setStatus] = useState<PresenceStatus>("off");
  const [week, setWeek] = useState<string | null>(null);
  const [tz, setTz] = useState(localTimeZone());
  const [brush, setBrush] = useState<Brush>("work");
  const [calUrl, setCalUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const drag = useRef<{ base: string; day: number; slot: number } | null>(null);

  useEffect(() => {
    timeApi.me().then(
      (r) => {
        setAvail(r.avail);
        setStatus(r.status);
        setWeek(r.avail?.week ?? defaultWeek());
        if (r.avail?.tz) setTz(r.avail.tz);
        setCalUrl(r.avail?.calendarUrl ?? "");
      },
      setError,
    );
  }, []);

  async function run(work: () => Promise<{ avail: Availability | null }>) {
    setBusy(true);
    try {
      const r = await work();
      setAvail(r.avail);
      setError(null);
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const cellAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const cell = el?.closest<HTMLElement>("[data-slot]");
    return cell ? { day: Number(cell.dataset.day), slot: Number(cell.dataset.slot) } : null;
  };
  const apply = (to: { day: number; slot: number }) => {
    const from = drag.current;
    if (!from) return;
    const a = DAY_ORDER.indexOf(from.day);
    const b = DAY_ORDER.indexOf(to.day);
    let next = from.base;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i += 1) next = paint(next, DAY_ORDER[i], from.slot, to.slot, brush === "erase" ? null : brush);
    setWeek(next);
    setSaved(false);
  };

  if (!week) return <ErrorLine error={error} />;
  const changed = week !== (avail?.week ?? "") || tz !== (avail?.tz ?? "");

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-center gap-2 text-[14px]">
        <StatusDot status={status} />
        <span>{STATUS_LABEL[status]}</span>
      </div>
      <Field label="시간대">
        <select className={inputClass} value={tz} onChange={(e) => (setTz(e.target.value), setSaved(false))}>
          {timeZones(tz).map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex flex-wrap gap-2">
        {BRUSHES.map((b) => (
          <Chip key={b} on={brush === b} onClick={() => setBrush(b)}>
            <span className="flex items-center gap-1.5">
              {b !== "erase" && <span aria-hidden className={`inline-block h-3 w-3 rounded-sm ${KIND_CELL[b]}`} />}
              {b === "erase" ? "지우기" : KIND_LABEL[b]}
            </span>
          </Chip>
        ))}
      </div>

      <div
        className="grid select-none touch-none grid-cols-[2.5rem_repeat(7,1fr)] gap-x-1"
        onPointerDown={(e) => {
          const hit = cellAt(e.clientX, e.clientY);
          if (!hit) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { base: week, ...hit };
          apply(hit);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const hit = cellAt(e.clientX, e.clientY);
          if (hit) apply(hit);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <span />
        {DAY_ORDER.map((d) => (
          <span key={d} className="pb-1 text-center text-[12px] text-muted">
            {DAY_NAME[d]}
          </span>
        ))}
        <div className="relative">
          {Array.from({ length: 13 }, (_, i) => (
            <span key={i} className="absolute -translate-y-1/2 text-[10px] tabular-nums text-muted" style={{ top: `${(i * 4 * 100) / SLOTS_PER_DAY}%` }}>
              {hhmm(i * 4)}
            </span>
          ))}
        </div>
        {DAY_ORDER.map((d) => (
          <div key={d} className="flex flex-col overflow-hidden rounded-md border border-line">
            {Array.from({ length: SLOTS_PER_DAY }, (_, s) => {
              const code = week[d * SLOTS_PER_DAY + s];
              const kind = code === "w" ? "work" : code === "f" ? "focus" : code === "p" ? "personal" : null;
              return (
                <span
                  key={s}
                  data-day={d}
                  data-slot={s}
                  aria-label={`${DAY_NAME[d]} ${hhmm(s)} ${kind ? KIND_LABEL[kind] : ""}`}
                  className={`h-2.5 ${s % 2 ? "" : "border-t border-line/60"} ${kind ? KIND_CELL[kind] : ""}`}
                />
              );
            })}
          </div>
        ))}
      </div>

      <Button className="h-11 w-full" disabled={busy || !changed} onClick={async () => setSaved(await run(() => timeApi.save(tz, week)))}>
        {saved && !changed ? "저장됨" : "저장"}
      </Button>

      <div className="space-y-2 border-t border-line pt-4">
        <Field label="캘린더 iCal 비공개 주소">
          <input className={inputClass} value={calUrl} onChange={(e) => setCalUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button tone="quiet" className="h-10" disabled={busy || !calUrl.trim() || calUrl.trim() === avail?.calendarUrl} onClick={() => run(() => timeApi.calendar(calUrl.trim()))}>
            연결
          </Button>
          {avail?.calendarUrl && (
            <>
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => timeApi.sync())}>
                다시 가져오기
              </Button>
              <Button tone="danger" className="h-10" disabled={busy} onClick={async () => (await run(() => timeApi.calendar(""))) && setCalUrl("")}>
                끊기
              </Button>
            </>
          )}
          <a className="text-[13px] text-muted underline" href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer">
            구글 캘린더 설정 ↗
          </a>
        </div>
        {avail?.calendarUrl && (
          <p className="text-[13px] text-muted">
            {avail.syncError ? SYNC_ERROR[avail.syncError] ?? avail.syncError : avail.syncedAt ? `${whenLocal(avail.syncedAt)} · 일정 ${avail.busy.length}` : "가져오는 중"}
          </p>
        )}
      </div>
      <ErrorLine error={error} />
    </section>
  );
}
