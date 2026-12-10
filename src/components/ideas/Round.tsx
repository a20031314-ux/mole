"use client";

import { useEffect, useState } from "react";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { roomApi, roundApi, type RoundCandidateInput, type RoundCandidateView, type RoundState, type RoundView } from "@/lib/ideas/client";
import { Button, Chip, ErrorLine, Field, Sheet, inputClass } from "../ui";

/**
 * 후보: 제안 몇 개를 A·B·C로 띄워 직접 써 보고 고른다(규칙은 lib/ideas/round.ts).
 * 써 보는 동안 10초마다 써 본 시간을 보낸다(화면이 보일 때만). 모든 후보를 1분씩 써 봐야 고를 수 있다.
 * 멤버: 후보 묶기(미리보기 있는 PR · https 주소 · 지금 그대로). 연 사람·카드 만든 사람: 마감·연장. 카드 만든 사람: 표가 모자라거나 같을 때 정하기.
 * 방(써보기 → 후보)과 공개 화면(후보) 둘 다에서 쓴다.
 */

const STEP = 10_000;
const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });

/** "self" · "self?v=a" → 이 서비스 주소(가게 유지). 그 밖은 그대로. */
function srcOf(url: string): string {
  if (!url.startsWith("self")) return url;
  if (typeof window === "undefined") return "";
  const u = new URL(withTenantQuery(`${window.location.origin}/`));
  new URLSearchParams(url.slice(5)).forEach((v, k) => u.searchParams.set(k, v));
  return u.toString();
}

function left(closesAt: number): string {
  const ms = closesAt - Date.now();
  if (ms <= 0) return "마감";
  const days = Math.floor(ms / 86_400_000);
  return days >= 1 ? `D-${days}` : `${Math.max(1, Math.ceil(ms / 3_600_000))}시간 남음`;
}

export function RoundPane({ cardId }: { cardId: string }) {
  const [state, setState] = useState<RoundState | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    let alive = true;
    roundApi.get(cardId).then(
      (next) => alive && setState(next),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [cardId, version]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setError(null);
      setVersion((v) => v + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const round = state?.round ?? null;
  return (
    <div className="space-y-5">
      <ErrorLine error={error} />
      {round && round.status === "open" && <OpenRound cardId={cardId} round={round} state={state!} busy={busy} run={run} />}
      {round && round.status !== "open" && <ClosedRound cardId={cardId} round={round} state={state!} busy={busy} run={run} />}
      {state?.canOpen && (!round || round.status === "done") && (
        <Button className="h-12 w-full" onClick={() => setOpening(true)}>
          후보 묶기
        </Button>
      )}
      {state && state.past.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[13px] text-muted">지난 후보 고르기</h3>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {state.past.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-[14px]">
                <span className="min-w-0 flex-1 truncate">{p.title}</span>
                <span className="shrink-0 text-marigold">{p.winner}</span>
                <span className="shrink-0 text-[12px] text-muted">
                  {day(p.at)} · 표 {p.votes}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {opening && state && (
        <OpenSheet
          state={state}
          busy={busy}
          onClose={() => setOpening(false)}
          onOpen={(input) =>
            run(async () => {
              await roundApi.open(cardId, input);
              setOpening(false);
            })
          }
        />
      )}
    </div>
  );
}

type PaneProps = { cardId: string; round: RoundView; state: RoundState; busy: boolean; run: (work: () => Promise<unknown>) => Promise<void> };

function OpenRound({ cardId, round, state, busy, run }: PaneProps) {
  const [picked, setPicked] = useState(round.untried[0] ?? round.candidates[0]?.id ?? "");
  const [tried, setTried] = useState<Record<string, number>>(() => Object.fromEntries(round.candidates.map((c) => [c.id, c.tried])));
  const [choice, setChoice] = useState(round.myVote?.cand ?? "");
  const [reason, setReason] = useState(round.myVote?.reason ?? "");
  const current = round.candidates.find((c) => c.id === picked) ?? round.candidates[0];
  const done = (c: RoundCandidateView) => (tried[c.id] ?? 0) >= round.tryMs;
  const allTried = round.candidates.every(done);

  // 보고 있는 후보의 써 본 시간: 화면이 보일 때 10초마다.
  useEffect(() => {
    if (!current || (tried[current.id] ?? 0) >= round.tryMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      roundApi.try(cardId, current.id, STEP).then(
        () => setTried((t) => ({ ...t, [current.id]: Math.min(round.tryMs, (t[current.id] ?? 0) + STEP) })),
        () => {},
      );
    }, STEP);
    return () => clearInterval(timer);
  }, [cardId, current, round.tryMs, tried]);

  return (
    <>
      <section className="space-y-1">
        <div className="flex items-baseline gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-semibold">{round.title}</h3>
          <span className="shrink-0 text-[13px] text-marigold">{left(round.closesAt)}</span>
        </div>
        <p className="text-[13px] text-muted">
          표 {round.votes}/{round.quorum}
          {round.extended ? " · 연장됨" : ""}
        </p>
        {round.task && <p className="rounded-xl border border-line px-3 py-2 text-[14px]">과제 · {round.task}</p>}
      </section>

      <div className="flex gap-2">
        {round.candidates.map((c) => (
          <button
            key={c.id}
            aria-pressed={c.id === current?.id}
            className={`flex h-11 flex-1 items-center justify-center gap-1 rounded-xl border text-[16px] font-semibold ${c.id === current?.id ? "border-marigold text-marigold" : "border-line"}`}
            onClick={() => setPicked(c.id)}
          >
            {c.letter}
            {done(c) && <span className="text-[12px] text-marigold">✓</span>}
          </button>
        ))}
      </div>

      {current && (
        <section className="space-y-2">
          <div className="flex items-center gap-2 text-[14px]">
            <span className="min-w-0 flex-1 truncate">{current.label}</span>
            <a className="shrink-0 text-[13px] text-marigold" href={srcOf(current.url)} target="_blank" rel="noreferrer">
              새 창
            </a>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-line">
            <div className="h-full bg-marigold transition-[width]" style={{ width: `${Math.round(((tried[current.id] ?? 0) / round.tryMs) * 100)}%` }} />
          </div>
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-[28px] border-4 border-line bg-night" style={{ aspectRatio: "390 / 780" }}>
            <iframe key={current.id} title={`후보 ${current.letter}`} src={srcOf(current.url)} className="h-full w-full" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" />
          </div>
        </section>
      )}

      <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
        {state.eligible ? (
          <>
            <div className="flex flex-wrap gap-2">
              {round.candidates.map((c) => (
                <Chip key={c.id} on={choice === c.id} onClick={() => !c.mine && setChoice(c.id)}>
                  {c.letter}
                  {c.mine ? " · 내 후보" : ""}
                </Chip>
              ))}
            </div>
            <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="찾기 쉬워서" maxLength={100} />
            <Button className="h-11 w-full" disabled={busy || !allTried || !choice || !reason.trim()} onClick={() => run(() => roundApi.vote(cardId, choice, reason))}>
              {allTried ? (round.myVote ? "다시 고르기" : "고르기") : `${round.candidates.filter((c) => !done(c)).map((c) => c.letter).join("·")} 써 보기 남음`}
            </Button>
          </>
        ) : (
          <Button tone="quiet" className="h-11 w-full" disabled={busy} onClick={() => run(() => roomApi.wait(cardId))}>
            써보고 싶어요
          </Button>
        )}
      </section>

      {state.canManage && (
        <div className="flex gap-2">
          <Button tone="quiet" className="h-10 flex-1 text-[14px]" disabled={busy} onClick={() => run(() => roundApi.close(cardId))}>
            지금 마감
          </Button>
          {!round.extended && (
            <Button tone="quiet" className="h-10 flex-1 text-[14px]" disabled={busy} onClick={() => run(() => roundApi.extend(cardId))}>
              3일 연장
            </Button>
          )}
        </div>
      )}
    </>
  );
}

function ClosedRound({ cardId, round, state, busy, run }: PaneProps) {
  const [cand, setCand] = useState("");
  const [reason, setReason] = useState("");
  const winner = round.result?.winner;
  return (
    <>
      <section className="space-y-1">
        <div className="flex items-baseline gap-2">
          <h3 className="min-w-0 flex-1 truncate text-[18px] font-semibold">{round.title}</h3>
          <span className={`shrink-0 text-[13px] ${round.status === "done" ? "text-marigold" : "text-muted"}`}>
            {round.status === "decide" ? "정할 차례" : round.merged ? "반영됨" : "반영 전"}
          </span>
        </div>
        <p className="text-[13px] text-muted">표 {round.votes}</p>
        {round.result?.by === "owner" && <p className="text-[14px]">정한 이유 · {round.result.reason}</p>}
      </section>
      <ul className="space-y-2">
        {round.candidates.map((c) => (
          <li key={c.id} className={`space-y-1.5 rounded-2xl border p-4 ${c.id === winner ? "border-marigold" : "border-line"}`}>
            <p className="flex items-baseline gap-2">
              <span className="font-semibold text-marigold">{c.letter}</span>
              <span className="min-w-0 flex-1 text-[15px]">{c.label}</span>
              <span className="shrink-0 text-[13px] text-muted">{c.count ?? 0}표</span>
            </p>
            {c.makers && c.makers.length > 0 && <p className="text-[13px] text-muted">{c.makers.join(", ")}</p>}
            {c.requests && c.requests.length > 0 && (
              <ul className="space-y-0.5 text-[13px] text-muted">
                {c.requests.map((r) => (
                  <li key={r}>요청 · {r}</li>
                ))}
              </ul>
            )}
            {c.prs && c.prs.length > 0 && (
              <p className="flex flex-wrap gap-3 text-[13px]">
                {c.prs.map((p) => (
                  <a key={p.number} className="text-marigold" href={p.url} target="_blank" rel="noreferrer">
                    PR #{p.number} · {p.state === "merged" ? "반영됨" : p.state === "open" ? "열림" : "닫힘"}
                  </a>
                ))}
              </p>
            )}
            {c.reasons && c.reasons.length > 0 && (
              <ul className="space-y-0.5 border-l border-line pl-3 text-[14px]">
                {c.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {round.status === "decide" && state.canManage && (
        <section className="space-y-2 rounded-2xl border border-line bg-surface p-4">
          <div className="flex flex-wrap gap-2">
            {round.candidates.map((c) => (
              <Chip key={c.id} on={cand === c.id} onClick={() => setCand(c.id)}>
                {c.letter}
              </Chip>
            ))}
          </div>
          <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="정한 이유" maxLength={100} />
          <Button className="h-11 w-full" disabled={busy || !cand || !reason.trim()} onClick={() => run(() => roundApi.decide(cardId, cand, reason))}>
            정하기
          </Button>
        </section>
      )}
    </>
  );
}

function OpenSheet({ state, busy, onClose, onOpen }: { state: RoundState; busy: boolean; onClose: () => void; onOpen: (input: { title: string; task: string; days: number; candidates: RoundCandidateInput[]; keep: boolean }) => void }) {
  const [title, setTitle] = useState("");
  const [task, setTask] = useState("");
  const [days, setDays] = useState(7);
  const [prs, setPrs] = useState<number[]>([]);
  const [manual, setManual] = useState<{ label: string; url: string; mine: boolean }[]>([]);
  const [keep, setKeep] = useState(true);
  const candidates: RoundCandidateInput[] = [
    ...state.prs.filter((p) => prs.includes(p.number)).map((p) => ({ label: p.title.slice(0, 40), url: p.url, prs: [p.number] })),
    ...manual.filter((m) => m.label.trim() && m.url.trim()).map((m) => ({ label: m.label, url: m.url, mine: m.mine })),
  ];
  const count = candidates.length + (keep ? 1 : 0);
  return (
    <Sheet open onClose={onClose}>
      <div className="max-h-[80dvh] space-y-4 overflow-y-auto">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="데모 버튼 자리" />
        <Field label="과제">
          <input className={inputClass} value={task} onChange={(e) => setTask(e.target.value)} placeholder="카드에서 데모 열어 보기" />
        </Field>
        <div className="flex gap-2">
          {[3, 7, 14].map((d) => (
            <Chip key={d} on={days === d} onClick={() => setDays(d)}>
              {d}일
            </Chip>
          ))}
        </div>
        {state.prs.length > 0 && (
          <Field label="PR 미리보기">
            <ul className="space-y-2">
              {state.prs.map((p) => {
                const on = prs.includes(p.number);
                return (
                  <li key={p.number}>
                    <button
                      className={`w-full rounded-2xl border px-4 py-3 text-left text-[14px] ${on ? "border-marigold" : "border-line"}`}
                      onClick={() => setPrs((x) => (on ? x.filter((n) => n !== p.number) : [...x, p.number]))}
                    >
                      <span className="line-clamp-1">
                        #{p.number} {p.title}
                      </span>
                      {p.requests.length > 0 && <span className="line-clamp-1 text-[12px] text-muted">요청 · {p.requests.join(" · ")}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Field>
        )}
        <Field label="주소로 넣기">
          <div className="space-y-2">
            {manual.map((m, i) => (
              <div key={i} className="flex gap-2">
                <input className={`${inputClass} w-28`} value={m.label} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} placeholder="버튼 크게" />
                <input className={`${inputClass} min-w-0 flex-1`} value={m.url} onChange={(e) => setManual((x) => x.map((y, j) => (j === i ? { ...y, url: e.target.value } : y)))} placeholder="https:// · self?v=a" inputMode="url" />
                <Chip on={m.mine} onClick={() => setManual((x) => x.map((y, j) => (j === i ? { ...y, mine: !y.mine } : y)))}>
                  내 것
                </Chip>
              </div>
            ))}
            {count < 4 && (
              <button className="text-[13px] text-marigold" onClick={() => setManual((x) => [...x, { label: "", url: "", mine: false }])}>
                주소 더하기
              </button>
            )}
          </div>
        </Field>
        <button
          role="switch"
          aria-checked={keep}
          className={`flex h-11 w-full items-center justify-between rounded-xl border px-4 text-[15px] ${keep ? "border-marigold" : "border-line"}`}
          onClick={() => setKeep((k) => !k)}
        >
          <span>지금 그대로도 후보로</span>
          <span className={`h-6 w-10 rounded-full p-0.5 transition-colors ${keep ? "bg-marigold" : "bg-line"}`}>
            <span className={`block h-5 w-5 rounded-full bg-ink transition-transform ${keep ? "translate-x-4" : ""}`} />
          </span>
        </button>
        <Button className="h-12 w-full" disabled={busy || !title.trim() || count < 2 || count > 4} onClick={() => onOpen({ title, task, days, candidates, keep })}>
          후보 {count}개로 열기
        </Button>
      </div>
    </Sheet>
  );
}
