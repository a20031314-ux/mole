import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { findAccountId, readAccounts } from "@community/core/server/accountStore.ts";
import { payKeysFor } from "@community/core/server/memberPay.ts";
import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { listTenantMembers, readTenant } from "@community/core/server/tenantStore.ts";
import { readStaff, tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { notifyLater } from "@/lib/server/notify";
import { currentTenantConfig } from "@/lib/server/tenantConfig";
import { readProducts } from "@/lib/server/bookStore";
import { buyProduct, cancelInvoice, confirmInvoice, createInvoice, listAll, listMine, readInvoice, refundInvoice, startAttempt } from "@/lib/server/payStore";
import { ymdOf } from "@/lib/book/rules";
import { overdue, won, type Invoice } from "@/lib/pay/rules";

export const dynamic = "force-dynamic";

/**
 * 회원 결제(`pay` 모듈) — 가게 명의 PG(core/server/memberPay.ts). 로그인 필요.
 *
 * 회원
 *   home                      → { invoices, ready, products, today }   내 청구(새것부터)·결제 준비(가게 PG 키)·직접 살 수 있는 이용권(예약 모듈, 가격 있는 것)
 *   buy { productId }         → { invoice }        판매 중인 이용권 사기(결제 전 청구를 만들거나 다시 씀)
 *   start { id }              → { paymentId, storeId, channelKey, orderName, amount }   결제 창 열기 전
 *   confirm { id, paymentId? } → { invoice, issued }   서버가 포트원에서 확인(PAID·금액·KRW) → 결제됨·이용권 발급
 *   cancel { id }             → { invoice }        내가 직접 산 결제 전 청구 취소
 *
 * 가게 관리자·매니저(src/lib/roles.ts "pay")
 *   list                      → { invoices(이름·미납 포함), totals }
 *   create { targets: [아이디·이메일·계정 id] | "all", title?, amount?, productId?, due?, note? } → { created, missing }   청구 + 알림. "all" = 이 가게 앱을 쓴 회원(관리자·직원 빼고, 최대 500)
 *   cancel.any { id } / refund { id, reason } / remind { id } / check { id }(포트원 다시 확인)
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400, extra: Record<string, unknown> = {}) => jsonWithCors(request, { error, ...extra }, { status });

function payPath(tenant: string, id?: string): string {
  const q = [tenant === DEFAULT_TENANT ? "" : `t=${encodeURIComponent(tenant)}`, id ? `i=${id}` : ""].filter(Boolean).join("&");
  return `/pay${q ? `?${q}` : ""}`;
}

async function withNames(invoices: Invoice[], today: string) {
  const ids = [...new Set(invoices.map((i) => i.account))];
  const rows = await readAccounts(ids);
  const names = new Map(ids.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"]));
  return invoices.map((i) => ({ ...i, name: names.get(i.account), overdue: overdue(i, today) }));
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
  const off = await moduleOffResponse(request, "pay");
  if (off) return off;
  const me = auth.accountId;
  const tenantId = currentTenant();
  const action = typeof body.action === "string" ? body.action : "";
  const id = typeof body.id === "string" ? body.id : "";
  const today = ymdOf(Date.now());
  const keys = await payKeysFor(tenantId);

  if (action === "home") {
    const config = await currentTenantConfig();
    const products = config.modules.book ? (await readProducts()).filter((p) => p.active && p.price >= 100) : [];
    return jsonWithCors(request, { invoices: await listMine(me), ready: keys !== null, products, today });
  }
  if (action === "buy") {
    const result = await buyProduct(me, typeof body.productId === "string" ? body.productId : "");
    return result.ok ? jsonWithCors(request, { invoice: result.invoice }) : bad(request, result.error);
  }
  if (action === "start") {
    if (!keys) return bad(request, "PAY_NOT_READY", 503);
    const result = await startAttempt(id, me);
    if (!result.ok) return bad(request, result.error, result.error === "NOT_FOUND" ? 404 : 409);
    return jsonWithCors(request, {
      paymentId: result.paymentId,
      storeId: keys.storeId,
      channelKey: keys.channelKey,
      orderName: result.invoice.title,
      amount: result.invoice.amount,
    });
  }
  if (action === "confirm") {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.account !== me) return bad(request, "NOT_FOUND", 404);
    const result = await confirmInvoice(id, keys, typeof body.paymentId === "string" ? body.paymentId : undefined);
    return result.ok ? jsonWithCors(request, { invoice: result.invoice, issued: result.issued }) : bad(request, result.error, 409);
  }
  if (action === "cancel") {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.account !== me || invoice.by !== "self") return bad(request, "NOT_FOUND", 404);
    const next = await cancelInvoice(id);
    return next ? jsonWithCors(request, { invoice: next }) : bad(request, "NOT_OPEN", 409);
  }

  // ── 가게 관리자 ──
  const tenant = await readTenant(tenantId);
  if (!tenant || !can(await tenantRole(tenant, me), "pay")) return bad(request, "NOT_OWNER", 403);

  if (action === "list") {
    const invoices = await withNames(await listAll(), today);
    const sum = (rows: typeof invoices) => rows.reduce((total, row) => total + row.amount, 0);
    return jsonWithCors(request, {
      invoices,
      ready: keys !== null,
      totals: {
        open: sum(invoices.filter((i) => i.status === "open")),
        overdue: sum(invoices.filter((i) => i.overdue)),
        paidThisMonth: sum(invoices.filter((i) => i.status === "paid" && i.paidAt && ymdOf(i.paidAt).slice(0, 6) === today.slice(0, 6))),
      },
    });
  }
  if (action === "create") {
    let targets: string[] = [];
    const missing: string[] = [];
    if (body.targets === "all") {
      const staff = new Set((await readStaff()).map((row) => row.id));
      targets = (await listTenantMembers(tenantId, 500)).map((m) => m.id).filter((who) => !tenant.owners.includes(who) && !staff.has(who));
    } else if (Array.isArray(body.targets)) {
      for (const raw of body.targets.slice(0, 200)) {
        const found = typeof raw === "string" ? await findAccountId(raw) : null;
        if (found) targets.push(found);
        else missing.push(String(raw));
      }
    }
    targets = [...new Set(targets)];
    if (targets.length === 0) return bad(request, "NO_TARGET", 400, { missing });
    const created: Invoice[] = [];
    for (const account of targets) {
      const result = await createInvoice({ account, title: body.title, amount: body.amount, productId: body.productId, due: body.due, note: body.note, by: me });
      if (!result.ok) return bad(request, result.error, 400, { created: created.length });
      created.push(result.invoice);
      notifyLater([account], { body: `결제 요청 · ${result.invoice.title} ${won(result.invoice.amount)}`, url: payPath(tenantId, result.invoice.id), tag: `pay-${result.invoice.id}` });
    }
    return jsonWithCors(request, { created: created.length, missing });
  }
  if (action === "cancel.any") {
    const next = await cancelInvoice(id);
    return next ? jsonWithCors(request, { invoice: next }) : bad(request, "NOT_OPEN", 409);
  }
  if (action === "refund") {
    const result = await refundInvoice(id, keys, typeof body.reason === "string" ? body.reason : "");
    if (!result.ok) return bad(request, result.error, result.error === "NOT_FOUND" ? 404 : 409, { message: result.message });
    notifyLater([result.invoice.account], { body: `환불됐어요 · ${result.invoice.title} ${won(result.invoice.amount)}`, url: payPath(tenantId), tag: `pay-${id}` });
    return jsonWithCors(request, { invoice: result.invoice, passRemoved: result.passRemoved });
  }
  if (action === "remind") {
    const invoice = await readInvoice(id);
    if (!invoice || invoice.status !== "open") return bad(request, "NOT_OPEN", 409);
    notifyLater([invoice.account], { body: `결제 요청 · ${invoice.title} ${won(invoice.amount)}`, url: payPath(tenantId, id), tag: `pay-${id}` });
    return jsonWithCors(request, { ok: true });
  }
  if (action === "check") {
    const result = await confirmInvoice(id, keys);
    return result.ok ? jsonWithCors(request, { invoice: result.invoice }) : bad(request, result.error, 409);
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
