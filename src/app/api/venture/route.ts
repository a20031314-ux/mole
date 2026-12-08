import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { findAccountId, readAccounts } from "@community/core/server/accountStore.ts";
import { payCurrency, payKeysFor } from "@community/core/server/memberPay.ts";
import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { notifyLater } from "@/lib/server/notify";
import { ymdOf } from "@/lib/book/rules";
import { capitalOf, currentNav, holdingView, navSeries, progressOf, rewardLeft, won } from "@/lib/venture/rules";
import {
  cancelMyOrder,
  closeProject,
  listMyOrders,
  listOrders,
  placeOrder,
  readDividends,
  readHoldings,
  readPerf,
  readProject,
  recordDividend,
  removeHolding,
  removePerf,
  removeReward,
  saveHolding,
  savePerf,
  saveProject,
  saveReward,
  setOpen,
} from "@/lib/server/ventureStore";

export const dynamic = "force-dynamic";

/**
 * 공동창업 프로젝트(`venture` 모듈). 로그인 필요. 돈은 회원 결제(pay) 청구서로 가게 명의 PG에 바로 — 결제 창·확인은 /api/pay(start·confirm) 그대로.
 *
 * 회원
 *   home                → { project, progress, rewards(+left), orders(내 주문), ready, holding(내 출자 현황 | null), series(성사 뒤 달마다 순이익·순자산), nav(지금 순자산 — 마지막 실적 달 뒤 배당까지 뺀 값), today }
 *   order { rewardId }  → { order, invoiceId }   선구매 주문(청구서 하나). 같은 상품 결제 전 주문이 있으면 그것을 돌려줌 → 앱이 /api/pay start로 결제 창
 *   cancel { id }       → { order }               내 결제 전 주문 취소(청구도 취소)
 *
 * 가게 관리자·매니저(src/lib/roles.ts "venture")
 *   admin                                         → { project, progress, orders(이름), holdings(이름·현황), perf, dividends(이름), capital, nav }
 *   save { title, summary, goal, minPeople, deadline, capital }   기본 정보(goal·capital 원, deadline YYYYMMDD | null)
 *   open { open }                                 준비 중 ↔ 모집 중
 *   reward.save { reward } / reward.remove { id } 선구매 상품(주문이 있으면 지우지 않고 판매만 멈춤)
 *   close { outcome: "launch" | "cancel" }        마감. cancel = 결제된 선구매 모두 환불 → { refunded, failed }. 주문한 사람에게 알림
 *   hold.save { target(아이디·이메일·계정 id), paid, sharePct, note } / hold.remove { account }   출자 기록(지분 합 100% 이하)
 *   perf.save { month(YYYYMM), revenue, cost, note } / perf.remove { month }                      달마다 실적
 *   dividend { total }                            배당 지급 기록(세전 총액을 지분대로, 원천징수 15.4%). 출자자에게 알림
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

function appPath(tenant: string): string {
  return tenant === DEFAULT_TENANT ? "/" : `/?t=${encodeURIComponent(tenant)}`;
}

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const rows = await readAccounts(unique);
  return new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"]));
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
  const off = await moduleOffResponse(request, "venture");
  if (off) return off;
  const me = auth.accountId;
  const tenantId = currentTenant();
  const action = typeof body.action === "string" ? body.action : "";
  const today = ymdOf(Date.now());

  if (action === "home") {
    const [project, orders, mine, holdings, perf, dividends, keys] = await Promise.all([readProject(), listOrders(), listMyOrders(me), readHoldings(), readPerf(), readDividends(), payKeysFor(tenantId)]);
    const capital = capitalOf(project, holdings);
    const nav = currentNav(capital, perf, dividends);
    const mineHold = holdings.find((h) => h.account === me);
    return jsonWithCors(request, {
      project: { ...project, rewards: project.rewards.filter((r) => r.active) },
      progress: progressOf(project, orders, today),
      rewards: project.rewards.filter((r) => r.active).map((r) => ({ ...r, left: rewardLeft(r, orders) })),
      orders: mine,
      ready: keys !== null,
      holding: mineHold ? { ...holdingView(mineHold, nav, dividends), dividends: dividends.filter((d) => d.account === me) } : null,
      series: project.status === "launched" ? navSeries(capital, perf, dividends) : [],
      nav: project.status === "launched" ? nav : null,
      today,
    });
  }
  if (action === "order") {
    if (body.rewardId !== undefined && typeof body.rewardId !== "string") return bad(request, "NOT_FOUND", 404);
    const keys = await payKeysFor(tenantId);
    if (!keys) return bad(request, "PAY_NOT_READY", 503);
    const result = await placeOrder(me, (body.rewardId as string) ?? "", payCurrency(keys));
    return result.ok ? jsonWithCors(request, { order: result.order, invoiceId: result.invoiceId }) : bad(request, result.error, result.error === "NOT_FOUND" ? 404 : 409);
  }
  if (action === "cancel") {
    const result = await cancelMyOrder(me, typeof body.id === "string" ? body.id : "");
    return result.ok ? jsonWithCors(request, { order: result.value }) : bad(request, result.error, result.error === "NOT_FOUND" ? 404 : 409);
  }

  // ── 가게 관리자·매니저 ──
  const tenant = await readTenant(tenantId);
  if (!tenant || !can(await tenantRole(tenant, me), "venture")) return bad(request, "NOT_OWNER", 403);

  if (action === "admin") {
    const [project, orders, holdings, perf, dividends] = await Promise.all([readProject(), listOrders(), readHoldings(), readPerf(), readDividends()]);
    const names = await namesOf([...orders.map((o) => o.account), ...holdings.map((h) => h.account), ...dividends.map((d) => d.account)]);
    const capital = capitalOf(project, holdings);
    const nav = currentNav(capital, perf, dividends);
    return jsonWithCors(request, {
      project,
      progress: progressOf(project, orders, today),
      orders: orders.map((o) => ({ ...o, name: names.get(o.account) })),
      holdings: holdings.map((h) => ({ ...h, name: names.get(h.account), view: holdingView(h, nav, dividends) })),
      perf,
      dividends: dividends.map((d) => ({ ...d, name: names.get(d.account) })),
      capital,
      nav,
      today,
    });
  }
  if (action === "save") {
    const result = await saveProject(body);
    return result.ok ? jsonWithCors(request, { project: result.value }) : bad(request, result.error);
  }
  if (action === "open") {
    const result = await setOpen(body.open === true);
    return result.ok ? jsonWithCors(request, { project: result.value }) : bad(request, result.error, 409);
  }
  if (action === "reward.save") {
    const result = await saveReward(typeof body.reward === "object" && body.reward !== null ? (body.reward as Record<string, unknown>) : {});
    return result.ok ? jsonWithCors(request, { project: result.value }) : bad(request, result.error);
  }
  if (action === "reward.remove") {
    return jsonWithCors(request, { project: await removeReward(typeof body.id === "string" ? body.id : "") });
  }
  if (action === "close") {
    if (body.outcome !== "launch" && body.outcome !== "cancel") return bad(request, "BAD_OUTCOME");
    const result = await closeProject(body.outcome, await payKeysFor(tenantId));
    if (!result.ok) return bad(request, result.error, 409);
    const title = result.project.title;
    notifyLater(result.buyers, {
      body: body.outcome === "launch" ? `성사됐어요 · ${title}` : `취소됐어요 · ${title} · 결제한 금액은 환불돼요`,
      url: appPath(tenantId),
      tag: `venture-close`,
    });
    return jsonWithCors(request, { project: result.project, refunded: result.refunded, failed: result.failed });
  }
  if (action === "hold.save") {
    const account = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!account) return bad(request, "NO_TARGET");
    const result = await saveHolding(account, body);
    return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error);
  }
  if (action === "hold.remove") {
    await removeHolding(typeof body.account === "string" ? body.account : "");
    return jsonWithCors(request, { ok: true });
  }
  if (action === "perf.save") {
    const result = await savePerf(body);
    return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error);
  }
  if (action === "perf.remove") {
    await removePerf(typeof body.month === "string" ? body.month : "");
    return jsonWithCors(request, { ok: true });
  }
  if (action === "dividend") {
    const result = await recordDividend(body.total);
    if (!result.ok) return bad(request, result.error);
    const project = await readProject();
    for (const row of result.value) notifyLater([row.account], { body: `배당 ${won(row.net)} · ${project.title}`, url: appPath(tenantId), tag: `venture-div-${row.id}` });
    return jsonWithCors(request, { ok: true });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
