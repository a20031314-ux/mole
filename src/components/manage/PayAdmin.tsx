"use client";

import { useCallback, useEffect, useState } from "react";
import { copyText } from "@/lib/copy";
import { payAdmin, type AdminInvoice } from "@/lib/pay/client";
import { STATUS_LABELS, invoiceMoney, productAmount } from "@/lib/pay/rules";
import { formatMoney, minorPerMajor, toMinor } from "@community/core/money.ts";
import { bookAdmin } from "@/lib/book/client";
import { dayLabel, ymdOf, type PassProduct } from "@/lib/book/rules";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 가게 관리자 "청구" 탭(회원 결제 모듈): 합계(결제 전·미납·이번 달) → 청구 만들기(회원 전체 또는 아이디들,
 * 이용권 종류를 고르면 결제될 때 이용권 자동 발급) → 목록(결제 전·미납·결제됨·전체, 다시 알림·결제 확인·링크 복사·취소·환불).
 * 결제는 가게 명의 PG(포트원 또는 Stripe, 운영자가 /ops에서 키를 넣음). 금액은 가게 결제 통화로.
 */
type Filter = "open" | "overdue" | "paid" | "all";

export function PayAdmin({ tenant, book }: { tenant: string; book: boolean }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof payAdmin.list>> | null>(null);
  const [products, setProducts] = useState<PassProduct[]>([]);
  const [filter, setFilter] = useState<Filter>("open");
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => setData(await payAdmin.list()), []);
  useEffect(() => {
    payAdmin.list().then(setData, setError);
    if (book) bookAdmin.products().then((r) => setProducts(r.products.filter((p) => p.active)), () => undefined);
  }, [book]);

  async function run(work: () => Promise<unknown>, done = "") {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await work();
      setNotice(done);
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>;
  const rows = data.invoices.filter((i) => (filter === "all" ? true : filter === "overdue" ? i.overdue : i.status === filter));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 text-center">
        <Total label="결제 전" value={data.totals.open} currency={data.currency} />
        <Total label="미납" value={data.totals.overdue} currency={data.currency} alert={data.totals.overdue > 0} />
        <Total label="이번 달 결제" value={data.totals.paidThisMonth} currency={data.currency} />
      </div>
      {!data.ready && <p className="text-[14px] text-rose">결제 준비 중 — 가게 PG 키가 없어요(운영자)</p>}
      {notice && <p className="text-[14px] text-marigold">{notice}</p>}
      <ErrorLine error={error} />

      <Section title="청구 만들기">
        <CreateForm products={products} currency={data.currency} busy={busy} onCreate={(input) => run(async () => {
          const r = await payAdmin.create(input);
          setNotice(`${r.created}명에게 보냄${r.missing.length ? ` · 못 찾음 ${r.missing.join(", ")}` : ""}`);
        })} />
      </Section>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["open", "결제 전"],
            ["overdue", "미납"],
            ["paid", "결제됨"],
            ["all", "전체"],
          ] as [Filter, string][]
        ).map(([id, label]) => (
          <Chip key={id} on={filter === id} onClick={() => setFilter(id)}>
            {label}
          </Chip>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted">없음</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((invoice) => (
            <InvoiceRow key={invoice.id} invoice={invoice} tenant={tenant} busy={busy} run={run} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Total({ label, value, currency, alert }: { label: string; value: number; currency: string; alert?: boolean }) {
  return (
    <div className="rounded-2xl border border-line px-2 py-3">
      <p className="text-[12px] text-muted">{label}</p>
      <p className={`font-semibold ${alert ? "text-rose" : ""}`}>{formatMoney(value, currency)}</p>
    </div>
  );
}

function CreateForm({ products, currency, busy, onCreate }: { products: PassProduct[]; currency: string; busy: boolean; onCreate: (input: Parameters<typeof payAdmin.create>[0]) => Promise<void> }) {
  const [everyone, setEveryone] = useState(false);
  const [targets, setTargets] = useState("");
  const [productId, setProductId] = useState("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [due, setDue] = useState("");
  const product = products.find((p) => p.id === productId);
  const cents = minorPerMajor(currency) > 1;

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Chip on={!everyone} onClick={() => setEveryone(false)}>
          고른 사람
        </Chip>
        <Chip on={everyone} onClick={() => setEveryone(true)}>
          회원 전체
        </Chip>
      </div>
      {!everyone && (
        <Field label="아이디·이메일(쉼표로 여러 명)">
          <input className={inputClass} value={targets} onChange={(e) => setTargets(e.target.value)} />
        </Field>
      )}
      {products.length > 0 && (
        <Field label="이용권(결제되면 자동 발급)">
          <select className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)}>
            <option value="">없음</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.price > 0 ? ` · ${formatMoney(productAmount(p.price, currency) ?? 0, currency)}` : ""}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="항목">
          <input className={inputClass} maxLength={40} placeholder={product?.name ?? "11월 회비"} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={`금액(${currency === "krw" ? "원" : currency.toUpperCase()})`}>
          <input
            className={inputClass}
            inputMode={cents ? "decimal" : "numeric"}
            placeholder={product?.price ? String(product.price) : ""}
            value={amount}
            onChange={(e) => setAmount(cents ? e.target.value.replace(/[^0-9.]/g, "").replace(/(\.\d{0,2}).*$/, "$1") : e.target.value.replace(/\D/g, ""))}
          />
        </Field>
      </div>
      <Field label="기한">
        <input type="date" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
      </Field>
      <Button
        disabled={busy || (!everyone && !targets.trim())}
        onClick={() =>
          void onCreate({
            targets: everyone ? "all" : targets.split(/[,\s]+/).filter(Boolean),
            productId: productId || undefined,
            title: title.trim() || undefined,
            amount: amount ? (toMinor(Number(amount), currency) ?? undefined) : undefined,
            due: due ? due.replaceAll("-", "") : undefined,
          }).then(() => {
            setTargets("");
            setTitle("");
            setAmount("");
          })
        }
      >
        보내기
      </Button>
    </div>
  );
}

function InvoiceRow({ invoice, tenant, busy, run }: { invoice: AdminInvoice; tenant: string; busy: boolean; run: (work: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const [refunding, setRefunding] = useState(false);
  const [reason, setReason] = useState("");
  const link = `${window.location.origin}/pay?t=${encodeURIComponent(tenant)}&i=${invoice.id}`;
  return (
    <li className="space-y-2 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[15px]">
            {invoice.name} · {invoice.title}
          </p>
          <p className={`text-[13px] ${invoice.overdue ? "text-rose" : "text-muted"}`}>
            {invoice.overdue ? "미납" : STATUS_LABELS[invoice.status]}
            {invoice.due && ` · ${dayLabel(invoice.due)}까지`}
            {invoice.paidAt && ` · ${dayLabel(ymdOf(invoice.paidAt))} 결제${invoice.method ? `(${invoice.method})` : ""}`}
            {invoice.by === "self" && " · 직접 구매"}
          </p>
        </div>
        <p className="shrink-0 font-semibold">{invoiceMoney(invoice)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        {invoice.status === "open" && (
          <>
            <button className="text-marigold" disabled={busy} onClick={() => void run(() => payAdmin.remind(invoice.id), "다시 알렸어요")}>
              다시 알림
            </button>
            <button className="text-muted hover:text-ink" disabled={busy} onClick={() => void copyText(link)}>
              링크 복사
            </button>
            {invoice.attempts.length > 0 && (
              <button className="text-muted hover:text-ink" disabled={busy} onClick={() => void run(() => payAdmin.check(invoice.id), "결제됨으로 확인했어요")}>
                결제 확인
              </button>
            )}
            <button className="text-muted hover:text-rose" disabled={busy} onClick={() => void run(() => payAdmin.cancel(invoice.id), "청구를 취소했어요")}>
              취소
            </button>
          </>
        )}
        {invoice.status === "paid" &&
          (refunding ? (
            <span className="flex flex-wrap items-center gap-2">
              <input className="h-9 rounded-full border border-line bg-surface px-3" placeholder="환불 사유" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button tone="danger" className="h-9 text-[13px]" disabled={busy} onClick={() => void run(async () => {
                const r = await payAdmin.refund(invoice.id, reason);
                return r;
              }, "환불했어요")}>
                전액 환불
              </Button>
              <button className="text-muted" onClick={() => setRefunding(false)}>
                그대로 두기
              </button>
            </span>
          ) : (
            <button className="text-muted hover:text-rose" onClick={() => setRefunding(true)}>
              환불
            </button>
          ))}
      </div>
    </li>
  );
}
