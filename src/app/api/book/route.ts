import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { findAccountId, readAccounts } from "@community/core/server/accountStore.ts";
import { suspendedResponse } from "@community/core/server/suspension.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { listTenantMembers, readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { notifyLater } from "@/lib/server/notify";
import {
  adjustPass,
  book,
  cancel,
  checkin,
  dayBoard,
  deskKey,
  issuePass,
  markAttended,
  myBook,
  newBookId,
  passHolders,
  readPasses,
  readProducts,
  readSettings,
  readSlots,
  readVisits,
  removePass,
  removeProduct,
  removeSlot,
  rotateDeskKey,
  saveProduct,
  saveSettings,
  saveSlot,
} from "@/lib/server/bookStore";
import { cleanProduct, cleanSlot, dayLabel, dayStart, isYmd, passAlive, sessionOf, timeLabel, ymdOf, type Session } from "@/lib/book/rules";

export const dynamic = "force-dynamic";

/**
 * 예약·이용권·출석(`book` 모듈). 로그인 필요.
 *
 * 회원
 *   home                         → { passes, ended, sessions, settings, products }   내 이용권·열린 회차(내 상태)·판매 중인 이용권
 *   book { id }                  → { status: booked | waiting }     회차 id = <시간표>.<YYYYMMDD>. 이용권 1회 차감(대기는 안 함)
 *   cancel { id }                → { refunded }                     마감 전이면 1회 돌려줌. 빈자리는 대기 앞 사람이 자동 예약(알림)
 *   checkin { key }              → { already, session, pass }       매장 QR(/checkin?t=&k=). 하루 한 번
 *   visits                       → { visits }                        내 이번 달·지난 달 출석
 *
 * 가게 관리자·직원(src/lib/roles.ts) — 강사·코치(book.desk)는 board·people·passes·attend·desk·visits.all만,
 * 나머지(이용권 발급·고치기, 시간표·이용권 종류·설정, 관리자 취소, QR 바꾸기)는 관리자·매니저(book.manage).
 *   board { ymd }                → { sessions: [{ session, booked:[사람], waiting:[사람] }] }
 *   slots / slot.save { slot } / slot.remove { id }       시간표(예약 있는 시간표는 못 지움 → 끄기)
 *   products / product.save { product } / product.remove { id }
 *   people                       → { people }   가게 회원 + 이용권 가진 사람, 살아 있는 이용권 한 줄
 *   passes { target } / pass.issue { target, productId, start?, note? } / pass.adjust { target, passId, left?, end?, note? } / pass.remove
 *   attend { id, target, on }    명단에서 출석 표시
 *   kick { id, target }          관리자 취소(늘 1회 돌려줌, 그 사람에게 알림)
 *   settings / settings.save { settings }
 *   desk / desk.rotate           → { key }   매장 QR 키(바꾸면 옛 QR은 안 됨)
 *   visits.all { yyyymm }        → { visits }
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const WRITES = ["book", "checkin"];
/** 강사·코치도 하는 동작(명단·출석). 나머지 관리 동작은 관리자·매니저. */
const DESK_ACTIONS = new Set(["board", "people", "passes", "attend", "desk", "visits.all"]);

async function names(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const rows = await readAccounts(unique);
  return new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"]));
}

function sessionText(session: Session): string {
  return `${dayLabel(session.ymd)} ${timeLabel(session.at)} ${session.title}`;
}

async function target(body: Record<string, unknown>): Promise<string | null> {
  return typeof body.target === "string" ? await findAccountId(body.target) : null;
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "book");
  if (off) return off;
  const me = auth.accountId;
  const action = typeof body.action === "string" ? body.action : "";
  if (WRITES.includes(action)) {
    const stop = await suspendedResponse(request, me);
    if (stop) return stop;
  }
  const id = typeof body.id === "string" ? body.id.slice(0, 40) : "";

  if (action === "home") {
    const [mine, products] = await Promise.all([myBook(me), readProducts()]);
    return jsonWithCors(request, { ...mine, products: products.filter((p) => p.active) });
  }
  if (action === "book") {
    const result = await book(me, id);
    return result.ok ? jsonWithCors(request, { status: result.status }) : bad(request, result.error, 409);
  }
  if (action === "cancel") {
    const result = await cancel(me, id);
    if (!result.ok) return bad(request, result.error, 409);
    const session = sessionOf(id, await readSlots());
    if (session && result.promoted.length) notifyLater(result.promoted, { body: `대기하던 수업이 예약됐어요 · ${sessionText(session)}`, tag: `book-${id}` });
    return jsonWithCors(request, { refunded: result.refunded });
  }
  if (action === "checkin") {
    const result = await checkin(me, typeof body.key === "string" ? body.key : "");
    return result.ok ? jsonWithCors(request, result) : bad(request, result.error, result.error === "BAD_KEY" ? 403 : 409);
  }
  if (action === "visits") {
    const now = Date.now();
    const thisMonth = ymdOf(now).slice(0, 6);
    const lastMonth = ymdOf(dayStart(thisMonth + "01") - 1).slice(0, 6);
    const visits = [...(await readVisits(thisMonth, me)), ...(await readVisits(lastMonth, me))];
    return jsonWithCors(request, { visits });
  }

  // ── 가게 관리자 ──
  const tenantId = currentTenant();
  const tenant = await readTenant(tenantId);
  const role = await tenantRole(tenant, me);
  if (!tenant || !role) return bad(request, "NOT_OWNER", 403);
  if (!can(role, DESK_ACTIONS.has(action) ? "book.desk" : "book.manage")) return bad(request, "NOT_ALLOWED", 403);

  if (action === "board") {
    const ymd = isYmd(body.ymd) ? body.ymd : ymdOf(Date.now());
    const board = await dayBoard(ymd);
    const who = await names(board.flatMap((row) => [...row.state.booked.map((b) => b.account), ...row.state.waiting.map((w) => w.account)]));
    return jsonWithCors(request, {
      ymd,
      sessions: board.map(({ session, state }) => ({
        session,
        booked: state.booked.map((b) => ({ id: b.account, name: who.get(b.account), at: b.at, attended: b.attended })),
        waiting: state.waiting.map((w) => ({ id: w.account, name: who.get(w.account), at: w.at })),
      })),
    });
  }

  if (action === "slots") return jsonWithCors(request, { slots: await readSlots() });
  if (action === "slot.save") {
    const slot = cleanSlot(body.slot, newBookId());
    return slot ? jsonWithCors(request, { slots: await saveSlot(slot) }) : bad(request, "BAD_SLOT");
  }
  if (action === "slot.remove") {
    const result = await removeSlot(id);
    return result.ok ? jsonWithCors(request, { slots: result.slots }) : bad(request, result.error, 409);
  }

  if (action === "products") return jsonWithCors(request, { products: await readProducts() });
  if (action === "product.save") {
    const product = cleanProduct(body.product, newBookId());
    return product ? jsonWithCors(request, { products: await saveProduct(product) }) : bad(request, "BAD_PRODUCT");
  }
  if (action === "product.remove") return jsonWithCors(request, { products: await removeProduct(id) });

  if (action === "people") {
    const now = Date.now();
    const [members, holders] = await Promise.all([listTenantMembers(tenantId, 1000), passHolders(1000)]);
    const ids = [...new Set([...holders, ...members.map((m) => m.id)])].filter((who) => !tenant.owners.includes(who));
    const [who, passes] = await Promise.all([names(ids), Promise.all(ids.map((who) => readPasses(who)))]);
    return jsonWithCors(request, {
      people: ids.map((id, i) => ({ id, name: who.get(id), passes: passes[i].filter((p) => passAlive(p, now)) })),
    });
  }
  if (action === "passes") {
    const who = await target(body);
    return who ? jsonWithCors(request, { passes: await readPasses(who) }) : bad(request, "NOT_FOUND", 404);
  }
  if (action === "pass.issue") {
    const who = await target(body);
    if (!who) return bad(request, "NOT_FOUND", 404);
    const product = (await readProducts()).find((p) => p.id === body.productId);
    if (!product) return bad(request, "BAD_PRODUCT");
    const start = isYmd(body.start) ? body.start : ymdOf(Date.now());
    const pass = await issuePass(who, product, start, me, typeof body.note === "string" ? body.note : "");
    notifyLater([who], { body: `이용권이 등록됐어요 · ${pass.name}`, tag: "book-pass" });
    return jsonWithCors(request, { pass, passes: await readPasses(who) });
  }
  if (action === "pass.adjust") {
    const who = await target(body);
    if (!who || typeof body.passId !== "string") return bad(request, "NOT_FOUND", 404);
    const end = isYmd(body.end) ? dayStart(body.end) + 24 * 3600_000 - 1 : undefined;
    const pass = await adjustPass(who, body.passId, {
      left: typeof body.left === "number" ? body.left : undefined,
      end,
      note: typeof body.note === "string" ? body.note : undefined,
    });
    return pass ? jsonWithCors(request, { passes: await readPasses(who) }) : bad(request, "NOT_FOUND", 404);
  }
  if (action === "pass.remove") {
    const who = await target(body);
    if (!who || typeof body.passId !== "string") return bad(request, "NOT_FOUND", 404);
    return (await removePass(who, body.passId)) ? jsonWithCors(request, { passes: await readPasses(who) }) : bad(request, "NOT_FOUND", 404);
  }

  if (action === "attend") {
    const who = await target(body);
    if (!who) return bad(request, "NOT_FOUND", 404);
    return (await markAttended(id, who, body.on === true)) ? jsonWithCors(request, { ok: true }) : bad(request, "NOT_BOOKED", 409);
  }
  if (action === "kick") {
    const who = await target(body);
    if (!who) return bad(request, "NOT_FOUND", 404);
    const result = await cancel(who, id, { byStaff: true });
    if (!result.ok) return bad(request, result.error, 409);
    const session = sessionOf(id, await readSlots());
    if (session) {
      notifyLater([who], { body: `예약이 취소됐어요 · ${sessionText(session)}`, tag: `book-${id}` });
      if (result.promoted.length) notifyLater(result.promoted, { body: `대기하던 수업이 예약됐어요 · ${sessionText(session)}`, tag: `book-${id}` });
    }
    return jsonWithCors(request, { refunded: result.refunded });
  }

  if (action === "settings") return jsonWithCors(request, { settings: await readSettings() });
  if (action === "settings.save") return jsonWithCors(request, { settings: await saveSettings(body.settings) });

  if (action === "desk") return jsonWithCors(request, { key: await deskKey() });
  if (action === "desk.rotate") return jsonWithCors(request, { key: await rotateDeskKey() });

  if (action === "visits.all") {
    const month = typeof body.yyyymm === "string" && /^\d{6}$/.test(body.yyyymm) ? body.yyyymm : ymdOf(Date.now()).slice(0, 6);
    const visits = await readVisits(month);
    const who = await names(visits.map((v) => v.account));
    return jsonWithCors(request, { visits: visits.slice(0, 1000).map((v) => ({ ...v, name: who.get(v.account) })) });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
