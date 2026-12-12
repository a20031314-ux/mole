"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { payApi, payInvoice, takeReturnedPayment } from "@/lib/pay/client";
import { ventureApi, type VentureHome } from "@/lib/venture/client";
import { monthLabel, ORDER_LABELS, pctLabel, STATUS_LABELS, won, type Order } from "@/lib/venture/rules";
import { VentureChart } from "./venture/VentureChart";
import { Button, ErrorLine } from "./ui";

/**
 * 프로젝트 탭(`venture` 모듈): 모집 현황 → 선구매 → 내 주문 → 내 지분(넣은 돈·받은 돈·지금 가치·수익률·추이) → 실적.
 * 결제는 회원 결제 청구서(/api/pay start·confirm). 모바일 결제 창에서 돌아오면 주소의 i=로 확인.
 * 스토어 앱 안에서는 결제 버튼을 숨긴다(예약 탭과 같음 — 웹에서 결제).
 */
export function Venture() {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  const [home, setHome] = useState<VentureHome | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const returned = useRef(false);
  const native = Capacitor.isNativePlatform();

  const load = useCallback(() => ventureApi.home().then(setHome, setError), []);

  useEffect(() => {
    const back = returned.current ? null : takeReturnedPayment();
    returned.current = true;
    const first = back
      ? back.failed
        ? Promise.reject(new Error("CANCELED"))
        : payApi.confirm(back.id, back.paymentId).then(() => setNotice("결제했어요"))
      : Promise.resolve();
    void first.catch(setError).finally(load);
  }, [load]);

  async function run(work: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const done = await work();
      if (done) setNotice(done);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
      await load();
    }
  }

  async function pay(invoiceId: string): Promise<string | void> {
    if (!account) return;
    const result = await payInvoice(invoiceId, account.id);
    if ("redirected" in result) return;
    if ("error" in result) throw new Error(result.error === "CANCELED" ? "CANCELED" : "PAY_FAILED");
    return "결제했어요";
  }

  if (!home) {
    return <div className="flex-1 px-5">{error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>}</div>;
  }

  const { project, progress } = home;
  const canPay = progress.open && home.ready && !native;
  const openOrders = home.orders.filter((o) => o.status === "open");
  const pastOrders = home.orders.filter((o) => o.status !== "open");
  const holding = home.holding;
  // 그래프 마지막 점 = 지금(마지막 실적 달 뒤에 준 배당까지 반영) — 위 숫자와 같게.
  const navs = home.series.map((p, i) => (i === home.series.length - 1 && home.nav !== null ? home.nav : p.nav));

  return (
    <div className="flex-1 space-y-8 overflow-y-auto px-5 pb-10">
      <section className="space-y-3 rounded-2xl border border-line px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-serif text-[22px] leading-snug">{project.title || "…"}</h2>
          <span className={`shrink-0 text-[13px] ${project.status === "launched" ? "text-marigold" : "text-muted"}`}>
            {STATUS_LABELS[project.status]}
            {project.status === "open" && progress.daysLeft !== null && (progress.daysLeft >= 0 ? ` · D-${progress.daysLeft}` : " · 마감")}
          </span>
        </div>
        {project.summary && <p className="whitespace-pre-line text-[14px] leading-relaxed text-muted">{project.summary}</p>}
        {project.goal > 0 && (
          <div className="h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuenow={progress.goalPct} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-marigold" style={{ width: `${progress.goalPct}%` }} />
          </div>
        )}
        <dl className="grid grid-cols-3 gap-2 text-[13px]">
          <Stat label={project.goal > 0 ? `목표 ${won(project.goal)}` : "모인 금액"} value={project.goal > 0 ? `${progress.goalPct}%` : won(progress.raised)} />
          <Stat label={project.minPeople > 0 ? `최소 ${project.minPeople}명` : "참여"} value={`${progress.people}명`} />
          <Stat label="모인 금액" value={won(progress.raised)} />
        </dl>
      </section>

      {notice && <p className="text-[14px] text-marigold">{notice}</p>}
      <ErrorLine error={error} />

      {home.rewards.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-serif text-[20px]">선구매</h2>
          <ul className="divide-y divide-line">
            {home.rewards.map((r) => {
              const soldOut = r.left !== null && r.left <= 0;
              return (
                <li key={r.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-[15px]">{r.name}</p>
                    <p className="text-[13px] text-muted">
                      {r.note}
                      {r.note && r.left !== null ? " · " : ""}
                      {r.left !== null ? (soldOut ? "마감" : `${r.left}개 남음`) : ""}
                    </p>
                  </div>
                  {canPay && !soldOut ? (
                    <Button
                      className="h-10 shrink-0 px-4 text-[14px]"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const { invoiceId } = await ventureApi.order(r.id);
                          return pay(invoiceId);
                        })
                      }
                    >
                      {won(r.price)}
                    </Button>
                  ) : (
                    <span className="shrink-0 text-[14px] text-muted">{won(r.price)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(openOrders.length > 0 || pastOrders.length > 0) && (
        <section className="space-y-2">
          <h2 className="font-serif text-[20px]">내 주문</h2>
          <ul className="divide-y divide-line text-[14px]">
            {[...openOrders, ...pastOrders].map((o) => (
              <OrderRow
                key={o.id}
                order={o}
                busy={busy}
                canPay={home.ready && !native}
                onPay={() => void run(() => pay(o.invoiceId))}
                onCancel={() => void run(async () => void (await ventureApi.cancel(o.id)))}
              />
            ))}
          </ul>
        </section>
      )}

      {holding && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-serif text-[20px]">내 지분</h2>
            <span className="text-[13px] text-muted">{pctLabel(holding.share)}</span>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-[13px]">
            <Stat label="넣은 돈" value={won(holding.paid)} />
            <Stat label="받은 배당" value={won(holding.received)} />
            <Stat label="지금 가치 · 추정" value={won(holding.value)} />
          </dl>
          {holding.returnPct !== null && (
            <p className="flex items-baseline justify-between text-[14px]">
              <span className="text-muted">수익률</span>
              <span className={`text-[18px] font-semibold ${holding.returnPct >= 0 ? "text-marigold" : "text-rose"}`}>
                {holding.returnPct >= 0 ? "+" : ""}
                {holding.returnPct}%
              </span>
            </p>
          )}
          {home.series.length > 0 && (
            <div className="space-y-1">
              <VentureChart labels={home.series.map((p) => monthLabel(p.month))} main={navs.map((nav) => Math.floor((nav * holding.share) / 10_000))} base={home.series.map(() => holding.paid)} />
              <p className="flex gap-4 text-[12px] text-muted">
                <span>— 지금 가치</span>
                <span>- - 넣은 돈</span>
                <span className="ml-auto">만 원 · 장부가</span>
              </p>
            </div>
          )}
          {holding.dividends.length > 0 && (
            <ul className="divide-y divide-line text-[14px]">
              {holding.dividends.map((d) => (
                <li key={d.id} className="flex justify-between py-2">
                  <span className="text-muted">배당 · {new Date(d.at).toLocaleDateString("ko-KR")}</span>
                  <span>
                    {won(d.net)} <span className="text-[12px] text-muted">세전 {won(d.gross)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {home.series.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-serif text-[20px]">실적</h2>
          <VentureChart labels={home.series.map((p) => monthLabel(p.month))} main={navs} />
          <p className="text-right text-[12px] text-muted">순자산 · 만 원</p>
          <ul className="divide-y divide-line text-[14px]">
            {[...home.series].reverse().map((p) => (
              <li key={p.month} className="flex justify-between py-2">
                <span className="text-muted">{monthLabel(p.month)} 순이익</span>
                <span className={p.profit < 0 ? "text-rose" : ""}>{won(p.profit)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dd className="truncate text-[16px] font-semibold text-ink">{value}</dd>
      <dt className="text-muted">{label}</dt>
    </div>
  );
}

function OrderRow({ order, busy, canPay, onPay, onCancel }: { order: Order; busy: boolean; canPay: boolean; onPay: () => void; onCancel: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <span className="min-w-0 truncate">{order.rewardName}</span>
      {order.status === "open" ? (
        <span className="flex shrink-0 items-center gap-3">
          {canPay && (
            <button className="text-marigold" disabled={busy} onClick={onPay}>
              {won(order.amount)} 결제
            </button>
          )}
          <button className="text-muted hover:text-rose" disabled={busy} onClick={onCancel}>
            취소
          </button>
        </span>
      ) : (
        <span className="shrink-0 text-muted">
          {won(order.amount)} · {ORDER_LABELS[order.status]}
        </span>
      )}
    </li>
  );
}
