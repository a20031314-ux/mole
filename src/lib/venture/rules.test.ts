import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanHolding,
  cleanProjectInput,
  cleanReward,
  currentNav,
  emptyProject,
  holdingView,
  navSeries,
  orderBlock,
  progressOf,
  rewardLeft,
  shareTotal,
  splitDividend,
  type Order,
  type VentureProject,
} from "./rules.ts";

const project = (over: Partial<VentureProject> = {}): VentureProject => ({ ...emptyProject(), title: "스터디룸", goal: 100_000, minPeople: 2, deadline: "20261220", status: "open", ...over });
const order = (over: Partial<Order>): Order => ({ id: "o", account: "a", rewardId: "r1", rewardName: "이용권", amount: 30_000, invoiceId: "i", status: "paid", at: 0, paidAt: 0, ...over });

test("기본 정보: 이름 필수, 목표·인원은 0 이상 정수, 마감은 있는 날짜만", () => {
  assert.deepEqual(cleanProjectInput({ title: "" }, emptyProject()), { ok: false, error: "BAD_TITLE" });
  assert.deepEqual(cleanProjectInput({ title: "가", goal: -1 }, emptyProject()), { ok: false, error: "BAD_GOAL" });
  assert.deepEqual(cleanProjectInput({ title: "가", deadline: "20260230" }, emptyProject()), { ok: false, error: "BAD_DAY" });
  const ok = cleanProjectInput({ title: "  후문   스터디룸 ", goal: 5_000_000, minPeople: 40, deadline: "20261231", capital: "" }, emptyProject());
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.title, "후문 스터디룸");
    assert.equal(ok.value.capital, null, "빈 출자 총액 = 출자 기록 합으로");
    assert.equal(ok.value.status, "draft", "상태는 기본 정보 저장으로 안 바뀜");
  }
});

test("선구매 상품: 100원~1,000만 원, 개수 0 = 제한 없음", () => {
  assert.deepEqual(cleanReward({ name: "이용권", price: 50 }, "r"), { ok: false, error: "BAD_AMOUNT" });
  const r = cleanReward({ name: "10시간 이용권", price: 30_000, limit: 2, note: "오픈 첫 달부터" }, "r");
  assert.ok(r.ok && r.value.active && r.value.limit === 2);
});

test("모집 현황: 결제된 주문만, 사람은 중복 없이, 목표·인원 둘 다 채워야 성사 조건", () => {
  const orders = [order({ account: "a" }), order({ account: "a", id: "o2" }), order({ account: "b", id: "o3", status: "open" })];
  const p = progressOf(project(), orders, "20261208");
  assert.equal(p.raised, 60_000);
  assert.equal(p.people, 1);
  assert.equal(p.goalPct, 60);
  assert.equal(p.met, false);
  assert.equal(p.daysLeft, 12);
  const full = progressOf(project(), [...orders, order({ account: "b", id: "o4", amount: 50_000 })], "20261208");
  assert.equal(full.met, true);
  assert.equal(full.goalPct, 100);
});

test("주문: 모집 중·마감 전·판매 중·남은 개수 있을 때만", () => {
  const reward = { id: "r1", name: "이용권", price: 30_000, limit: 2, note: "", active: true };
  const taken = [order({ status: "paid" }), order({ id: "o2", status: "open" })];
  assert.equal(rewardLeft(reward, taken), 0, "결제 전 주문도 자리를 차지");
  assert.equal(orderBlock(project(), reward, taken, "20261208"), "SOLD_OUT");
  assert.equal(orderBlock(project(), reward, [], "20261221"), "VENTURE_CLOSED", "마감 지남");
  assert.equal(orderBlock(project({ status: "draft" }), reward, [], "20261208"), "VENTURE_CLOSED");
  assert.equal(orderBlock(project(), { ...reward, active: false }, [], "20261208"), "NOT_FOUND");
  assert.equal(orderBlock(project(), { ...reward, limit: 0 }, taken, "20261208"), null);
});

test("지분: % → 만분율, 합 100% 넘지 않게 셀 때 바꾸는 사람은 빼고", () => {
  assert.deepEqual(cleanHolding({ paid: 300_000, sharePct: 0 }, "a", 0), { ok: false, error: "BAD_SHARE" });
  const h = cleanHolding({ paid: 300_000, sharePct: 2.5 }, "a", 0);
  assert.ok(h.ok && h.value.share === 250);
  const list = [{ account: "a", paid: 1, share: 6000, note: "", at: 0 }, { account: "b", paid: 1, share: 3000, note: "", at: 0 }];
  assert.equal(shareTotal(list), 9000);
  assert.equal(shareTotal(list, "a"), 3000);
});

test("순자산·지금 가치·수익률: 출자 + 누적 순이익 − 배당(세전), 받은 배당은 세후로 더함", () => {
  const perf = [
    { month: "202603", revenue: 4_800_000, cost: 5_000_000, note: "" },
    { month: "202604", revenue: 6_000_000, cost: 5_200_000, note: "" },
    { month: "202605", revenue: 6_400_000, cost: 5_200_000, note: "" },
  ];
  const series = navSeries(15_000_000, perf, []);
  assert.deepEqual(series.map((p) => p.nav), [14_800_000, 15_600_000, 16_800_000]);
  const holder = { account: "a", paid: 300_000, share: 200, note: "", at: 0 };
  const before = holdingView(holder, currentNav(15_000_000, perf, []), []);
  assert.equal(before.value, 336_000);
  assert.equal(before.returnPct, 12);

  // 6월에 배당 90만 원(세전) — 지분 2%면 18,000원, 세금 15.4% 2,772원, 받은 돈 15,228원.
  const june = Date.UTC(2026, 5, 15);
  const rest = { account: "b", paid: 14_700_000, share: 9800, note: "", at: 0 };
  let n = 0;
  const divs = splitDividend(900_000, [holder, rest], june, () => `d${(n += 1)}`);
  assert.deepEqual(divs[0], { id: "d1", account: "a", at: june, gross: 18_000, tax: 2_772, net: 15_228 });
  assert.equal(divs[1].gross, 882_000);
  const nav = currentNav(15_000_000, perf, divs);
  assert.equal(nav, 15_900_000, "마지막 실적 달 뒤 배당도 순자산에서 뺌");
  const after = holdingView(holder, nav, divs);
  assert.equal(after.value, 318_000);
  assert.equal(after.received, 15_228);
  assert.equal(after.returnPct, 11.1, "배당은 가치에서 받은 돈으로 옮겨갈 뿐, 세금만큼만 줄어듦");
});

test("넣은 돈이 0인 기여 지분은 수익률 없음", () => {
  assert.equal(holdingView({ account: "a", paid: 0, share: 50, note: "", at: 0 }, 1_000_000, []).returnPct, null);
});
