"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { refreshAccount } from "@community/core/account/client.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import { appPath } from "@/lib/install";
import { payApi, payInvoice, takeReturnedPayment, type PayHome } from "@/lib/pay/client";
import { STATUS_LABELS, invoiceMoney, overdue, productAmount, type Invoice } from "@/lib/pay/rules";
import { formatMoney } from "@community/core/money.ts";

import { dayLabel } from "@/lib/book/rules";
import { loadTenantConfig, readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { PENDING_CHECKIN } from "./CheckinScreen";
import { Button, ErrorLine } from "./ui";

/**
 * 결제(/pay?t=<가게>&i=<청구>) — 알림·관리자가 보낸 링크·앱 안 "결제"에서 열린다.
 * 결제 전 청구(미납 표시) → 결제 창(포트원) 또는 결제 페이지(Stripe) → 서버 확인. 판매 중인 이용권 사기. 지난 내역.
 * 로그인 전이면 키를 잠깐 두고 앱으로 → 로그인 뒤 다시 이리로(App.tsx, 출석과 같은 자리).
 */
const noSubscribe = () => () => {};
const readFocus = () => new URLSearchParams(window.location.search).get("i") ?? "";

export function PayScreen() {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  const tenantState = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  const tenant = useSyncExternalStore(noSubscribe, clientTenant, () => null);
  const focus = useSyncExternalStore(noSubscribe, readFocus, () => "");
  const [ready, setReady] = useState(false);
  const [home, setHome] = useState<PayHome | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const returned = useRef(false);

  const load = useCallback(() => payApi.home().then(setHome, setError), []);

  useEffect(() => {
    void loadTenantConfig();
    void refreshAccount().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!account) {
      try {
        localStorage.setItem(PENDING_CHECKIN, JSON.stringify({ href: window.location.href, at: Date.now() }));
      } catch {}
      return;
    }
    // 모바일: 결제 창에서 돌아왔으면 먼저 확인.
    const back = returned.current ? null : takeReturnedPayment();
    returned.current = true;
    const first = back
      ? back.failed
        ? Promise.reject(new Error("CANCELED"))
        : payApi.confirm(back.id, back.paymentId).then((r) => setNotice(r.issued ? "결제했어요 · 이용권이 들어왔어요" : "결제했어요"))
      : Promise.resolve();
    void first.catch(setError).finally(load);
  }, [ready, account, load]);

  async function pay(invoice: Invoice) {
    if (!account) return;
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      const result = await payInvoice(invoice.id, account.id);
      if ("redirected" in result) return;
      if ("error" in result) setError(new Error(result.error === "CANCELED" ? "CANCELED" : "PAY_FAILED"));
      else setNotice(result.issued ? "결제했어요 · 이용권이 들어왔어요" : "결제했어요");
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
      await load();
    }
  }

  async function act(work: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await work();
      if (done) setNotice(done);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
      await load();
    }
  }

  const name = tenantState.config.name;
  const back = appPath(tenant);

  if (!ready) return <Center>…</Center>;
  if (!account) {
    return (
      <Center>
        <p className="text-[15px] text-muted">{name}</p>
        <p className="font-serif text-[24px]">로그인이 필요해요</p>
        <a className="rounded-full bg-marigold px-6 py-3 font-semibold text-night" href={back}>
          로그인하기
        </a>
      </Center>
    );
  }

  const open = home?.invoices.filter((i) => i.status === "open") ?? [];
  const past = home?.invoices.filter((i) => i.status !== "open") ?? [];

  return (
    <main className="mx-auto w-full max-w-md space-y-8 px-5 pb-16 pt-10">
      <header className="flex items-center justify-between">
        <h1 className="font-serif text-[28px]">결제</h1>
        <a className="text-[14px] text-muted" href={back}>
          {name}
        </a>
      </header>
      {notice && <p className="text-[15px] text-marigold">{notice}</p>}
      <ErrorLine error={error} />
      {home === null ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          {!home.ready && <p className="text-[14px] text-muted">결제 준비 중</p>}
          <section className="space-y-2">
            {open.length === 0 ? (
              <p className="text-[15px] text-muted">낼 것 없음</p>
            ) : (
              open.map((invoice) => (
                <div key={invoice.id} className={`space-y-3 rounded-2xl border px-4 py-4 ${invoice.id === focus ? "border-marigold" : "border-line"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[16px]">{invoice.title}</p>
                      <p className={`text-[13px] ${overdue(invoice, home.today) ? "text-rose" : "text-muted"}`}>
                        {invoice.due ? `${dayLabel(invoice.due)}까지${overdue(invoice, home.today) ? " · 기한 지남" : ""}` : "기한 없음"}
                      </p>
                    </div>
                    <p className="shrink-0 font-semibold">{invoiceMoney(invoice)}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Button className="h-10 px-5 text-[14px]" disabled={busy || !home.ready} onClick={() => void pay(invoice)}>
                      결제
                    </Button>
                    {invoice.attempts.length > 0 && (
                      <button className="text-[13px] text-muted hover:text-ink" disabled={busy} onClick={() => void act(() => payApi.confirm(invoice.id), "결제를 확인했어요")}>
                        결제 확인
                      </button>
                    )}
                    {invoice.by === "self" && (
                      <button className="ml-auto text-[13px] text-muted hover:text-rose" disabled={busy} onClick={() => void act(() => payApi.cancel(invoice.id))}>
                        취소
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </section>

          {home.products.length > 0 && home.ready && (
            <section className="space-y-2">
              <h2 className="font-serif text-[20px]">이용권</h2>
              <ul className="divide-y divide-line">
                {home.products.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                    <span>
                      {p.name}
                      <span className="ml-2 text-[13px] text-muted">{p.kind === "count" ? `${p.count}회 · ${p.days}일` : `${p.days}일`}</span>
                    </span>
                    <Button
                      tone="quiet"
                      className="h-10 shrink-0 px-4 text-[14px]"
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          const { invoice } = await payApi.buy(p.id);
                          await pay(invoice);
                        })
                      }
                    >
                      {formatMoney(productAmount(p.price, home.currency) ?? 0, home.currency)}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {past.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-serif text-[20px]">지난 내역</h2>
              <ul className="divide-y divide-line text-[14px]">
                {past.map((invoice) => (
                  <li key={invoice.id} className="flex justify-between gap-3 py-2.5">
                    <span>{invoice.title}</span>
                    <span className="text-muted">
                      {invoiceMoney(invoice)} · {STATUS_LABELS[invoice.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">{children}</main>;
}
