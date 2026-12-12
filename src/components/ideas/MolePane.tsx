"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { MOLE_KINDS, MOLE_KIND_NAMES, MOLE_LIMITS, perUnitCredits, wonLabel, type MoleRates, type Settlement } from "@/lib/ideas/mole";
import { moleApi, type MoleCardView, type MoleHistory } from "@/lib/ideas/moleClient";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../ui";

/**
 * mole(기여 지분) 칸 — 프로젝트 방 "기록"에. 규칙 lib/ideas/mole.ts, API app/api/ideas/mole.
 *   멤버: 사람마다 가진 mole(누르면 받은 기록) · 정산 기록(금액은 내 줄만).
 *   만든 사람: 켜기 · 기여자 몫 % · 기여마다 mole · 지급(크레딧 / 현금 — 서버가 허락할 때만) · 직접 주기 · 달 정산(정산표 전체).
 * 사기·팔기·넘기기 버튼은 없다.
 */

/** mole 발자국 아이콘(글자색) — 이모지는 색 토큰을 따르지 않아 화면에는 이것을 쓴다(알림 글은 🐾). */
export function Paw({ className = "h-[1em] w-[1em]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={`inline-block shrink-0 align-[-0.125em] ${className}`}>
      <ellipse cx="6" cy="10" rx="2.2" ry="2.8" />
      <ellipse cx="10" cy="5.6" rx="2.2" ry="2.8" />
      <ellipse cx="14" cy="5.6" rx="2.2" ry="2.8" />
      <ellipse cx="18" cy="10" rx="2.2" ry="2.8" />
      <path d="M12 11c-3 0-6.5 4.2-6.5 6.6 0 1.9 1.6 2.6 3.2 2.4 1.3-.2 2.2-.8 3.3-.8s2 .6 3.3.8c1.6.2 3.2-.5 3.2-2.4C18.5 15.2 15 11 12 11z" />
    </svg>
  );
}

/** `🐾 37 mole` — 숫자는 늘 단위와 함께. */
export function MoleAmount({ n }: { n: number }) {
  return (
    <span className="whitespace-nowrap">
      <Paw className="mr-1 h-[1em] w-[1em]" />
      {n.toLocaleString("ko-KR")} mole
    </span>
  );
}

const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const lastMonth = () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export function MolePane({ cardId, members, me }: { cardId: string; members: { id: string; name: string }[]; me: string }) {
  const [view, setView] = useState<MoleCardView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<string | null>(null);
  const [rules, setRules] = useState(false);

  const load = useCallback(() => moleApi.card(cardId).then(setView, setError), [cardId]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  if (!view) return <ErrorLine error={error} />;
  const { policy, owner } = view;
  if (!policy.on && view.settlements.length === 0 && !owner) return null;
  const total = view.people.reduce((n, p) => n + p.units, 0);

  return (
    <section className="space-y-3" aria-label="mole">
      <div className="flex items-center gap-2">
        <h3 className="flex-1 text-[13px] text-muted">mole(기여 지분)</h3>
        <a className="text-[12px] text-muted underline" href={withTenantQuery(apiUrl("/terms"))} target="_blank" rel="noopener">
          약관
        </a>
        {owner && policy.on && (
          <button className="text-[12px] text-muted underline" onClick={() => setRules(true)}>
            규칙
          </button>
        )}
      </div>

      {!policy.on && owner && (
        <Button className="h-11 w-full" disabled={busy} onClick={() => run(() => moleApi.policy(cardId, { on: true }))}>
          <Paw /> mole 켜기
        </Button>
      )}

      {(policy.on || view.settlements.length > 0) && (
        <>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
            <span>
              전체 <b className="text-[15px] font-semibold text-ink"><MoleAmount n={total} /></b>
            </span>
            <span>
              기여자 몫 <b className="text-[15px] font-semibold text-ink">{policy.share}%</b>
            </span>
            <span>{MOLE_KINDS.filter((k) => policy.rates[k] > 0).map((k) => `${MOLE_KIND_NAMES[k]} ${policy.rates[k]}`).join(" · ")}</span>
          </p>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {view.people.map((p) => (
              <li key={p.id}>
                <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14px]" onClick={() => setWho(p.id)}>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.pending > 0 && <span className="text-[12px] text-muted">+{p.pending}</span>}
                  <span className="font-semibold"><MoleAmount n={p.units} /></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {owner && policy.on && <OwnerTools cardId={cardId} members={members} share={policy.share} total={total} busy={busy} run={run} />}

      {view.settlements.length > 0 && <Settlements rows={view.settlements} people={new Map(view.people.map((p) => [p.id, p.name]))} me={me} owner={owner} />}

      <ErrorLine error={error} />

      {who && <MoleHistorySheet cardId={cardId} account={who} onClose={() => setWho(null)} />}
      {rules && <RulesSheet view={view} busy={busy} run={run} onClose={() => setRules(false)} cardId={cardId} />}
    </section>
  );
}

function OwnerTools({ cardId, members, share, total, busy, run }: { cardId: string; members: { id: string; name: string }[]; share: number; total: number; busy: boolean; run: (w: () => Promise<unknown>) => void }) {
  const [to, setTo] = useState(members[0]?.id ?? "");
  const [units, setUnits] = useState("1");
  const [reason, setReason] = useState("");
  const [month, setMonth] = useState(lastMonth());
  const [revenue, setRevenue] = useState("");
  const money = Number(revenue.replace(/[,\s원]/g, ""));
  const pool = Number.isFinite(money) ? Math.floor((money * share) / 100) : 0;

  return (
    <div className="space-y-4 rounded-2xl border border-line p-4">
      <div className="space-y-2">
        <p className="text-[13px] text-muted">직접 주기</p>
        <div className="flex flex-wrap gap-2">
          {members.map((m) => (
            <Chip key={m.id} on={to === m.id} onClick={() => setTo(m.id)}>
              {m.name}
            </Chip>
          ))}
        </div>
        <div className="flex gap-2">
          <input className={`${inputClass} w-24`} inputMode="numeric" value={units} onChange={(e) => setUnits(e.target.value)} aria-label="mole" />
          <input className={inputClass} value={reason} maxLength={MOLE_LIMITS.reason} onChange={(e) => setReason(e.target.value)} placeholder="강의 자료 정리" aria-label="이유" />
        </div>
        <Button
          tone="quiet"
          className="h-10 w-full"
          disabled={busy || !to || !reason.trim() || !Number(units)}
          onClick={() =>
            run(async () => {
              await moleApi.grant(cardId, to, Number(units), reason);
              setReason("");
            })
          }
        >
          <MoleAmount n={Number(units) || 0} /> 주기
        </Button>
      </div>

      <div className="space-y-2">
        <p className="text-[13px] text-muted">달 정산</p>
        <div className="flex gap-2">
          <input className={`${inputClass} w-40`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="달" />
          <input className={inputClass} inputMode="numeric" value={revenue} onChange={(e) => setRevenue(e.target.value)} placeholder="매출(원)" aria-label="매출" />
        </div>
        {revenue && Number.isFinite(money) && (
          <p className="text-[13px] text-muted">
            나눌 돈 {wonLabel(pool)} · 1 mole {total > 0 ? wonLabel(pool / total) : "—"}
          </p>
        )}
        <Button className="h-10 w-full" disabled={busy || !month || !revenue || !Number.isFinite(money)} onClick={() => run(() => moleApi.settle(cardId, month, money))}>
          정산
        </Button>
      </div>
    </div>
  );
}

function Settlements({ rows, people, me, owner }: { rows: Settlement[]; people: Map<string, string>; me: string; owner: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line">
      {rows.map((s) => {
        const mine = s.rows.find((r) => r.account === me);
        return (
          <li key={s.month} className="px-4 py-3 text-[14px]">
            <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(open === s.month ? null : s.month)}>
              <span className="flex-1">{s.month}</span>
              <span className="text-[12px] text-muted">1 mole {perUnitCredits(s.perUnit).toLocaleString("ko-KR")} 크레딧</span>
              {mine && <span className="font-semibold">{wonLabel(mine.won)}</span>}
            </button>
            {open === s.month && (
              <div className="mt-2 space-y-1 text-[13px]">
                <p className="text-muted">
                  매출 {wonLabel(s.revenue)} · {s.share}% · 나눌 돈 {wonLabel(s.pool)} · 전체 <MoleAmount n={s.totalUnits} /> · {s.payout === "cash" ? "현금" : "크레딧"}
                </p>
                {s.rows
                  .filter((r) => owner || r.account === me)
                  .map((r) => (
                    <p key={r.account} className="flex gap-2">
                      <span className="min-w-0 flex-1 truncate">{people.get(r.account) ?? "알 수 없음"}</span>
                      <span className="text-muted"><MoleAmount n={r.units} /></span>
                      <span>{wonLabel(r.won)}</span>
                      <span className="text-muted">{s.payout === "cash" ? `세후 ${wonLabel(r.net)}` : `${r.credits.toLocaleString("ko-KR")} 크레딧`}</span>
                    </p>
                  ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function RulesSheet({ view, cardId, busy, run, onClose }: { view: MoleCardView; cardId: string; busy: boolean; run: (w: () => Promise<unknown>) => void; onClose: () => void }) {
  const [share, setShare] = useState(String(view.policy.share));
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(MOLE_KINDS.map((k) => [k, String(view.policy.rates[k])])));
  const [payout, setPayout] = useState(view.policy.payout);
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        <h2 className="text-[17px] font-semibold">mole 규칙</h2>
        <Field label={`기여자 몫(수익의 %, 0~${MOLE_LIMITS.share})`}>
          <input className={inputClass} inputMode="numeric" value={share} onChange={(e) => setShare(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          {MOLE_KINDS.map((k) => (
            <Field key={k} label={MOLE_KIND_NAMES[k]}>
              <input className={inputClass} inputMode="numeric" value={rates[k]} onChange={(e) => setRates({ ...rates, [k]: e.target.value })} />
            </Field>
          ))}
        </div>
        <div className="flex gap-2">
          <Chip on={payout === "credits"} onClick={() => setPayout("credits")}>
            크레딧
          </Chip>
          {view.cashAllowed && (
            <Chip on={payout === "cash"} onClick={() => setPayout("cash")}>
              현금(3.3%)
            </Chip>
          )}
        </div>
        <Button
          className="h-11 w-full"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await moleApi.policy(cardId, { share: Number(share), rates: Object.fromEntries(MOLE_KINDS.map((k) => [k, Number(rates[k])])) as MoleRates, payout });
              onClose();
            })
          }
        >
          저장
        </Button>
        <Button tone="danger" className="h-10 w-full" disabled={busy} onClick={() => run(async () => (await moleApi.policy(cardId, { on: false }), onClose()))}>
          mole 끄기
        </Button>
      </div>
    </Sheet>
  );
}

/** 한 사람이 한 프로젝트에서 받은 mole 기록(프로필에서도 씀). */
export function MoleHistorySheet({ cardId, account, title, onClose }: { cardId: string; account: string; title?: string; onClose: () => void }) {
  const [data, setData] = useState<MoleHistory | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    moleApi.history(cardId, account).then(setData, setError);
  }, [cardId, account]);
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-3">
        <h2 className="text-[17px] font-semibold">{title ?? data?.name ?? ""}</h2>
        {data && <p className="text-[15px] font-semibold"><MoleAmount n={data.units} /></p>}
        <ErrorLine error={error} />
        {data && (
          <ul className="max-h-[60dvh] divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {data.events.map((e) => (
              <li key={e.ref} className="flex items-center gap-3 px-4 py-2.5 text-[14px]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{e.text}</span>
                  <span className="block text-[12px] text-muted">
                    {day(e.at)} · {MOLE_KIND_NAMES[e.kind]}
                  </span>
                </span>
                <span className="shrink-0 font-semibold">+{e.units}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
