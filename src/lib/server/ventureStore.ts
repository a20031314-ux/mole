import { randomBytes } from "node:crypto";
import { kvGetJson, kvGetJsonMany, kvSetJson, kvZAdd, kvZRevRange } from "@community/core/server/kv.ts";
import type { PayKeys } from "@community/core/server/memberPay.ts";
import { ymdOf } from "../book/rules.ts";
import {
  cleanHolding,
  cleanPerf,
  cleanProjectInput,
  cleanReward,
  emptyProject,
  orderBlock,
  shareTotal,
  splitDividend,
  VENTURE_LIMITS,
  type Clean,
  type Dividend,
  type Holding,
  type Order,
  type PerfMonth,
  type VentureProject,
} from "../venture/rules.ts";
import { cancelInvoice, createInvoice, readInvoice, refundInvoice } from "./payStore.ts";

/**
 * 공동창업 프로젝트 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "venture").
 *
 *   venture:v1:project        프로젝트(기본 정보·선구매 상품·상태)
 *   venture:v1:o:<주문>       선구매 주문 하나(청구서 id를 들고 있음)
 *   venture:v1:orders         모든 주문(점수 = 만든 시각)
 *   venture:v1:mine:<계정>    내 주문(점수 = 만든 시각)
 *   venture:v1:holds          출자 기록[](관리자가 적음)
 *   venture:v1:perf           달마다 실적[]
 *   venture:v1:divs           배당 지급 기록[]
 *
 * 결제는 회원 결제(payStore)의 청구서를 그대로 쓴다. 결제됐는지는 청구서가 진실이고,
 * 주문을 읽을 때 결제 전 주문만 청구서를 다시 읽어 맞춘다(syncOrders) — 결제 확인이 어느 길(앱·/pay·Stripe 웹훅)로 와도 같다.
 */

const PROJECT = "venture:v1:project";
const ALL = "venture:v1:orders";
const HOLDS = "venture:v1:holds";
const PERF = "venture:v1:perf";
const DIVS = "venture:v1:divs";
const orderKey = (id: string) => `venture:v1:o:${id}`;
const mineKey = (account: string) => `venture:v1:mine:${account}`;
const newId = () => randomBytes(8).toString("hex");

export async function readProject(): Promise<VentureProject> {
  return { ...emptyProject(), ...((await kvGetJson<VentureProject>(PROJECT)) ?? {}) };
}

async function writeProject(project: VentureProject, now = Date.now()): Promise<VentureProject> {
  const next = { ...project, updatedAt: now };
  await kvSetJson(PROJECT, next);
  return next;
}

export async function saveProject(input: Record<string, unknown>, now = Date.now()): Promise<Clean<VentureProject>> {
  const cleaned = cleanProjectInput(input, await readProject());
  if (!cleaned.ok) return cleaned;
  return { ok: true, value: await writeProject(cleaned.value, now) };
}

/** 준비 중 ↔ 모집 중. 성사·취소는 closeProject로. */
export async function setOpen(open: boolean, now = Date.now()): Promise<Clean<VentureProject>> {
  const project = await readProject();
  if (!project.title) return { ok: false, error: "BAD_TITLE" };
  if (project.status === "launched" || project.status === "canceled") return { ok: false, error: "VENTURE_CLOSED" };
  return { ok: true, value: await writeProject({ ...project, status: open ? "open" : "draft" }, now) };
}

export async function saveReward(input: Record<string, unknown>, now = Date.now()): Promise<Clean<VentureProject>> {
  const project = await readProject();
  const id = typeof input.id === "string" && project.rewards.some((r) => r.id === input.id) ? input.id : newId();
  const isNew = !project.rewards.some((r) => r.id === id);
  if (isNew && project.rewards.length >= VENTURE_LIMITS.rewards) return { ok: false, error: "TOO_MANY" };
  const reward = cleanReward(input, id);
  if (!reward.ok) return reward;
  const rewards = isNew ? [...project.rewards, reward.value] : project.rewards.map((r) => (r.id === id ? reward.value : r));
  return { ok: true, value: await writeProject({ ...project, rewards }, now) };
}

/** 주문이 있는 상품은 지우지 않고 판매만 멈춘다(지난 주문의 이름·금액은 주문에 남아 있음). */
export async function removeReward(id: string, now = Date.now()): Promise<VentureProject> {
  const project = await readProject();
  const used = (await listOrders()).some((o) => o.rewardId === id);
  const rewards = used ? project.rewards.map((r) => (r.id === id ? { ...r, active: false } : r)) : project.rewards.filter((r) => r.id !== id);
  return writeProject({ ...project, rewards }, now);
}

// ── 주문 ──

async function readOrders(ids: string[]): Promise<Order[]> {
  return (await kvGetJsonMany<Order>(ids.map(orderKey))).filter((o): o is Order => o !== null);
}

/** 결제 전 주문만 청구서를 다시 읽어 상태를 맞춘다. */
async function syncOrders(orders: Order[]): Promise<Order[]> {
  const out: Order[] = [];
  for (const order of orders) {
    if (order.status !== "open") {
      out.push(order);
      continue;
    }
    const invoice = await readInvoice(order.invoiceId);
    const status = invoice?.status ?? "canceled";
    if (status === "open") {
      out.push(order);
      continue;
    }
    const next: Order = { ...order, status, paidAt: status === "paid" ? (invoice?.paidAt ?? Date.now()) : order.paidAt };
    await kvSetJson(orderKey(order.id), next);
    out.push(next);
  }
  return out;
}

export async function listOrders(limit = 2000): Promise<Order[]> {
  const ids = (await kvZRevRange(ALL, 0, limit - 1)).map((row) => row.member);
  return syncOrders(await readOrders(ids));
}

export async function listMyOrders(account: string, limit = 100): Promise<Order[]> {
  const ids = (await kvZRevRange(mineKey(account), 0, limit - 1)).map((row) => row.member);
  return syncOrders(await readOrders(ids));
}

export async function readOrder(id: string): Promise<Order | null> {
  return kvGetJson<Order>(orderKey(id));
}

export type OrderResult = { ok: true; order: Order; invoiceId: string } | { ok: false; error: string };

/**
 * 선구매 주문 = 청구서 하나. 같은 상품의 결제 전 주문이 이미 있으면 그것을 다시 쓴다(결제 창을 닫았다 다시 연 경우).
 */
export async function placeOrder(account: string, rewardId: string, currency: string, now = Date.now()): Promise<OrderResult> {
  const project = await readProject();
  const orders = await listOrders();
  const pending = orders.find((o) => o.account === account && o.rewardId === rewardId && o.status === "open");
  if (pending) return { ok: true, order: pending, invoiceId: pending.invoiceId };
  const reward = project.rewards.find((r) => r.id === rewardId);
  const blocked = orderBlock(project, reward, orders, ymdOf(now));
  if (blocked || !reward) return { ok: false, error: blocked ?? "NOT_FOUND" };
  const created = await createInvoice({ account, title: `${project.title} · ${reward.name}`, amount: reward.price, by: "self", currency }, now);
  if (!created.ok) return { ok: false, error: created.error };
  const order: Order = { id: newId(), account, rewardId, rewardName: reward.name, amount: reward.price, invoiceId: created.invoice.id, status: "open", at: now, paidAt: null };
  await kvSetJson(orderKey(order.id), order);
  await kvZAdd(ALL, now, order.id);
  await kvZAdd(mineKey(account), now, order.id);
  return { ok: true, order, invoiceId: order.invoiceId };
}

/** 내 결제 전 주문 취소(청구서도 취소). */
export async function cancelMyOrder(account: string, id: string): Promise<Clean<Order>> {
  const order = await readOrder(id);
  if (!order || order.account !== account) return { ok: false, error: "NOT_FOUND" };
  if (order.status !== "open") return { ok: false, error: "NOT_OPEN" };
  await cancelInvoice(order.invoiceId);
  const [synced] = await syncOrders([order]);
  const next = synced.status === "open" ? { ...order, status: "canceled" as const } : synced;
  await kvSetJson(orderKey(id), next);
  return { ok: true, value: next };
}

export type CloseResult = { ok: true; project: VentureProject; refunded: number; failed: number; buyers: string[] } | { ok: false; error: string };

/**
 * 마감: launch = 성사, cancel = 취소(결제된 선구매는 모두 결제사에서 환불, 결제 전은 청구 취소).
 * 환불이 실패한 주문은 결제됨으로 남고 failed로 센다(관리자가 청구 화면에서 다시).
 */
export async function closeProject(outcome: "launch" | "cancel", keys: PayKeys | null, now = Date.now()): Promise<CloseResult> {
  const project = await readProject();
  if (project.status !== "open") return { ok: false, error: "NOT_OPEN" };
  const orders = await listOrders();
  const buyers = [...new Set(orders.filter((o) => o.status === "paid" || o.status === "open").map((o) => o.account))];
  let refunded = 0;
  let failed = 0;
  if (outcome === "cancel") {
    for (const order of orders) {
      if (order.status === "open") {
        await cancelInvoice(order.invoiceId, now);
        await kvSetJson(orderKey(order.id), { ...order, status: "canceled" });
      }
      if (order.status === "paid") {
        const result = await refundInvoice(order.invoiceId, keys, "프로젝트 취소");
        if (result.ok) {
          refunded += 1;
          await kvSetJson(orderKey(order.id), { ...order, status: "refunded" });
        } else failed += 1;
      }
    }
  }
  const next = await writeProject({ ...project, status: outcome === "launch" ? "launched" : "canceled" }, now);
  return { ok: true, project: next, refunded, failed, buyers };
}

// ── 출자·실적·배당 ──

export async function readHoldings(): Promise<Holding[]> {
  return (await kvGetJson<Holding[]>(HOLDS)) ?? [];
}

export async function saveHolding(account: string, input: Record<string, unknown>, now = Date.now()): Promise<Clean<Holding[]>> {
  const holdings = await readHoldings();
  const cleaned = cleanHolding(input, account, now);
  if (!cleaned.ok) return cleaned;
  if (shareTotal(holdings, account) + cleaned.value.share > 10_000) return { ok: false, error: "SHARE_OVER" };
  const exists = holdings.some((h) => h.account === account);
  if (!exists && holdings.length >= VENTURE_LIMITS.holdings) return { ok: false, error: "TOO_MANY" };
  const next = exists ? holdings.map((h) => (h.account === account ? cleaned.value : h)) : [...holdings, cleaned.value];
  await kvSetJson(HOLDS, next);
  return { ok: true, value: next };
}

export async function removeHolding(account: string): Promise<Holding[]> {
  const next = (await readHoldings()).filter((h) => h.account !== account);
  await kvSetJson(HOLDS, next);
  return next;
}

export async function readPerf(): Promise<PerfMonth[]> {
  return ((await kvGetJson<PerfMonth[]>(PERF)) ?? []).sort((a, b) => a.month.localeCompare(b.month));
}

export async function savePerf(input: Record<string, unknown>): Promise<Clean<PerfMonth[]>> {
  const cleaned = cleanPerf(input);
  if (!cleaned.ok) return cleaned;
  const rows = await readPerf();
  const others = rows.filter((r) => r.month !== cleaned.value.month);
  if (others.length >= VENTURE_LIMITS.perfMonths) return { ok: false, error: "TOO_MANY" };
  const next = [...others, cleaned.value].sort((a, b) => a.month.localeCompare(b.month));
  await kvSetJson(PERF, next);
  return { ok: true, value: next };
}

export async function removePerf(month: string): Promise<PerfMonth[]> {
  const next = (await readPerf()).filter((r) => r.month !== month);
  await kvSetJson(PERF, next);
  return next;
}

export async function readDividends(): Promise<Dividend[]> {
  return (await kvGetJson<Dividend[]>(DIVS)) ?? [];
}

/** 배당 지급 기록 — 돈은 법인 계좌에서 각자 등록한 계좌로 보내고, 여기는 기록만. 새로 적은 줄을 돌려준다. */
export async function recordDividend(total: unknown, now = Date.now()): Promise<Clean<Dividend[]>> {
  if (typeof total !== "number" || !Number.isInteger(total) || total < 1 || total > 10_000_000_000) return { ok: false, error: "BAD_AMOUNT" };
  const holdings = await readHoldings();
  if (holdings.length === 0) return { ok: false, error: "NO_TARGET" };
  const rows = splitDividend(total, holdings, now, newId);
  const next = [...(await readDividends()), ...rows];
  await kvSetJson(DIVS, next);
  return { ok: true, value: rows };
}
