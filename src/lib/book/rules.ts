/**
 * 예약·이용권·출석(`book` 모듈) — 저장소·화면이 같이 쓰는 순수 규칙. 시각은 모두 ms, 날짜·요일은 한국 시간.
 *
 * - 이용권 종류(PassProduct): 횟수권(N회, 유효 D일) 또는 기간권(D일 무제한). 가게 관리자가 정함.
 * - 회원 이용권(MemberPass): 종류에서 발급. 횟수권은 left가 줄어듦, 기간권은 left null.
 * - 시간표(Slot): 요일·시작 시각·길이·정원 — 주마다 같은 수업. 회차(session) = 시간표 + 날짜, id `<slot>.<YYYYMMDD>`.
 * - 예약하면 횟수권 1회 차감(취소 마감 전 취소하면 돌려줌, 노쇼는 그대로). 자리가 없으면 대기 → 누가 취소하면 앞 사람부터 자동 예약.
 * - 출석: 매장 QR(가게 출석 키)을 찍거나 관리자가 명단에서. 예약 없이 오면(자유 이용) 그때 1회 차감.
 */

export type PassKind = "count" | "period";

export type PassProduct = {
  id: string;
  name: string;
  kind: PassKind;
  /** 횟수권 횟수. 기간권은 null. */
  count: number | null;
  /** 유효 기간(일). */
  days: number;
  /** 원(표시용 — 결제는 이 모듈이 하지 않음). */
  price: number;
  active: boolean;
};

export type MemberPass = {
  id: string;
  productId: string;
  name: string;
  kind: PassKind;
  total: number | null;
  left: number | null;
  /** 쓸 수 있는 처음·끝(끝 날 23:59:59.999까지). */
  start: number;
  end: number;
  issuedAt: number;
  by: string;
  note: string;
};

export type Slot = {
  id: string;
  title: string;
  /** 0 = 일요일 … 6 = 토요일 */
  weekdays: number[];
  /** "HH:MM" */
  start: string;
  minutes: number;
  capacity: number;
  /** 강사·코치 이름(표시용). */
  staff: string;
  active: boolean;
};

export type BookSettings = {
  /** 수업 시작 몇 시간 전까지 취소하면 횟수를 돌려주는지. */
  cancelHours: number;
  /** 오늘부터 며칠 뒤 수업까지 예약을 받는지. */
  openDays: number;
  /** 자리가 없을 때 대기를 받는지. */
  waitlist: boolean;
};

export const DEFAULT_SETTINGS: BookSettings = { cancelHours: 3, openDays: 7, waitlist: true };

export type Booking = { account: string; at: number; passId: string | null; attended: number | null };
export type Waiter = { account: string; at: number };
export type SessionState = { booked: Booking[]; waiting: Waiter[] };

export type Session = { id: string; slotId: string; ymd: string; at: number; end: number; title: string; staff: string; capacity: number };

/** 회원 화면 회차 한 칸: 예약·대기 수와 내 상태. */
export type SessionCard = Session & { booked: number; waiting: number; mine: "booked" | "waiting" | null; open: boolean; refundable: boolean };

export type Visit = { account: string; at: number; sessionId: string | null; passId: string | null; via: "qr" | "staff" };

const DAY = 24 * 3600_000;
const KST = 9 * 3600_000;

/** 한국 날짜 YYYYMMDD. */
export function ymdOf(ms: number): string {
  return new Date(ms + KST).toISOString().slice(0, 10).replaceAll("-", "");
}

/** YYYYMMDD 한국 자정(ms). */
export function dayStart(ymd: string): number {
  return Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8))) - KST;
}

export function weekdayOf(ymd: string): number {
  return new Date(dayStart(ymd) + KST).getUTCDay();
}

export function isYmd(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{8}$/.test(value)) return false;
  return ymdOf(dayStart(value)) === value;
}

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function sessionId(slotId: string, ymd: string): string {
  return `${slotId}.${ymd}`;
}

/** 회차 id → 시간표·날짜. 시간표가 없거나 그 요일 수업이 아니면 null. */
export function sessionOf(id: string, slots: Slot[]): Session | null {
  const dot = id.lastIndexOf(".");
  if (dot < 1) return null;
  const slot = slots.find((s) => s.id === id.slice(0, dot));
  const ymd = id.slice(dot + 1);
  if (!slot || !isYmd(ymd) || !slot.weekdays.includes(weekdayOf(ymd))) return null;
  const at = dayStart(ymd) + minutesOf(slot.start) * 60_000;
  return { id, slotId: slot.id, ymd, at, end: at + slot.minutes * 60_000, title: slot.title, staff: slot.staff, capacity: slot.capacity };
}

/** from 날짜부터 days일 동안의 회차(켜진 시간표만, 시작 순). */
export function sessionsBetween(slots: Slot[], fromYmd: string, days: number): Session[] {
  const out: Session[] = [];
  const base = dayStart(fromYmd);
  for (let d = 0; d < days; d += 1) {
    const ymd = ymdOf(base + d * DAY + 12 * 3600_000);
    for (const slot of slots) {
      if (!slot.active) continue;
      const session = sessionOf(sessionId(slot.id, ymd), slots);
      if (session) out.push(session);
    }
  }
  return out.sort((a, b) => a.at - b.at || a.title.localeCompare(b.title));
}

/** 예약을 받는 회차인지: 아직 시작 전, 열린 날짜 안. */
export function bookable(session: Session, now: number, settings: BookSettings): boolean {
  if (session.at <= now) return false;
  const last = dayStart(ymdOf(now)) + settings.openDays * DAY;
  return session.at < last;
}

/** 지금 취소하면 횟수를 돌려받는지. */
export function refundable(session: Session, now: number, settings: BookSettings): boolean {
  return session.at - now >= settings.cancelHours * 3600_000;
}

/** 그 시각에 쓸 수 있는 이용권 — 끝이 가까운 것부터(횟수권·기간권 상관없이). */
export function usablePass(passes: MemberPass[], at: number): MemberPass | null {
  const ok = passes.filter((p) => p.start <= at && at <= p.end && (p.kind === "period" || (p.left ?? 0) > 0));
  ok.sort((a, b) => a.end - b.end || (a.kind === "count" ? -1 : 1));
  return ok[0] ?? null;
}

/** 이용권이 지금 살아 있는지(기간 안이고, 횟수권이면 남은 횟수). */
export function passAlive(pass: MemberPass, now: number): boolean {
  return now <= pass.end && (pass.kind === "period" || (pass.left ?? 0) > 0);
}

/** 종류 → 회원 이용권. start = 시작 날짜(그날 0시부터), 끝 = start + days일 - 1의 마지막 순간. */
export function passFrom(product: PassProduct, startYmd: string, id: string, by: string, now: number, note = ""): MemberPass {
  const start = dayStart(startYmd);
  return {
    id,
    productId: product.id,
    name: product.name,
    kind: product.kind,
    total: product.kind === "count" ? product.count : null,
    left: product.kind === "count" ? product.count : null,
    start,
    end: start + product.days * DAY - 1,
    issuedAt: now,
    by,
    note: note.trim().slice(0, 100),
  };
}

/** 출석 QR로 받는 회차: 시작 1시간 전부터 끝날 때까지. */
export function checkinWindow(session: Session, now: number): boolean {
  return session.at - 3600_000 <= now && now <= session.end;
}

const ID = /^[a-z0-9]{4,16}$/;
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const int = (value: unknown, min: number, max: number): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : null;

export function cleanProduct(input: unknown, id: string): PassProduct | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const name = clip(raw.name, 30);
  const kind = raw.kind === "period" ? "period" : raw.kind === "count" ? "count" : null;
  const days = int(raw.days, 1, 730);
  const price = int(raw.price ?? 0, 0, 100_000_000);
  if (!name || !kind || days === null || price === null) return null;
  const count = kind === "count" ? int(raw.count, 1, 500) : null;
  if (kind === "count" && count === null) return null;
  return { id: typeof raw.id === "string" && ID.test(raw.id) ? raw.id : id, name, kind, count, days, price, active: raw.active !== false };
}

export function cleanSlot(input: unknown, id: string): Slot | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const title = clip(raw.title, 30);
  const start = typeof raw.start === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.start) ? raw.start : null;
  const minutes = int(raw.minutes, 10, 600);
  const capacity = int(raw.capacity, 1, 500);
  const weekdays = Array.isArray(raw.weekdays) ? [...new Set(raw.weekdays.filter((d) => int(d, 0, 6) !== null) as number[])].sort() : [];
  if (!title || !start || minutes === null || capacity === null || weekdays.length === 0) return null;
  return { id: typeof raw.id === "string" && ID.test(raw.id) ? raw.id : id, title, weekdays, start, minutes, capacity, staff: clip(raw.staff, 20), active: raw.active !== false };
}

export function cleanSettings(input: unknown): BookSettings {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    cancelHours: int(raw.cancelHours, 0, 72) ?? DEFAULT_SETTINGS.cancelHours,
    openDays: int(raw.openDays, 1, 60) ?? DEFAULT_SETTINGS.openDays,
    waitlist: typeof raw.waitlist === "boolean" ? raw.waitlist : DEFAULT_SETTINGS.waitlist,
  };
}

export const WEEKDAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

/** "11/18(화)" */
export function dayLabel(ymd: string): string {
  return `${Number(ymd.slice(4, 6))}/${Number(ymd.slice(6, 8))}(${WEEKDAY_LABELS[weekdayOf(ymd)]})`;
}

/** "19:30" */
export function timeLabel(ms: number): string {
  return new Date(ms + KST).toISOString().slice(11, 16);
}

/** 이름 뺀 이용권 상태: "7/10회 · ~12/31" 또는 "~12/31" */
export function passDetail(pass: MemberPass): string {
  const end = ymdOf(pass.end);
  const left = pass.kind === "count" ? `${pass.left}/${pass.total}회 · ` : "";
  return `${left}~${Number(end.slice(4, 6))}/${Number(end.slice(6, 8))}`;
}

/** 이용권 한 줄: "10회권 · 7/10회 · ~12/31" */
export function passLine(pass: MemberPass): string {
  return `${pass.name} · ${passDetail(pass)}`;
}
