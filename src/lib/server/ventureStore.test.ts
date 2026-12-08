import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import type { Invoice } from "../pay/rules.ts";
import {
  cancelMyOrder,
  closeProject,
  listMyOrders,
  listOrders,
  placeOrder,
  readDividends,
  readProject,
  recordDividend,
  removeReward,
  saveHolding,
  saveProject,
  saveReward,
  setOpen,
} from "./ventureStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 8, 3);

/** 결제사 없이 청구서를 결제됨으로(테스트 전용 — 실제로는 confirmInvoice가 결제사에서 확인). */
async function markPaid(invoiceId: string) {
  const key = `pay:v1:i:${invoiceId}`;
  const invoice = await kvGetJson<Invoice>(key);
  assert.ok(invoice);
  await kvSetJson(key, { ...invoice, status: "paid", paidAt: NOW, paymentId: "test" });
}

test("선구매: 열기 → 주문(청구서) → 결제되면 주문도 결제됨, 남은 개수·다시 쓰기·취소", () =>
  runWithTenant("venture-a", async () => {
    assert.deepEqual(await setOpen(true, NOW), { ok: false, error: "BAD_TITLE" }, "이름 없이 못 엶");
    assert.ok((await saveProject({ title: "후문 스터디룸", goal: 60_000, minPeople: 2, deadline: "20261231" }, NOW)).ok);
    const saved = await saveReward({ name: "10시간 이용권", price: 30_000, limit: 2 }, NOW);
    assert.ok(saved.ok);
    const rewardId = (await readProject()).rewards[0].id;

    assert.deepEqual(await placeOrder("a", rewardId, "krw", NOW), { ok: false, error: "VENTURE_CLOSED" }, "준비 중엔 주문 못 함");
    assert.ok((await setOpen(true, NOW)).ok);

    const first = await placeOrder("a", rewardId, "krw", NOW);
    assert.ok(first.ok);
    if (!first.ok) return;
    const again = await placeOrder("a", rewardId, "krw", NOW + 1);
    assert.ok(again.ok && again.order.id === first.order.id, "결제 전 주문은 다시 씀");

    const second = await placeOrder("b", rewardId, "krw", NOW);
    assert.ok(second.ok);
    assert.deepEqual(await placeOrder("c", rewardId, "krw", NOW), { ok: false, error: "SOLD_OUT" }, "결제 전 주문도 자리를 차지");

    if (second.ok) {
      const canceled = await cancelMyOrder("b", second.order.id);
      assert.ok(canceled.ok && canceled.value.status === "canceled");
      assert.deepEqual(await cancelMyOrder("a", second.order.id), { ok: false, error: "NOT_FOUND" }, "남의 주문은 못 취소");
    }

    await markPaid(first.invoiceId);
    const mine = await listMyOrders("a");
    assert.equal(mine[0].status, "paid", "청구서를 읽어 맞춤");
    assert.equal((await listOrders()).filter((o) => o.status === "paid").length, 1);

    const removed = await removeReward(rewardId, NOW);
    assert.equal(removed.rewards[0].active, false, "주문이 있는 상품은 판매만 멈춤");
  }));

test("마감 취소: 결제 전 주문은 청구 취소, 결제사 키가 없으면 환불 실패로 셈(결제됨 그대로)", () =>
  runWithTenant("venture-b", async () => {
    await saveProject({ title: "보관함", goal: 0 }, NOW);
    await saveReward({ name: "보관함 1년", price: 10_000 }, NOW);
    await setOpen(true, NOW);
    const rewardId = (await readProject()).rewards[0].id;
    const paid = await placeOrder("a", rewardId, "krw", NOW);
    const open = await placeOrder("b", rewardId, "krw", NOW);
    assert.ok(paid.ok && open.ok);
    if (paid.ok) await markPaid(paid.invoiceId);

    const closed = await closeProject("cancel", null, NOW);
    assert.ok(closed.ok);
    if (!closed.ok) return;
    assert.equal(closed.project.status, "canceled");
    assert.equal(closed.refunded, 0);
    assert.equal(closed.failed, 1);
    assert.deepEqual(closed.buyers.sort(), ["a", "b"]);
    const orders = await listOrders();
    assert.equal(orders.find((o) => o.account === "b")?.status, "canceled");
    assert.equal(orders.find((o) => o.account === "a")?.status, "paid");
    assert.deepEqual(await closeProject("launch", null, NOW), { ok: false, error: "NOT_OPEN" }, "이미 닫힘");
  }));

test("출자·배당: 지분 합 100% 넘지 않게, 배당은 지분대로 나눠 새 줄만 돌려줌", () =>
  runWithTenant("venture-c", async () => {
    assert.ok((await saveHolding("a", { paid: 300_000, sharePct: 60 }, NOW)).ok);
    assert.deepEqual(await saveHolding("b", { paid: 300_000, sharePct: 50 }, NOW), { ok: false, error: "SHARE_OVER" });
    assert.ok((await saveHolding("b", { paid: 200_000, sharePct: 40 }, NOW)).ok);
    assert.ok((await saveHolding("a", { paid: 300_000, sharePct: 55 }, NOW)).ok, "자기 지분 바꾸기는 자기 몫을 빼고 셈");
    const rows = await recordDividend(1_000_000, NOW);
    assert.ok(rows.ok);
    if (rows.ok) assert.deepEqual(rows.value.map((d) => [d.account, d.gross]), [["a", 550_000], ["b", 400_000]]);
    assert.equal((await readDividends()).length, 2);
  }));
