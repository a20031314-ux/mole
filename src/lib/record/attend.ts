/**
 * 출석부(기록 모듈) — 반 명단 학생 × 날짜 하나에 상태 하나. 앱·서버 공용, 순수. 날짜는 한국 날짜 "YYYYMMDD".
 *
 * 상태: 출석 · 지각 · 결석 · 사유(병결·대회 등, 출석률에서 뺀다).
 * 출석률 = (출석 + 지각) ÷ (출석 + 지각 + 결석). 셀 날이 없으면 null.
 * 유소년 학생은 앱 계정이 없으니(명단만) 예약·QR 출석(book 모듈) 대신 코치가 명단에서 찍는다.
 */

export type AttendStatus = "in" | "late" | "out" | "excused";
export const ATTEND_STATUSES: AttendStatus[] = ["in", "late", "out", "excused"];
export const ATTEND_LABELS: Record<AttendStatus, string> = { in: "출석", late: "지각", out: "결석", excused: "사유" };

/** 한 학생 한 달: 날짜 → 상태. */
export type AttendMonth = Record<string, AttendStatus>;
export type AttendStats = { in: number; late: number; out: number; excused: number; rate: number | null };

export const isAttendStatus = (value: unknown): value is AttendStatus => typeof value === "string" && (ATTEND_STATUSES as string[]).includes(value);

/** 한국 날짜 YYYYMMDD. */
export function seoulDay(now = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
}

/** 있는 날짜인지(2000~2099년). */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{6}$/.test(value)) return false;
  const y = Number(value.slice(0, 4));
  const m = Number(value.slice(4, 6));
  const d = Number(value.slice(6, 8));
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** 입력 날짜 → YYYYMMDD. 틀리거나 비면 오늘. 내일 이후는 오늘로(미리 찍지 않게). */
export function cleanDay(value: unknown, now = Date.now()): string {
  const today = seoulDay(now);
  return isDay(value) && value <= today ? value : today;
}

export const monthOf = (day: string) => day.slice(0, 6);

export function shiftDay(day: string, by: number): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)) + by));
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

export function prevMonth(month: string): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(4, 6));
  return m === 1 ? `${y - 1}12` : `${y}${String(m - 1).padStart(2, "0")}`;
}

/** "20261116" → "11/16(월)". */
export function dayLabel(day: string, weekday = true): string {
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
  const text = `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  return weekday ? `${text}(${"일월화수목금토"[date.getUTCDay()]})` : text;
}

export const monthLabel = (month: string) => `${Number(month.slice(4, 6))}월`;

export function attendStats(...months: (AttendMonth | null | undefined)[]): AttendStats {
  const stats: AttendStats = { in: 0, late: 0, out: 0, excused: 0, rate: null };
  for (const month of months) for (const status of Object.values(month ?? {})) if (isAttendStatus(status)) stats[status] += 1;
  const counted = stats.in + stats.late + stats.out;
  stats.rate = counted ? Math.round(((stats.in + stats.late) / counted) * 100) : null;
  return stats;
}

/** 보호자 알림 문장(사유는 알리지 않는다 → null). */
export function attendMessage(name: string, status: AttendStatus, at: number): string | null {
  const d = new Date(at + 9 * 3600_000);
  const time = `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  if (status === "in") return `${name} 학생이 출석했어요 · ${time}`;
  if (status === "late") return `${name} 학생이 지각했어요 · ${time}`;
  if (status === "out") return `${name} 학생이 오늘 수업에 오지 않았어요`;
  return null;
}
