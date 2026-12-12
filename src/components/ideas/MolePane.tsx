"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { MOLE_KINDS, MOLE_KIND_NAMES, MOLE_LIMITS, perUnitCredits, wonLabel, type MoleRates, type Settlement } from "@/lib/ideas/mole";
import { moleApi, type ClaimView, type MoleCardView, type MoleHistory, type RevenueView } from "@/lib/ideas/moleClient";
import { JobsPane } from "./JobsPane";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../ui";

/**
 * mole(기여 지분) 칸 — 프로젝트 방 "기록"에. 규칙 lib/ideas/mole.ts, API app/api/ideas/mole.
 *   멤버: 사람마다 가진 mole(누르면 받은 기록) · 정산 기록(금액은 내 줄만).
 *   기여 조건: 기여자는 받은 기록(사람 줄 → 시트)에서 자동 기여마다 "n mole 요청 / 무상", 만든 사람은 기다리는 요청에 수락·거절·역제안.
 *   모집(JobsPane): 업무 입찰.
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

const CLAIM_LABEL = (c: { ask: number; status: string; counter?: number }) =>
  c.ask === 0 ? "무상" : c.status === "pending" ? `${c.ask} mole 요청 중` : c.status === "countered" ? `${c.counter} mole 역제안` : c.status === "rejected" ? "요청 거절됨" : `${c.ask} mole 요청`;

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

      {policy.on && view.claims.length > 0 && <Claims cardId={cardId} claims={view.claims} owner={owner} busy={busy} run={run} />}

      {policy.on && <JobsPane cardId={cardId} me={me} />}

      {owner && policy.on && <OwnerTools cardId={cardId} members={members} share={policy.share} total={total} busy={busy} run={run} />}

      {view.settlements.length > 0 && <Settlements rows={view.settlements} people={new Map(view.people.map((p) => [p.id, p.name]))} me={me} owner={owner} />}

      <ErrorLine error={error} />

      {who && <MoleHistorySheet cardId={cardId} account={who} mine={who === me} onClose={() => setWho(null)} />}
      {rules && <RulesSheet view={view} busy={busy} run={run} onClose={() => setRules(false)} cardId={cardId} />}
    </section>
  );
}

/** 기여 조건: 만든 사람은 기다리는 요청에 수락·거절·역제안, 기여자는 받은 역제안(받기는 기록 시트에서). */
function Claims({ cardId, claims, owner, busy, run }: { cardId: string; claims: ClaimView[]; owner: boolean; busy: boolean; run: (w: () => Promise<unknown>) => void }) {
  const [counter, setCounter] = useState<Record<string, string>>({});
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line" aria-label="mole 요청">
      {claims.map((c) => {
        const key = `${c.ref}|${c.account}`;
        return (
          <li key={key} className="space-y-2 px-4 py-3 text-[14px]">
            <p className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {owner && <b className="font-semibold">{c.name} · </b>}
                {c.text}
              </span>
              <span className="shrink-0 font-semibold">{c.status === "countered" ? <MoleAmount n={c.counter ?? 0} /> : <MoleAmount n={c.ask} />}</span>
            </p>
            {owner && c.status === "pending" && (
              <div className="flex gap-2">
                <Button className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAnswer(cardId, c.ref, c.account, "accept"))}>
                  수락
                </Button>
                <Button tone="quiet" className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAnswer(cardId, c.ref, c.account, "reject"))}>
                  거절
                </Button>
                <input
                  className={`${inputClass} h-9 min-w-0 flex-1 py-0`}
                  inputMode="numeric"
                  value={counter[key] ?? ""}
                  onChange={(e) => setCounter({ ...counter, [key]: e.target.value })}
                  placeholder="mole"
                  aria-label="역제안 mole"
                />
                <Button tone="quiet" className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy || !Number(counter[key])} onClick={() => run(() => moleApi.claimAnswer(cardId, c.ref, c.account, "counter", Number(counter[key])))}>
                  역제안
                </Button>
              </div>
            )}
            {!owner && c.status === "countered" && (
              <div className="flex gap-2">
                <Button className="h-9 flex-1 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAgree(cardId, c.ref, true))}>
                  받기
                </Button>
                <Button tone="quiet" className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAgree(cardId, c.ref, false))}>
                  거절
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function OwnerTools({ cardId, members, share, total, busy, run }: { cardId: string; members: { id: string; name: string }[]; share: number; total: number; busy: boolean; run: (w: () => Promise<unknown>) => void }) {
  const [to, setTo] = useState(members[0]?.id ?? "");
  const [units, setUnits] = useState("1");
  const [reason, setReason] = useState("");
  const [month, setMonth] = useState(lastMonth());
  const [revenue, setRevenue] = useState("");
  const [auto, setAuto] = useState<RevenueView | null>(null);
  useEffect(() => {
    moleApi.revenue(cardId).then(setAuto, () => setAuto(null));
  }, [cardId]);
  const autoMonth = auto?.source ? auto.months.find((m) => m.month === month) ?? null : null;
  const typed = revenue.replace(/[,\s원]/g, "");
  const money = typed === "" ? autoMonth?.won ?? NaN : Number(typed);
  const pool = Number.isFinite(money) ? Math.floor((money * share) / 100) : 0;
  const link = (tenant: string | null) =>
    run(async () => {
      if (tenant) await moleApi.revenueLink(cardId, tenant);
      else await moleApi.revenueUnlink(cardId);
      setAuto(await moleApi.revenue(cardId));
    });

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
        {auto && (auto.source || auto.tenants.length > 0) && (
          <div className="flex flex-wrap items-center gap-2" aria-label="매출 가게">
            {[...new Set([...(auto.source ? [auto.source.tenant] : []), ...auto.tenants.map((t) => t.id)])].map((id) => {
              const on = auto.source?.tenant === id;
              return (
                <Chip key={id} on={on} onClick={() => !busy && link(on ? null : id)}>
                  {auto.tenants.find((t) => t.id === id)?.name ?? id}
                </Chip>
              );
            })}
          </div>
        )}
        <div className="flex gap-2">
          <input className={`${inputClass} w-40`} type="month" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="달" />
          <input
            className={inputClass}
            inputMode="numeric"
            value={revenue}
            onChange={(e) => setRevenue(e.target.value)}
            placeholder={autoMonth ? `자동 ${autoMonth.won.toLocaleString("ko-KR")}원` : "매출(원)"}
            aria-label="매출"
          />
        </div>
        {autoMonth && (
          <p className="text-[13px] text-muted">
            자동 매출 {wonLabel(autoMonth.won)} · 결제 {autoMonth.count}건{autoMonth.refunds > 0 ? ` · 환불 ${autoMonth.refunds}건` : ""}
          </p>
        )}
        {Number.isFinite(money) && (
          <p className="text-[13px] text-muted">
            나눌 돈 {wonLabel(pool)} · 1 mole {total > 0 ? wonLabel(pool / total) : "—"}
          </p>
        )}
        <Button className="h-10 w-full" disabled={busy || !month || !Number.isFinite(money)} onClick={() => run(() => moleApi.settle(cardId, month, typed === "" ? null : money))}>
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
export function MoleHistorySheet({ cardId, account, title, mine = false, onClose }: { cardId: string; account: string; title?: string; mine?: boolean; onClose: () => void }) {
  const [data, setData] = useState<MoleHistory | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const load = useCallback(() => moleApi.history(cardId, account).then(setData, setError), [cardId, account]);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setEditing(null);
      await load();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };
  // 기여자가 조건을 걸 수 있는 줄: 내 자동 기여, 아직 정산으로 닫히지 않음, 확정된 조건 없음.
  const canClaim = (e: MoleHistory["events"][number]) => mine && data && e.kind !== "grant" && e.kind !== "job" && e.at > data.closed && e.claim?.status !== "accepted";
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-3">
        <h2 className="text-[17px] font-semibold">{title ?? data?.name ?? ""}</h2>
        {data && <p className="text-[15px] font-semibold"><MoleAmount n={data.units} /></p>}
        <ErrorLine error={error} />
        {data && (
          <ul className="max-h-[60dvh] divide-y divide-line overflow-y-auto rounded-2xl border border-line">
            {data.events.map((e) => (
              <li key={e.ref} className="space-y-2 px-4 py-2.5 text-[14px]">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{e.text}</span>
                    <span className="block text-[12px] text-muted">
                      {[day(e.at), MOLE_KIND_NAMES[e.kind], e.claim && CLAIM_LABEL(e.claim)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold">+{e.units}</span>
                  {canClaim(e) && e.claim?.status !== "countered" && (
                    <button className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]" onClick={() => setEditing(editing === e.ref ? null : e.ref)}>
                      조건
                    </button>
                  )}
                </div>
                {mine && e.claim?.status === "countered" && (
                  <div className="flex gap-2">
                    <Button className="h-9 flex-1 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAgree(cardId, e.ref, true))}>
                      <MoleAmount n={e.claim.counter ?? 0} /> 받기
                    </Button>
                    <Button tone="quiet" className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claimAgree(cardId, e.ref, false))}>
                      거절
                    </Button>
                  </div>
                )}
                {editing === e.ref && (
                  <div className="flex gap-2">
                    <Button tone="quiet" className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy} onClick={() => run(() => moleApi.claim(cardId, e.ref, 0))}>
                      무상
                    </Button>
                    <input className={`${inputClass} h-9 flex-1 py-0`} inputMode="numeric" value={ask} onChange={(ev) => setAsk(ev.target.value)} placeholder="요청 mole" aria-label="요청 mole" />
                    <Button className="h-9 shrink-0 whitespace-nowrap px-3 text-[13px]" disabled={busy || !Number(ask)} onClick={() => run(() => moleApi.claim(cardId, e.ref, Number(ask)))}>
                      요청
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
