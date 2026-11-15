import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvListPush, kvListRange, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRem, kvZRevRange } from "@community/core/server/kv.ts";
import {
  DEFAULT_SETTINGS,
  bookable,
  checkinWindow,
  cleanSettings,
  passAlive,
  passFrom,
  refundable,
  sessionOf,
  sessionsBetween,
  usablePass,
  ymdOf,
  type BookSettings,
  type Booking,
  type MemberPass,
  type PassProduct,
  type Session,
  type SessionCard,
  type SessionState,
  type Slot,
  type Visit,
} from "../book/rules.ts";

/**
 * 예약·이용권·출석 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "book").
 *
 *   book:v1:products          이용권 종류(한 덩어리)
 *   book:v1:slots             주간 시간표(한 덩어리)
 *   book:v1:settings          취소 마감·예약 열림 일수·대기
 *   book:v1:passes:<계정>     회원 이용권(최근 30개, 끝난 것 포함)
 *   book:v1:s:<회차>          회차 예약·대기(SessionState), 회차 뒤 120일
 *   book:v1:mine:<계정>       내가 예약·대기한 회차(점수 = 시작 시각)
 *   book:v1:holders           이용권을 가진 계정(점수 = 마지막 발급)
 *   book:v1:visits:<YYYYMM>   출석 기록(달마다, 400일)
 *   book:v1:in:<계정>:<날>    그날 이미 출석했는지(2일)
 *   book:v1:desk              매장 출석 QR 키 — 바꾸면 옛 QR은 안 됨
 *   book:v1:lock              예약·취소·출석을 한 번에 하나씩(자리·횟수가 겹쳐 빠지지 않게, 5초)
 */

const PRODUCTS = "book:v1:products";
const SLOTS = "book:v1:slots";
const SETTINGS = "book:v1:settings";
const HOLDERS = "book:v1:holders";
const DESK = "book:v1:desk";
const LOCK = "book:v1:lock";
const passesKey = (account: string) => `book:v1:passes:${account}`;
const sessionKey = (id: string) => `book:v1:s:${id}`;
const mineKey = (account: string) => `book:v1:mine:${account}`;
const visitsKey = (yyyymm: string) => `book:v1:visits:${yyyymm}`;
const inKey = (account: string, ymd: string) => `book:v1:in:${account}:${ymd}`;

const PASS_KEEP = 30;
const SESSION_TTL = 120 * 24 * 3600;
const newId = () => randomBytes(6).toString("hex");

export const newBookId = newId;

// ── 잠금 ─────────────────────────────────────────────

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function locked<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; i < 50; i += 1) {
    if (await kvSetJsonIfAbsent(LOCK, 1, 5)) {
      try {
        return await fn();
      } finally {
        await kvDelete([LOCK]);
      }
    }
    await sleep(60 + Math.floor(Math.random() * 60));
  }
  throw new Error("BOOK_BUSY");
}

// ── 설정·종류·시간표 ──────────────────────────────────

export async function readSettings(): Promise<BookSettings> {
  return cleanSettings((await kvGetJson<BookSettings>(SETTINGS)) ?? DEFAULT_SETTINGS);
}

export async function saveSettings(input: unknown): Promise<BookSettings> {
  const next = cleanSettings(input);
  await kvSetJson(SETTINGS, next);
  return next;
}

export async function readProducts(): Promise<PassProduct[]> {
  return (await kvGetJson<PassProduct[]>(PRODUCTS)) ?? [];
}

/** 같은 id면 바꿔 씀, 없으면 뒤에 붙임. */
export async function saveProduct(product: PassProduct): Promise<PassProduct[]> {
  const rows = await readProducts();
  const at = rows.findIndex((row) => row.id === product.id);
  const next = at === -1 ? [...rows, product] : rows.map((row, i) => (i === at ? product : row));
  await kvSetJson(PRODUCTS, next.slice(0, 50));
  return next;
}

/** 지우지 않고 끈다 — 이미 발급한 이용권은 이름을 그대로 들고 있다. */
export async function removeProduct(id: string): Promise<PassProduct[]> {
  const next = (await readProducts()).filter((row) => row.id !== id);
  await kvSetJson(PRODUCTS, next);
  return next;
}

export async function readSlots(): Promise<Slot[]> {
  return (await kvGetJson<Slot[]>(SLOTS)) ?? [];
}

export async function saveSlot(slot: Slot): Promise<Slot[]> {
  const rows = await readSlots();
  const at = rows.findIndex((row) => row.id === slot.id);
  const next = at === -1 ? [...rows, slot] : rows.map((row, i) => (i === at ? slot : row));
  await kvSetJson(SLOTS, next.slice(0, 100));
  return next;
}

/** 시간표를 지우면 그 수업의 앞으로 회차도 사라진다 — 예약이 있으면 막는다(먼저 끄거나 취소). */
export async function removeSlot(id: string, now = Date.now()): Promise<{ ok: true; slots: Slot[] } | { ok: false; error: "HAS_BOOKINGS" }> {
  const slots = await readSlots();
  const upcoming = sessionsBetween(slots, ymdOf(now), 61).filter((s) => s.slotId === id && s.at > now);
  const states = await kvGetJsonMany<SessionState>(upcoming.map((s) => sessionKey(s.id)));
  if (states.some((state) => (state?.booked.length ?? 0) > 0)) return { ok: false, error: "HAS_BOOKINGS" };
  const next = slots.filter((row) => row.id !== id);
  await kvSetJson(SLOTS, next);
  return { ok: true, slots: next };
}

// ── 이용권 ───────────────────────────────────────────

export async function readPasses(account: string): Promise<MemberPass[]> {
  return (await kvGetJson<MemberPass[]>(passesKey(account))) ?? [];
}

async function writePasses(account: string, passes: MemberPass[]): Promise<void> {
  await kvSetJson(passesKey(account), passes.slice(0, PASS_KEEP));
}

export async function issuePass(account: string, product: PassProduct, startYmd: string, by: string, note = "", now = Date.now()): Promise<MemberPass> {
  return locked(async () => {
    const pass = passFrom(product, startYmd, newId(), by, now, note);
    await writePasses(account, [pass, ...(await readPasses(account))]);
    await kvZAdd(HOLDERS, now, account);
    return pass;
  });
}

/** 관리자가 남은 횟수·끝 날짜를 고침(환불·연장·보상). */
export async function adjustPass(account: string, passId: string, change: { left?: number; end?: number; note?: string }): Promise<MemberPass | null> {
  return locked(async () => {
    const passes = await readPasses(account);
    const pass = passes.find((p) => p.id === passId);
    if (!pass) return null;
    if (pass.kind === "count" && typeof change.left === "number") pass.left = Math.max(0, Math.min(500, Math.round(change.left)));
    if (typeof change.end === "number" && change.end > pass.start) pass.end = change.end;
    if (typeof change.note === "string") pass.note = change.note.trim().slice(0, 100);
    await writePasses(account, passes);
    return pass;
  });
}

export async function removePass(account: string, passId: string): Promise<boolean> {
  return locked(async () => {
    const passes = await readPasses(account);
    const next = passes.filter((p) => p.id !== passId);
    if (next.length === passes.length) return false;
    await writePasses(account, next);
    return true;
  });
}

export async function passHolders(limit = 500): Promise<string[]> {
  return (await kvZRevRange(HOLDERS, 0, limit - 1)).map((row) => row.member);
}

/** 횟수 1회 쓰기/돌려주기 — 잠금 안에서만 부른다. */
async function spend(account: string, passId: string, delta: -1 | 1): Promise<void> {
  const passes = await readPasses(account);
  const pass = passes.find((p) => p.id === passId);
  if (!pass || pass.kind !== "count" || pass.left === null) return;
  pass.left = Math.max(0, Math.min(pass.total ?? pass.left + 1, pass.left + delta));
  await writePasses(account, passes);
}

/** 잠금 안: 쓸 수 있는 이용권을 골라 1회 쓴다. 고른 이용권 id(기간권이면 그 id, 없으면 null). */
async function takePass(account: string, at: number): Promise<MemberPass | null> {
  const pass = usablePass(await readPasses(account), at);
  if (pass?.kind === "count") await spend(account, pass.id, -1);
  return pass;
}

// ── 회차·예약 ─────────────────────────────────────────

export async function readSession(id: string): Promise<SessionState> {
  return (await kvGetJson<SessionState>(sessionKey(id))) ?? { booked: [], waiting: [] };
}

async function writeSession(session: Session, state: SessionState): Promise<void> {
  const ttl = Math.max(60, Math.ceil((session.end - Date.now()) / 1000) + SESSION_TTL);
  await kvSetJson(sessionKey(session.id), state, ttl);
}

export type BookError = "NO_SESSION" | "BOOK_CLOSED" | "SESSION_FULL" | "NO_PASS" | "NOT_BOOKED";
export type BookResult = { ok: true; status: "booked" | "waiting"; pass: MemberPass | null } | { ok: false; error: BookError };

/** 예약: 자리가 있으면 이용권 1회 쓰고 예약, 없으면 대기(설정). 이미 예약·대기 중이면 그대로. */
export async function book(account: string, id: string, now = Date.now()): Promise<BookResult> {
  const [slots, settings] = await Promise.all([readSlots(), readSettings()]);
  const session = sessionOf(id, slots);
  if (!session || !slots.find((s) => s.id === session.slotId)?.active) return { ok: false, error: "NO_SESSION" };
  if (!bookable(session, now, settings)) return { ok: false, error: "BOOK_CLOSED" };
  return locked(async () => {
    const state = await readSession(id);
    if (state.booked.some((b) => b.account === account)) return { ok: true, status: "booked", pass: null };
    if (state.waiting.some((w) => w.account === account)) return { ok: true, status: "waiting", pass: null };
    const pass = usablePass(await readPasses(account), session.at);
    if (!pass) return { ok: false, error: "NO_PASS" };
    if (state.booked.length >= session.capacity) {
      if (!settings.waitlist) return { ok: false, error: "SESSION_FULL" };
      state.waiting.push({ account, at: now });
      await writeSession(session, state);
      await kvZAdd(mineKey(account), session.at, id);
      return { ok: true, status: "waiting", pass: null };
    }
    if (pass.kind === "count") await spend(account, pass.id, -1);
    state.booked.push({ account, at: now, passId: pass.id, attended: null });
    await writeSession(session, state);
    await kvZAdd(mineKey(account), session.at, id);
    return { ok: true, status: "booked", pass };
  });
}

export type CancelResult = { ok: true; refunded: boolean; promoted: string[] } | { ok: false; error: BookError };

/**
 * 취소: 대기면 빠지기만. 예약이면 마감 전이면 1회 돌려줌(관리자 취소는 늘 돌려줌).
 * 빈자리는 대기 앞 사람부터(쓸 수 있는 이용권이 있는 사람) 자동 예약 → promoted로 알려 줌.
 */
export async function cancel(account: string, id: string, options: { byStaff?: boolean; now?: number } = {}): Promise<CancelResult> {
  const now = options.now ?? Date.now();
  const [slots, settings] = await Promise.all([readSlots(), readSettings()]);
  const session = sessionOf(id, slots);
  if (!session) return { ok: false, error: "NO_SESSION" };
  if (!options.byStaff && session.at <= now) return { ok: false, error: "BOOK_CLOSED" };
  return locked(async () => {
    const state = await readSession(id);
    const waitingAt = state.waiting.findIndex((w) => w.account === account);
    if (waitingAt !== -1) {
      state.waiting.splice(waitingAt, 1);
      await writeSession(session, state);
      await kvZRem(mineKey(account), id);
      return { ok: true, refunded: false, promoted: [] };
    }
    const bookedAt = state.booked.findIndex((b) => b.account === account);
    if (bookedAt === -1) return { ok: false, error: "NOT_BOOKED" };
    const [gone] = state.booked.splice(bookedAt, 1);
    const refunded = Boolean(gone.passId) && (options.byStaff || refundable(session, now, settings));
    if (refunded && gone.passId) await spend(account, gone.passId, 1);
    await kvZRem(mineKey(account), id);
    const promoted: string[] = [];
    if (session.at > now) {
      while (state.booked.length < session.capacity && state.waiting.length > 0) {
        const next = state.waiting.shift()!;
        const pass = await takePass(next.account, session.at);
        if (!pass) {
          await kvZRem(mineKey(next.account), id);
          continue;
        }
        state.booked.push({ account: next.account, at: now, passId: pass.id, attended: null });
        promoted.push(next.account);
      }
    }
    await writeSession(session, state);
    return { ok: true, refunded, promoted };
  });
}

/** 회원 화면: 오늘부터 열린 날짜까지의 회차와 내 상태. */
export async function sessionCards(account: string | null, now = Date.now()): Promise<{ sessions: SessionCard[]; settings: BookSettings }> {
  const [slots, settings] = await Promise.all([readSlots(), readSettings()]);
  const list = sessionsBetween(slots, ymdOf(now), settings.openDays).filter((s) => s.end > now);
  const states = await kvGetJsonMany<SessionState>(list.map((s) => sessionKey(s.id)));
  const sessions = list.map((session, i) => {
    const state = states[i] ?? { booked: [], waiting: [] };
    const mine = account ? (state.booked.some((b) => b.account === account) ? "booked" : state.waiting.some((w) => w.account === account) ? "waiting" : null) : null;
    return {
      ...session,
      booked: state.booked.length,
      waiting: state.waiting.length,
      mine,
      open: bookable(session, now, settings),
      refundable: refundable(session, now, settings),
    } satisfies SessionCard;
  });
  return { sessions, settings };
}

/** 관리자: 그날 회차 + 명단. */
export async function dayBoard(ymd: string): Promise<{ session: Session; state: SessionState }[]> {
  const slots = await readSlots();
  const list = sessionsBetween(slots, ymd, 1);
  const states = await kvGetJsonMany<SessionState>(list.map((s) => sessionKey(s.id)));
  return list.map((session, i) => ({ session, state: states[i] ?? { booked: [], waiting: [] } }));
}

// ── 출석 ─────────────────────────────────────────────

async function logVisit(visit: Visit): Promise<void> {
  await kvListPush(visitsKey(ymdOf(visit.at).slice(0, 6)), [JSON.stringify(visit)], 400 * 24 * 3600);
}

/** 이번 달·지난 달 출석(새것부터). account를 주면 그 사람만. */
export async function readVisits(yyyymm: string, account?: string): Promise<Visit[]> {
  const rows = (await kvListRange(visitsKey(yyyymm))).flatMap((line) => {
    try {
      return [JSON.parse(line) as Visit];
    } catch {
      return [];
    }
  });
  return rows.filter((v) => !account || v.account === account).reverse();
}

export async function deskKey(): Promise<string> {
  const found = await kvGetJson<{ key: string }>(DESK);
  if (found?.key) return found.key;
  const key = randomBytes(9).toString("base64url");
  return (await kvSetJsonIfAbsent(DESK, { key, at: Date.now() })) ? key : ((await kvGetJson<{ key: string }>(DESK))?.key ?? key);
}

export async function rotateDeskKey(): Promise<string> {
  const key = randomBytes(9).toString("base64url");
  await kvSetJson(DESK, { key, at: Date.now() });
  return key;
}

export type CheckinResult =
  | { ok: true; already: boolean; session: Session | null; pass: MemberPass | null }
  | { ok: false; error: "BAD_KEY" | "NO_PASS" };

/**
 * QR 출석(하루 한 번). 지금 받을 수 있는 내 예약 회차가 있으면 그 회차 출석(이미 1회 씀),
 * 없으면 자유 이용 — 이용권 1회(기간권은 그대로) 쓰고 출석.
 */
export async function checkin(account: string, key: string, now = Date.now()): Promise<CheckinResult> {
  if (key !== (await deskKey())) return { ok: false, error: "BAD_KEY" };
  const ymd = ymdOf(now);
  const slots = await readSlots();
  return locked(async () => {
    if (await kvGetJson<number>(inKey(account, ymd))) return { ok: true, already: true, session: null, pass: null };
    const mine = await kvZRevRange(mineKey(account), 0, 30);
    for (const row of mine) {
      const session = sessionOf(row.member, slots);
      if (!session || !checkinWindow(session, now)) continue;
      const state = await readSession(session.id);
      const booking = state.booked.find((b) => b.account === account);
      if (!booking) continue;
      booking.attended = now;
      await writeSession(session, state);
      await kvSetJson(inKey(account, ymd), now, 2 * 24 * 3600);
      await logVisit({ account, at: now, sessionId: session.id, passId: booking.passId, via: "qr" });
      const pass = (await readPasses(account)).find((p) => p.id === booking.passId) ?? null;
      return { ok: true, already: false, session, pass };
    }
    const pass = await takePass(account, now);
    if (!pass) return { ok: false, error: "NO_PASS" };
    await kvSetJson(inKey(account, ymd), now, 2 * 24 * 3600);
    await logVisit({ account, at: now, sessionId: null, passId: pass.id, via: "qr" });
    const fresh = (await readPasses(account)).find((p) => p.id === pass.id) ?? pass;
    return { ok: true, already: false, session: null, pass: fresh };
  });
}

/** 관리자가 명단에서 출석 표시·지우기(회차 예약자만). 출석해도 횟수는 예약 때 이미 씀. */
export async function markAttended(id: string, account: string, attended: boolean, now = Date.now()): Promise<boolean> {
  const session = sessionOf(id, await readSlots());
  if (!session) return false;
  return locked(async () => {
    const state = await readSession(id);
    const booking = state.booked.find((b: Booking) => b.account === account);
    if (!booking) return false;
    const was = booking.attended;
    booking.attended = attended ? (was ?? now) : null;
    await writeSession(session, state);
    if (attended && !was) {
      await kvSetJson(inKey(account, session.ymd), now, 2 * 24 * 3600);
      await logVisit({ account, at: now, sessionId: id, passId: booking.passId, via: "staff" });
    }
    return true;
  });
}

/** 회원 화면: 내 이용권(살아 있는 것 먼저)·다가오는 예약. */
export async function myBook(account: string, now = Date.now()) {
  const [passes, cards] = await Promise.all([readPasses(account), sessionCards(account, now)]);
  const alive = passes.filter((p) => passAlive(p, now));
  const ended = passes.filter((p) => !passAlive(p, now)).slice(0, 5);
  return { passes: alive, ended, sessions: cards.sessions, settings: cards.settings };
}

/** 계정 삭제·명단 정리: 그 사람의 이용권·내 예약 목록(회차 기록은 회차 수명대로). */
export async function forgetBook(account: string): Promise<void> {
  await kvDelete([passesKey(account), mineKey(account)]);
  await kvZRem(HOLDERS, account);
}
