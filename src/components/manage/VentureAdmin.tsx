"use client";

import { useCallback, useEffect, useState } from "react";
import { ventureAdmin, type VentureAdminView } from "@/lib/venture/client";
import { monthLabel, ORDER_LABELS, pctLabel, STATUS_LABELS, won, type Reward } from "@/lib/venture/rules";
import { VentureChart } from "../venture/VentureChart";
import { Button, ErrorLine, Field, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 관리자 "프로젝트" 탭(`venture` 모듈): 기본 정보·모집 열기·마감(성사 / 취소·환불) → 선구매 상품 → 주문 → 실적 → 출자·지분 → 배당 기록.
 * 결제·환불 자체는 회원 결제(청구) 탭과 같은 청구서. 배당은 기록만(돈은 법인 계좌에서 보냄).
 */
const num = (value: string) => (value.trim() === "" ? 0 : Number(value.replace(/[,\s]/g, "")));
const ymdToInput = (ymd: string | null) => (ymd ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : "");
const inputToYmd = (value: string) => (value ? value.replaceAll("-", "") : null);

export function VentureAdmin() {
  const [view, setView] = useState<VentureAdminView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(() => ventureAdmin.get().then(setView, setError), []);
  useEffect(() => {
    void load();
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

  if (!view) return <div>{error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>}</div>;
  const { project, progress } = view;
  const paidOrders = view.orders.filter((o) => o.status === "paid");

  return (
    <div className="space-y-5">
      {notice && <p className="text-[14px] text-marigold">{notice}</p>}
      <ErrorLine error={error} />

      <Section title="프로젝트">
        <div className="mb-4 flex flex-wrap items-center gap-3 text-[14px]">
          <span className={project.status === "open" ? "text-marigold" : "text-muted"}>{STATUS_LABELS[project.status]}</span>
          <span className="text-muted">
            {won(progress.raised)}
            {project.goal > 0 ? ` / ${won(project.goal)} · ${progress.goalPct}%` : ""} · {progress.people}명
            {project.minPeople > 0 ? ` / ${project.minPeople}명` : ""}
            {progress.daysLeft !== null ? ` · D-${progress.daysLeft}` : ""}
          </span>
          {progress.met && project.status === "open" && <span className="text-marigold">조건 충족</span>}
        </div>
        <ProjectForm key={project.updatedAt} view={view} busy={busy} onSave={(input) => run(async () => void (await ventureAdmin.save(input)))} />
        <div className="mt-4 flex flex-wrap gap-2">
          {(project.status === "draft" || project.status === "open") && (
            <Button tone="quiet" className="h-10 px-4 text-[14px]" disabled={busy || !project.title} onClick={() => run(async () => void (await ventureAdmin.open(project.status !== "open")))}>
              {project.status === "open" ? "모집 멈추기" : "모집 열기"}
            </Button>
          )}
          {project.status === "open" && (
            <>
              <Button className="h-10 px-4 text-[14px]" disabled={busy} onClick={() => run(async () => {
                  await ventureAdmin.close("launch");
                  return "성사로 마감했어요";
                })}>
                성사
              </Button>
              <Button
                tone="danger"
                className="h-10 px-4 text-[14px]"
                disabled={busy}
                onClick={() => {
                  if (!confirmCancel) return setConfirmCancel(true);
                  setConfirmCancel(false);
                  void run(async () => {
                    const r = await ventureAdmin.close("cancel");
                    return `취소했어요 · 환불 ${r.refunded}건${r.failed ? ` · 환불 실패 ${r.failed}건(청구 탭에서 다시)` : ""}`;
                  });
                }}
              >
                {confirmCancel ? `취소하고 ${paidOrders.length}건 환불` : "취소·환불"}
              </Button>
            </>
          )}
        </div>
      </Section>

      <Section title="선구매 상품">
        <ul className="mb-4 divide-y divide-line text-[14px]">
          {project.rewards.map((r) => (
            <RewardRow key={r.id} reward={r} sold={view.orders.filter((o) => o.rewardId === r.id && o.status === "paid").length} busy={busy} onSave={(next) => run(async () => void (await ventureAdmin.saveReward(next)))} onRemove={() => run(async () => void (await ventureAdmin.removeReward(r.id)))} />
          ))}
        </ul>
        <RewardForm busy={busy} onSave={(next) => run(async () => void (await ventureAdmin.saveReward(next)))} />
      </Section>

      <Section title={`주문 ${paidOrders.length}`}>
        {view.orders.length === 0 ? (
          <p className="text-[14px] text-muted">없음</p>
        ) : (
          <ul className="divide-y divide-line text-[14px]">
            {view.orders.map((o) => (
              <li key={o.id} className="flex justify-between gap-3 py-2">
                <span className="min-w-0 truncate">
                  {o.name} · {o.rewardName}
                </span>
                <span className={`shrink-0 ${o.status === "paid" ? "" : "text-muted"}`}>
                  {won(o.amount)} · {ORDER_LABELS[o.status]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="실적">
        {view.perf.length > 0 && (
          <div className="mb-3 max-w-md">
            <VentureChart labels={view.perf.map((p) => monthLabel(p.month))} main={view.perf.map((p) => p.revenue - p.cost)} />
            <p className="text-right text-[12px] text-muted">순이익 · 만 원</p>
          </div>
        )}
        <ul className="mb-4 divide-y divide-line text-[14px]">
          {[...view.perf].reverse().map((p) => (
            <li key={p.month} className="flex items-center justify-between gap-3 py-2">
              <span>
                {p.month.slice(0, 4)}.{p.month.slice(4)}
                {p.note && <span className="ml-2 text-[13px] text-muted">{p.note}</span>}
              </span>
              <span className="flex items-center gap-3">
                <span className="text-muted">
                  {won(p.revenue)} − {won(p.cost)} =
                </span>
                <span className={p.revenue - p.cost < 0 ? "text-rose" : ""}>{won(p.revenue - p.cost)}</span>
                <button className="text-[13px] text-muted hover:text-rose" disabled={busy} onClick={() => run(async () => void (await ventureAdmin.removePerf(p.month)))}>
                  지우기
                </button>
              </span>
            </li>
          ))}
        </ul>
        <PerfForm busy={busy} onSave={(input) => run(async () => void (await ventureAdmin.savePerf(input)))} />
      </Section>

      <Section title="출자·지분">
        <p className="mb-3 text-[14px] text-muted">
          출자 총액 {won(view.capital)} · 순자산 {won(view.nav)}
        </p>
        <ul className="mb-4 divide-y divide-line text-[14px]">
          {view.holdings.map((h) => (
            <li key={h.account} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 truncate">
                {h.name} · {pctLabel(h.share)}
                {h.note && <span className="ml-2 text-[13px] text-muted">{h.note}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="text-muted">
                  {won(h.paid)} → {won(h.view.value)}
                  {h.view.returnPct !== null ? ` (${h.view.returnPct >= 0 ? "+" : ""}${h.view.returnPct}%)` : ""}
                </span>
                <button className="text-[13px] text-muted hover:text-rose" disabled={busy} onClick={() => run(async () => void (await ventureAdmin.removeHolding(h.account)))}>
                  지우기
                </button>
              </span>
            </li>
          ))}
        </ul>
        <HoldingForm busy={busy} onSave={(input) => run(async () => void (await ventureAdmin.saveHolding(input)))} />
      </Section>

      <Section title="배당 기록">
        <DividendForm busy={busy} disabled={view.holdings.length === 0} onSave={(total) => run(async () => {
              await ventureAdmin.dividend(total);
              return "배당을 기록했어요";
            })} />
        {view.dividends.length > 0 && (
          <ul className="mt-4 divide-y divide-line text-[14px]">
            {[...view.dividends].reverse().map((d) => (
              <li key={d.id} className="flex justify-between gap-3 py-2">
                <span>
                  {new Date(d.at).toLocaleDateString("ko-KR")} · {d.name}
                </span>
                <span className="text-muted">
                  세전 {won(d.gross)} · 세금 {won(d.tax)} · <span className="text-ink">{won(d.net)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function ProjectForm({ view, busy, onSave }: { view: VentureAdminView; busy: boolean; onSave: (input: { title: string; summary: string; goal: number; minPeople: number; deadline: string | null; capital: number | null }) => void }) {
  const p = view.project;
  const [title, setTitle] = useState(p.title);
  const [summary, setSummary] = useState(p.summary);
  const [goal, setGoal] = useState(p.goal ? String(p.goal) : "");
  const [minPeople, setMinPeople] = useState(p.minPeople ? String(p.minPeople) : "");
  const [deadline, setDeadline] = useState(ymdToInput(p.deadline));
  const [capital, setCapital] = useState(p.capital === null ? "" : String(p.capital));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ title, summary, goal: num(goal), minPeople: num(minPeople), deadline: inputToYmd(deadline), capital: capital.trim() === "" ? null : num(capital) });
      }}
    >
      <Field label="이름">
        <input id="venture-title" className={inputClass} value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="소개">
        <textarea id="venture-summary" className={`${inputClass} min-h-24`} value={summary} maxLength={500} onChange={(e) => setSummary(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="목표 금액(원)">
          <input id="venture-goal" className={inputClass} inputMode="numeric" value={goal} onChange={(e) => setGoal(e.target.value)} />
        </Field>
        <Field label="최소 인원">
          <input id="venture-people" className={inputClass} inputMode="numeric" value={minPeople} onChange={(e) => setMinPeople(e.target.value)} />
        </Field>
        <Field label="마감">
          <input id="venture-deadline" type="date" className={inputClass} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        <Field label="출자 총액(원, 비우면 출자 기록 합)">
          <input id="venture-capital" className={inputClass} inputMode="numeric" value={capital} onChange={(e) => setCapital(e.target.value)} />
        </Field>
      </div>
      <Button type="submit" className="h-10 px-5 text-[14px]" disabled={busy || !title.trim()}>
        저장
      </Button>
    </form>
  );
}

function RewardRow({ reward, sold, busy, onSave, onRemove }: { reward: Reward; sold: number; busy: boolean; onSave: (next: Partial<Reward>) => void; onRemove: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2">
      <span className={`min-w-0 truncate ${reward.active ? "" : "text-muted line-through"}`}>
        {reward.name}
        <span className="ml-2 text-[13px] text-muted">
          {won(reward.price)} · {sold}
          {reward.limit ? ` / ${reward.limit}` : ""}개
        </span>
      </span>
      <span className="flex shrink-0 gap-3 text-[13px]">
        <button className="text-muted hover:text-ink" disabled={busy} onClick={() => onSave({ ...reward, active: !reward.active })}>
          {reward.active ? "판매 멈춤" : "다시 판매"}
        </button>
        <button className="text-muted hover:text-rose" disabled={busy} onClick={onRemove}>
          지우기
        </button>
      </span>
    </li>
  );
}

function RewardForm({ busy, onSave }: { busy: boolean; onSave: (next: Partial<Reward>) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [limit, setLimit] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      className="grid grid-cols-2 gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name, price: num(price), limit: num(limit), note, active: true });
        setName("");
        setPrice("");
        setLimit("");
        setNote("");
      }}
    >
      <Field label="상품 이름">
        <input id="reward-name" className={inputClass} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="가격(원)">
        <input id="reward-price" className={inputClass} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
      </Field>
      <Field label="개수(비우면 제한 없음)">
        <input id="reward-limit" className={inputClass} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} />
      </Field>
      <Field label="받는 것·시기">
        <input id="reward-note" className={inputClass} value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Button type="submit" className="col-span-2 h-10 text-[14px]" tone="quiet" disabled={busy || !name.trim() || !price}>
        상품 더하기
      </Button>
    </form>
  );
}

function PerfForm({ busy, onSave }: { busy: boolean; onSave: (input: { month: string; revenue: number; cost: number; note: string }) => void }) {
  const [month, setMonth] = useState("");
  const [revenue, setRevenue] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      className="grid grid-cols-2 gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ month: month.replace("-", ""), revenue: num(revenue), cost: num(cost), note });
      }}
    >
      <Field label="달">
        <input id="perf-month" type="month" className={inputClass} value={month} onChange={(e) => setMonth(e.target.value)} />
      </Field>
      <Field label="메모">
        <input id="perf-note" className={inputClass} value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="매출(원)">
        <input id="perf-revenue" className={inputClass} inputMode="numeric" value={revenue} onChange={(e) => setRevenue(e.target.value)} />
      </Field>
      <Field label="비용(원)">
        <input id="perf-cost" className={inputClass} inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value)} />
      </Field>
      <Button type="submit" className="col-span-2 h-10 text-[14px]" tone="quiet" disabled={busy || !month}>
        실적 저장
      </Button>
    </form>
  );
}

function HoldingForm({ busy, onSave }: { busy: boolean; onSave: (input: { target: string; paid: number; sharePct: number; note: string }) => void }) {
  const [target, setTarget] = useState("");
  const [paid, setPaid] = useState("");
  const [share, setShare] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      className="grid grid-cols-2 gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ target: target.trim(), paid: num(paid), sharePct: Number(share), note });
      }}
    >
      <Field label="아이디·이메일">
        <input id="hold-target" className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      <Field label="메모">
        <input id="hold-note" className={inputClass} value={note} maxLength={60} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="넣은 돈(원)">
        <input id="hold-paid" className={inputClass} inputMode="numeric" value={paid} onChange={(e) => setPaid(e.target.value)} />
      </Field>
      <Field label="지분(%)">
        <input id="hold-share" className={inputClass} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />
      </Field>
      <Button type="submit" className="col-span-2 h-10 text-[14px]" tone="quiet" disabled={busy || !target.trim() || !share}>
        출자 기록
      </Button>
    </form>
  );
}

function DividendForm({ busy, disabled, onSave }: { busy: boolean; disabled: boolean; onSave: (total: number) => void }) {
  const [total, setTotal] = useState("");
  return (
    <form
      className="flex items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(num(total));
        setTotal("");
      }}
    >
      <Field label="배당 총액(세전, 원)">
        <input id="dividend-total" className={inputClass} inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} />
      </Field>
      <Button type="submit" className="h-[50px] shrink-0 px-5 text-[14px]" disabled={busy || disabled || !total}>
        기록
      </Button>
    </form>
  );
}
