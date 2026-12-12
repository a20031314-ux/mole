"use client";

import { useCallback, useEffect, useState } from "react";
import { moleApi, type JobView } from "@/lib/ideas/moleClient";
import { Button, Chip, ErrorLine, inputClass } from "../ui";
import { MoleAmount } from "./MolePane";

/**
 * 업무 입찰 — 만든 사람이 할 일을 올리면 누구나 "n mole" 또는 "무상"으로 지원, 만든 사람이 골라 맡기고 끝나면 평가.
 * 프로젝트 방 mole 칸(멤버)과 사용자 화면 "모집" 칸(멤버가 아닌 사람)이 같이 쓴다. 규칙 lib/ideas/mole.ts, API app/api/ideas/mole.
 * 지원자 목록은 만든 사람에게만, 기본 순서는 값 대비 평판(가장 싼 순이 아님).
 */

const STATUS: Record<JobView["status"], string> = { open: "모집 중", offered: "역제안", assigned: "진행 중", done: "끝남", closed: "닫힘" };
const askText = (n: number) => (n === 0 ? "무상" : <MoleAmount n={n} />);

export function JobsPane({ cardId, me, empty = null }: { cardId: string; me: string; empty?: React.ReactNode }) {
  const [data, setData] = useState<{ owner: boolean; jobs: JobView[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");

  const load = useCallback(() => moleApi.jobs(cardId).then(setData, setError), [cardId]);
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

  if (!data) return <ErrorLine error={error} />;
  if (!data.owner && data.jobs.length === 0) return <>{empty}</>;

  return (
    <section className="space-y-3" aria-label="모집">
      <h3 className="text-[13px] text-muted">모집</h3>
      {data.owner && (
        <div className="space-y-2">
          <input className={inputClass} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="로그인 화면 디자인" aria-label="할 일" />
          <div className="flex gap-2">
            <input className={`${inputClass} min-w-0 flex-1`} type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="마감" />
            <Button
              className="h-12 shrink-0 whitespace-nowrap"
              disabled={busy || !title.trim()}
              onClick={() =>
                run(async () => {
                  await moleApi.jobAdd(cardId, title, due);
                  setTitle("");
                  setDue("");
                })
              }
            >
              올리기
            </Button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-line rounded-2xl border border-line">
        {data.jobs.map((j) => (
          <li key={j.id} className="px-4 py-3 text-[14px]">
            <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(open === j.id ? null : j.id)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{j.title}</span>
                <span className="block truncate text-[12px] text-muted">
                  {[STATUS[j.status], j.due && `~${j.due.slice(5).replace("-", ".")}`, j.status === "open" && `지원 ${j.bids}`, j.pick?.name].filter(Boolean).join(" · ")}
                </span>
              </span>
              {j.pick && <span className="shrink-0 font-semibold">{askText(j.pick.units)}</span>}
            </button>
            {open === j.id && <JobDetail job={j} owner={data.owner} me={me} cardId={cardId} busy={busy} run={run} />}
          </li>
        ))}
      </ul>
      <ErrorLine error={error} />
    </section>
  );
}

function JobDetail({ job, owner, me, cardId, busy, run }: { job: JobView; owner: boolean; me: string; cardId: string; busy: boolean; run: (w: () => Promise<unknown>) => void }) {
  const [ask, setAsk] = useState(String(job.mine?.ask ?? ""));
  const [note, setNote] = useState(job.mine?.note ?? "");
  const [counter, setCounter] = useState<Record<string, string>>({});
  const [rating, setRating] = useState(0);

  if (owner) {
    return (
      <div className="mt-3 space-y-3">
        {(job.status === "open" || job.status === "offered") &&
          (job.list ?? []).map((b) => (
            <div key={b.id} className="space-y-2 rounded-xl border border-line p-3">
              <p className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-semibold">{b.name}</span>
                <span className="font-semibold">{askText(b.ask)}</span>
              </p>
              <p className="text-[12px] text-muted">
                {[`기여 점수 ${b.score}`, b.picked > 0 && `끝냄 ${b.done}/${b.picked}`, b.rating !== null && `★ ${b.rating}`].filter(Boolean).join(" · ")}
              </p>
              {b.note && <p className="text-[13px]">{b.note}</p>}
              <div className="flex gap-2">
                <Button className="h-10 shrink-0 whitespace-nowrap px-4" disabled={busy} onClick={() => run(() => moleApi.jobPick(cardId, job.id, b.id))}>
                  고르기
                </Button>
                <input
                  className={`${inputClass} h-10 min-w-0 flex-1 py-0`}
                  inputMode="numeric"
                  value={counter[b.id] ?? ""}
                  onChange={(e) => setCounter({ ...counter, [b.id]: e.target.value })}
                  placeholder="mole"
                  aria-label="역제안 mole"
                />
                <Button tone="quiet" className="h-10 shrink-0 whitespace-nowrap px-4" disabled={busy || !counter[b.id]} onClick={() => run(() => moleApi.jobPick(cardId, job.id, b.id, Number(counter[b.id])))}>
                  역제안
                </Button>
              </div>
            </div>
          ))}
        {job.status === "assigned" && (
          <div className="space-y-2">
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <Chip key={n} on={rating === n} onClick={() => setRating(n)}>
                  ★ {n}
                </Chip>
              ))}
            </div>
            <Button className="h-10 w-full" disabled={busy || !rating} onClick={() => run(() => moleApi.jobDone(cardId, job.id, rating))}>
              끝냄
            </Button>
          </div>
        )}
        {job.status !== "done" && job.status !== "closed" && (
          <Button tone="quiet" className="h-10 w-full" disabled={busy} onClick={() => run(() => moleApi.jobClose(cardId, job.id))}>
            닫기
          </Button>
        )}
      </div>
    );
  }

  if (job.status === "offered" && job.pick?.id === me) {
    return (
      <div className="mt-3 flex gap-2">
        <Button className="h-10 flex-1" disabled={busy} onClick={() => run(() => moleApi.offerAnswer(cardId, job.id, true))}>
          {askText(job.pick.units)} 받기
        </Button>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => moleApi.offerAnswer(cardId, job.id, false))}>
          거절
        </Button>
      </div>
    );
  }

  if (job.status !== "open") return job.rating && job.pick?.id === me ? <p className="mt-2 text-[13px] text-muted">★ {job.rating}</p> : null;

  return (
    <div className="mt-3 space-y-2">
      <div className="flex gap-2">
        <Chip on={ask === "0"} onClick={() => setAsk("0")}>
          무상
        </Chip>
        <input className={`${inputClass} h-10 flex-1 py-0`} inputMode="numeric" value={ask === "0" ? "" : ask} onChange={(e) => setAsk(e.target.value)} placeholder="요청 mole" aria-label="요청 mole" />
      </div>
      <input className={inputClass} value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="Figma 포트폴리오 있어요" aria-label="한 줄" />
      <div className="flex gap-2">
        <Button className="h-10 flex-1" disabled={busy || ask === "" || !Number.isInteger(Number(ask))} onClick={() => run(() => moleApi.bid(cardId, job.id, Number(ask), note))}>
          {job.mine ? "바꾸기" : "지원"}
        </Button>
        {job.mine && (
          <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(() => moleApi.unbid(cardId, job.id))}>
            취소
          </Button>
        )}
      </div>
    </div>
  );
}
