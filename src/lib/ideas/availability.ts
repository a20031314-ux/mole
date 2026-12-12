/**
 * 가용 시간 타임라인(`ideas` 모듈) — 프로필의 요일별 시간표·지금 상태·회의 시간 추천·캘린더 초대. 순수 함수만.
 *
 * 시간표(week)는 한 주를 30분 칸 336개(일요일 0시부터)로 적은 글자 한 줄:
 *   w = 업무 가능 · f = 집중(방해 금지) · p = 개인 시간 · . = 비움
 * 칸은 그 사람의 시간대(tz, IANA 이름) 기준. 캘린더(iCal 비공개 주소)에서 가져온 바쁜 시간(busy)은 절대 시각(ms).
 *
 * 지금 상태: 바쁨(캘린더) > 칸 글자. 알림 미루기: 개인 시간이면 다음 업무 칸까지, 집중이면 집중이 끝날 때까지.
 * 회의 추천: 참석자 모두가 업무 칸이고 바쁘지 않은 시작 시각을 30분 단위로 찾는다. 모두 되는 시각이 없으면 가장 많이 되는 시각.
 */

export type SlotKind = "work" | "focus" | "personal";
export type PresenceStatus = SlotKind | "busy" | "off";
export type BusyBlock = { start: number; end: number };

export type Availability = {
  /** IANA 시간대(Asia/Seoul 등). */
  tz: string;
  /** 336글자(30분 × 48 × 7, 일요일 0시부터). */
  week: string;
  /** 캘린더 비공개 iCal 주소(본인에게만 보임, "" = 연결 안 함). */
  calendarUrl: string;
  /** 캘린더에서 가져온 바쁜 시간(앞으로 14일). */
  busy: BusyBlock[];
  syncedAt: number | null;
  /** 마지막 가져오기 실패 이유("" = 없음). */
  syncError: string;
  at: number;
};

export const SLOT_MIN = 30;
export const SLOTS_PER_DAY = (24 * 60) / SLOT_MIN;
export const WEEK_SLOTS = SLOTS_PER_DAY * 7;
const SLOT_MS = SLOT_MIN * 60_000;
const DAY_MS = 86_400_000;
const CODE: Record<SlotKind, string> = { work: "w", focus: "f", personal: "p" };
const KIND_OF: Record<string, SlotKind | undefined> = { w: "work", f: "focus", p: "personal" };

export const AVAIL_LIMITS = { busy: 400, busyDays: 14, meetingMin: 15, meetingMax: 240, aheadDays: 30, suggest: 6, title: 60 } as const;

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export function emptyWeek(): string {
  return ".".repeat(WEEK_SLOTS);
}

/** 처음 보는 사람에게 깔아 줄 기본값: 평일 10~18시 업무, 그 밖 비움. */
export function defaultWeek(): string {
  const cells = emptyWeek().split("");
  for (let day = 1; day <= 5; day += 1) for (let s = 20; s < 36; s += 1) cells[day * SLOTS_PER_DAY + s] = "w";
  return cells.join("");
}

export function emptyAvailability(tz = "Asia/Seoul", now = Date.now()): Availability {
  return { tz, week: emptyWeek(), calendarUrl: "", busy: [], syncedAt: null, syncError: "", at: now };
}

export function validTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function cleanWeek(value: unknown): Clean<string> {
  if (typeof value !== "string" || value.length !== WEEK_SLOTS || /[^wfp.]/.test(value)) return { ok: false, error: "BAD_WEEK" };
  return { ok: true, value };
}

/** 칸 하나 바꾸기(화면에서 칠할 때). */
export function paint(week: string, day: number, from: number, to: number, kind: SlotKind | null): string {
  const cells = week.split("");
  const a = Math.max(0, Math.min(from, to));
  const b = Math.min(SLOTS_PER_DAY - 1, Math.max(from, to));
  for (let s = a; s <= b; s += 1) cells[day * SLOTS_PER_DAY + s] = kind ? CODE[kind] : ".";
  return cells.join("");
}

export function cellKind(week: string, index: number): SlotKind | null {
  return KIND_OF[week[((index % WEEK_SLOTS) + WEEK_SLOTS) % WEEK_SLOTS]] ?? null;
}

/** 한 요일의 연속 구간들(화면·요약용) — [시작 칸, 끝 칸(포함 안 함), 종류]. */
export function runsOf(week: string, day: number): { from: number; to: number; kind: SlotKind }[] {
  const runs: { from: number; to: number; kind: SlotKind }[] = [];
  for (let s = 0; s < SLOTS_PER_DAY; s += 1) {
    const kind = cellKind(week, day * SLOTS_PER_DAY + s);
    const last = runs.at(-1);
    if (kind && last && last.kind === kind && last.to === s) last.to = s + 1;
    else if (kind) runs.push({ from: s, to: s + 1, kind });
  }
  return runs;
}

// ── 시간대 ───────────────────────────────────────────────────────────

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", weekday: "short" });
    formatters.set(tz, f);
  }
  return f;
}
const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 그 시각의 그 시간대 날짜·요일·분. */
export function zonedParts(ms: number, tz: string): { y: number; m: number; d: number; day: number; minute: number } {
  const parts = Object.fromEntries(formatter(tz).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { y: Number(parts.year), m: Number(parts.month), d: Number(parts.day), day: WEEKDAY[parts.weekday] ?? 0, minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

/** 그 시간대의 벽시계 시각 → 절대 시각(ms). 서머타임 경계는 가까운 쪽으로. */
export function zonedToUtc(y: number, m: number, d: number, hour: number, minute: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, hour, minute);
  const offsetAt = (ms: number) => {
    const p = zonedParts(ms, tz);
    return Date.UTC(p.y, p.m - 1, p.d, Math.floor(p.minute / 60), p.minute % 60) - Math.floor(ms / 60_000) * 60_000;
  };
  let guess = wall - offsetAt(wall);
  const again = wall - offsetAt(guess);
  if (again !== guess) guess = again;
  return guess;
}

/** 그 시각이 그 사람 시간표의 몇 번째 칸인지. */
export function slotIndexAt(ms: number, tz: string): number {
  const p = zonedParts(ms, tz);
  return p.day * SLOTS_PER_DAY + Math.floor(p.minute / SLOT_MIN);
}

// ── 지금 상태·알림 미루기 ────────────────────────────────────────────

const busyAt = (busy: BusyBlock[], ms: number) => busy.some((b) => b.start <= ms && ms < b.end);

export function statusAt(a: Availability, now: number): PresenceStatus {
  if (busyAt(a.busy, now)) return "busy";
  return cellKind(a.week, slotIndexAt(now, a.tz)) ?? "off";
}

/** 다음 칸 경계(30분 단위, 절대 시각 기준 — 시간대 차이는 대부분 30분의 배수). */
const nextBoundary = (ms: number) => Math.floor(ms / SLOT_MS) * SLOT_MS + SLOT_MS;

/**
 * 알림을 언제 보낼지. 지금 보내도 되면 null.
 * 개인 시간 → 다음 업무 칸이 시작할 때, 집중 → 집중이 끝날 때. 7일 안에 그런 칸이 없으면 지금(시간표가 이상해도 알림은 간다).
 */
export function holdUntil(a: Availability | null, now: number): number | null {
  if (!a) return null;
  const kind = cellKind(a.week, slotIndexAt(now, a.tz));
  if (kind !== "personal" && kind !== "focus") return null;
  for (let t = nextBoundary(now), n = 0; n < WEEK_SLOTS; t += SLOT_MS, n += 1) {
    const next = cellKind(a.week, slotIndexAt(t, a.tz));
    if (kind === "personal" ? next === "work" : next !== "focus") return t;
  }
  return null;
}

// ── 회의 시간 추천 ───────────────────────────────────────────────────

export type SlotSuggestion = { start: number; end: number; missing: string[] };

/**
 * 참석자(계정 → 시간표)가 모두 업무 칸이고 바쁘지 않은 시작 시각들. 30분 단위, from 다음 칸부터 days일.
 * 하루(첫 참석자 시간대)에 둘까지, 이른 순으로 limit개. 모두 되는 시각이 없으면 빠지는 사람이 가장 적은 시각(missing).
 * 시간표가 없는 사람은 "모름"이라 빠진 사람으로 세지 않는다. busy = 이미 잡힌 회의 등 모두에게 막힌 시간.
 */
export function suggestSlots(input: {
  people: { id: string; avail: Availability | null }[];
  from: number;
  minutes: number;
  days?: number;
  limit?: number;
  busy?: BusyBlock[];
}): SlotSuggestion[] {
  const minutes = Math.max(AVAIL_LIMITS.meetingMin, Math.min(AVAIL_LIMITS.meetingMax, Math.round(input.minutes / SLOT_MIN) * SLOT_MIN || SLOT_MIN));
  const length = minutes * 60_000;
  const days = input.days ?? 7;
  const limit = input.limit ?? AVAIL_LIMITS.suggest;
  const shared = input.busy ?? [];
  const known = input.people.filter((p) => p.avail && /[wf]/.test(p.avail.week));
  if (known.length === 0) return [];
  const dayTz = known[0].avail!.tz;
  const overlaps = (blocks: BusyBlock[], s: number, e: number) => blocks.some((b) => b.start < e && s < b.end);
  const okFor = (a: Availability, s: number) => {
    for (let t = s; t < s + length; t += SLOT_MS) if (cellKind(a.week, slotIndexAt(t, a.tz)) !== "work") return false;
    return !overlaps(a.busy, s, s + length);
  };
  const full: SlotSuggestion[] = [];
  const partial: SlotSuggestion[] = [];
  const perDay = new Map<string, number>();
  const end = input.from + days * DAY_MS;
  for (let s = nextBoundary(input.from); s + length <= end; s += SLOT_MS) {
    if (overlaps(shared, s, s + length)) continue;
    const missing = known.filter((p) => !okFor(p.avail!, s)).map((p) => p.id);
    if (missing.length === known.length) continue;
    const row = { start: s, end: s + length, missing };
    if (missing.length > 0) {
      partial.push(row);
      continue;
    }
    const p = zonedParts(s, dayTz);
    const dayKey = `${p.y}-${p.m}-${p.d}`;
    const taken = perDay.get(dayKey) ?? 0;
    // 하루 둘까지, 그리고 바로 앞 후보와 겹치지 않게(10:00·10:30·11:00이 줄지어 나오지 않게).
    const prev = full.at(-1);
    if (taken >= 2 || (prev && s < prev.end)) continue;
    perDay.set(dayKey, taken + 1);
    full.push(row);
    if (full.length >= limit) break;
  }
  if (full.length > 0) return full;
  partial.sort((a, b) => a.missing.length - b.missing.length || a.start - b.start);
  const picked: SlotSuggestion[] = [];
  for (const row of partial) {
    if (picked.some((x) => x.start < row.end && row.start < x.end)) continue;
    picked.push(row);
    if (picked.length >= Math.min(limit, 3)) break;
  }
  return picked.sort((a, b) => a.start - b.start);
}

// ── 회의 예약 ────────────────────────────────────────────────────────

export type Booking = {
  id: string;
  title: string;
  start: number;
  end: number;
  attendees: string[];
  by: string;
  at: number;
  /** 회의실 = 공간의 보이스룸 블록 id(없으면 null — 방 "회의"로). */
  voiceBlock: string | null;
  canceled: boolean;
};

export function cleanBooking(
  input: Record<string, unknown>,
  ctx: { members: string[]; now: number },
): Clean<{ title: string; start: number; end: number; attendees: string[]; voiceBlock: string | null }> {
  const title = typeof input.title === "string" ? input.title.replace(/\s+/g, " ").trim().slice(0, AVAIL_LIMITS.title) : "";
  const start = Number(input.start);
  const minutes = Number(input.minutes);
  if (!Number.isFinite(start) || start < ctx.now - 5 * 60_000 || start > ctx.now + AVAIL_LIMITS.aheadDays * DAY_MS) return { ok: false, error: "BAD_SLOT_TIME" };
  if (!Number.isFinite(minutes) || minutes < AVAIL_LIMITS.meetingMin || minutes > AVAIL_LIMITS.meetingMax) return { ok: false, error: "BAD_SLOT_TIME" };
  const raw = Array.isArray(input.attendees) ? input.attendees.filter((x): x is string => typeof x === "string") : [];
  const attendees = [...new Set(raw)].filter((a) => ctx.members.includes(a));
  if (attendees.length === 0) return { ok: false, error: "NO_ATTENDEES" };
  const voiceBlock = typeof input.voiceBlock === "string" && /^[\w-]{1,40}$/.test(input.voiceBlock) ? input.voiceBlock : null;
  return { ok: true, value: { title: title || "회의", start, end: start + Math.round(minutes) * 60_000, attendees, voiceBlock } };
}

/** 앞으로의 예약만(취소·끝난 지 하루 지난 것 빼고), 시작 순. */
export function upcoming(bookings: Booking[], now: number): Booking[] {
  return bookings.filter((b) => !b.canceled && b.end > now - DAY_MS).sort((a, b) => a.start - b.start);
}

// ── 캘린더 초대 ──────────────────────────────────────────────────────

const icsTime = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** 캘린더에 넣을 .ics 한 개(초대 파일). 참석자 메일은 넣지 않는다 — 각자 자기 캘린더에 넣는다. */
export function bookingIcs(b: { id: string; title: string; start: number; end: number }, opts: { url: string; place: string; now: number; domain?: string }): string {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//mole//schedule//KO",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${b.id}@${opts.domain ?? "mole"}`,
    `DTSTAMP:${icsTime(opts.now)}`,
    `DTSTART:${icsTime(b.start)}`,
    `DTEND:${icsTime(b.end)}`,
    `SUMMARY:${icsText(b.title)}`,
    `LOCATION:${icsText(opts.place)}`,
    `DESCRIPTION:${icsText(opts.url)}`,
    `URL:${opts.url}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(b.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/** 구글 캘린더 "일정 만들기" 주소. */
export function googleCalendarLink(b: { title: string; start: number; end: number }, details: string): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: b.title, dates: `${icsTime(b.start)}/${icsTime(b.end)}`, details });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// ── 캘린더 가져오기(iCal 비공개 주소 → 바쁜 시간) ─────────────────────

const CALENDAR_HOSTS = ["calendar.google.com", "outlook.office365.com", "outlook.live.com", "outlook.office.com"];

/** 캘린더 주소: https(webcal은 https로), 알려진 캘린더 서버만(서버가 대신 읽으니 아무 주소나 받지 않는다). "" = 끊기. */
export function cleanCalendarUrl(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return { ok: true, value: "" };
  let url: URL;
  try {
    url = new URL(raw.replace(/^webcals?:\/\//i, "https://"));
  } catch {
    return { ok: false, error: "BAD_URL" };
  }
  const host = url.hostname.toLowerCase();
  const known = CALENDAR_HOSTS.includes(host) || /^p\d+-caldav\.icloud\.com$/.test(host);
  if (url.protocol !== "https:" || !known || url.port || url.username || raw.length > 600) return { ok: false, error: "BAD_URL" };
  return { ok: true, value: url.toString() };
}

type IcsEvent = Record<string, { value: string; params: Record<string, string> }[]>;

function icsEvents(text: string): { events: IcsEvent[]; calendarTz: string } {
  const lines = text.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);
  const events: IcsEvent[] = [];
  let current: IcsEvent | null = null;
  let depth = 0;
  let calendarTz = "";
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {};
      depth = 0;
      continue;
    }
    if (line === "END:VEVENT") {
      if (current) events.push(current);
      current = null;
      continue;
    }
    if (current && line.startsWith("BEGIN:")) depth += 1;
    else if (current && line.startsWith("END:")) depth -= 1;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...rest] = line.slice(0, colon).split(";");
    const params = Object.fromEntries(rest.map((p) => p.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), (v ?? "").replace(/^"|"$/g, "")]));
    const value = line.slice(colon + 1);
    const key = name.toUpperCase();
    if (!current) {
      if (key === "X-WR-TIMEZONE") calendarTz = value.trim();
      continue;
    }
    if (depth > 0) continue; // VALARM 안쪽
    (current[key] ??= []).push({ value, params });
  }
  return { events, calendarTz };
}

/** "20261212T090000Z" · "20261212T090000"(+TZID) · "20261212"(종일) → 벽시계 값. */
function icsDate(value: string): { y: number; m: number; d: number; h: number; mi: number; utc: boolean; allDay: boolean } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, utc: Boolean(m[7]), allDay: !m[4] };
}

function icsDuration(value: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return 0;
  const [, , w, d, h, mi, s] = m;
  return ((+(w ?? 0) * 7 + +(d ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
}

const BYDAY: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/**
 * iCal 글 → [from, to) 안의 바쁜 시간. 종일 일정·"한가함"(TRANSP:TRANSPARENT)·취소는 빼고,
 * 반복은 FREQ=DAILY/WEEKLY(INTERVAL·COUNT·UNTIL·BYDAY)와 EXDATE까지 — 그 밖 반복은 첫 번만.
 */
export function parseIcsBusy(text: string, opts: { from: number; to: number; tz: string }): BusyBlock[] {
  const { events, calendarTz } = icsEvents(text.slice(0, 2_000_000));
  const fallbackTz = validTimeZone(calendarTz) ? calendarTz : opts.tz;
  const out: BusyBlock[] = [];
  const toMs = (prop: { value: string; params: Record<string, string> }) => {
    const d = icsDate(prop.value);
    if (!d || d.allDay) return null;
    if (d.utc) return Date.UTC(d.y, d.m - 1, d.d, d.h, d.mi);
    const tz = validTimeZone(prop.params.TZID) ? prop.params.TZID : fallbackTz;
    return zonedToUtc(d.y, d.m, d.d, d.h, d.mi, tz);
  };
  for (const ev of events) {
    const startProp = ev.DTSTART?.[0];
    if (!startProp) continue;
    if (ev.TRANSP?.[0]?.value.trim() === "TRANSPARENT" || ev.STATUS?.[0]?.value.trim() === "CANCELLED") continue;
    const start = toMs(startProp);
    if (start === null) continue;
    const endProp = ev.DTEND?.[0];
    const endMs = endProp ? toMs(endProp) : null;
    const length = endMs !== null ? endMs - start : icsDuration(ev.DURATION?.[0]?.value ?? "") || 3_600_000;
    if (length <= 0 || length > 2 * DAY_MS) continue;
    const exdates = new Set((ev.EXDATE ?? []).flatMap((p) => p.value.split(",").map((v) => toMs({ value: v, params: p.params }))).filter((x): x is number => x !== null));
    const push = (s: number) => {
      if (exdates.has(s)) return;
      if (s < opts.to && s + length > opts.from) out.push({ start: s, end: s + length });
    };
    const rule = Object.fromEntries((ev.RRULE?.[0]?.value ?? "").split(";").filter(Boolean).map((kv) => kv.split("=") as [string, string]));
    if (rule.FREQ !== "DAILY" && rule.FREQ !== "WEEKLY") {
      push(start);
      continue;
    }
    const tz = validTimeZone(startProp.params.TZID) ? startProp.params.TZID : icsDate(startProp.value)?.utc ? "UTC" : fallbackTz;
    const local = zonedParts(start, tz);
    const interval = Math.max(1, Number(rule.INTERVAL) || 1);
    const count = Number(rule.COUNT) || Infinity;
    const untilD = rule.UNTIL ? icsDate(rule.UNTIL) : null;
    const until = untilD ? (untilD.utc || untilD.allDay ? Date.UTC(untilD.y, untilD.m - 1, untilD.d, untilD.allDay ? 23 : untilD.h, untilD.allDay ? 59 : untilD.mi) : zonedToUtc(untilD.y, untilD.m, untilD.d, untilD.h, untilD.mi, tz)) : Infinity;
    const days = rule.FREQ === "WEEKLY" && rule.BYDAY ? rule.BYDAY.split(",").map((d) => BYDAY[d.slice(-2)]).filter((d) => d !== undefined) : [local.day];
    const base = Date.UTC(local.y, local.m - 1, local.d);
    let made = 0;
    for (let i = 0; i < 1500 && made < count; i += 1) {
      // DAILY: i번째 interval 날. WEEKLY: i일째 날이 고른 요일이고 그 주가 interval 배수.
      const dayMs = rule.FREQ === "DAILY" ? base + i * interval * DAY_MS : base + i * DAY_MS;
      const dt = new Date(dayMs);
      if (rule.FREQ === "WEEKLY") {
        const week = Math.floor((i + local.day) / 7);
        if (week % interval !== 0 || !days.includes(dt.getUTCDay())) continue;
      }
      const s = zonedToUtc(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate(), Math.floor(local.minute / 60), local.minute % 60, tz);
      if (s < start) continue;
      if (s > until || s >= opts.to) break;
      made += 1;
      push(s);
    }
  }
  return mergeBusy(out).slice(0, AVAIL_LIMITS.busy);
}

export function mergeBusy(blocks: BusyBlock[]): BusyBlock[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  const out: BusyBlock[] = [];
  for (const b of sorted) {
    const last = out.at(-1);
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else out.push({ ...b });
  }
  return out;
}
