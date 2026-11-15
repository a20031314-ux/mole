"use client";

import { useCallback, useEffect, useState } from "react";
import { learnApi, type AskBoard } from "@/lib/learn/client";
import type { AskStatus } from "@/lib/learn/ask";
import type { ConceptRef } from "@/lib/learn/diagnose";
import { Button, Chip, inputClass } from "../ui";

/**
 * 반 화면 "질문": 학생 질문을 문제별로 모아 보고, 묶음째 "수업에서 다룸"(수업 메모) 또는 "답장".
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;
const STATUS: Record<AskStatus, string> = { open: "처리 전", class: "수업에서 다룸", answered: "답장함" };

export function AskPanel({ classId, concepts, busy, run }: { classId: string; concepts: ConceptRef[]; busy: boolean; run: Run }) {
  const [board, setBoard] = useState<AskBoard | null>(null);
  const [all, setAll] = useState(false);
  const load = useCallback(async () => setBoard(await learnApi.asks(classId)), [classId]);
  useEffect(() => {
    let alive = true;
    learnApi.asks(classId).then(
      (next) => alive && setBoard(next),
      () => alive && setBoard(null),
    );
    return () => {
      alive = false;
    };
  }, [classId]);

  if (!board) return <p className="text-muted">…</p>;
  const groups = all ? board.groups : board.groups.filter((g) => g.open > 0);
  const name = (id: string) => concepts.find((c) => c.id === id)?.name ?? "";

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Chip on={!all} onClick={() => setAll(false)}>
          처리 전 {board.open}
        </Chip>
        <Chip on={all} onClick={() => setAll(true)}>
          전체
        </Chip>
      </div>
      {groups.length === 0 ? (
        <p className="text-muted">질문 없음</p>
      ) : (
        <ul className="space-y-3">
          {groups.map((g) => (
            <AskGroupCard key={g.problem} group={g} concept={name(g.concept)} busy={busy} run={run} reload={load} />
          ))}
        </ul>
      )}
    </div>
  );
}

function AskGroupCard({
  group,
  concept,
  busy,
  run,
  reload,
}: {
  group: AskBoard["groups"][number];
  concept: string;
  busy: boolean;
  run: Run;
  reload: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const open = group.asks.filter((a) => a.status === "open");
  const target = (open.length ? open : group.asks).map((a) => a.id);
  const settle = (status: AskStatus, reply: string) => run(() => learnApi.settleAsks(target, status, reply), reload);

  return (
    <li className="space-y-3 rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <b className="text-[16px]">
          {concept} {group.number}번
        </b>
        <span className="min-w-0 flex-1 truncate text-[14px] text-muted">{group.text}</span>
        <span className={`text-[14px] font-semibold ${group.open ? "text-marigold" : "text-muted"}`}>{group.open ? `${group.open}명 질문` : "처리함"}</span>
      </div>
      <ul className="space-y-1.5">
        {group.asks.map((a) => (
          <li key={a.id} className="rounded-xl bg-surface px-3 py-2 text-[14px]">
            <div className="flex justify-between gap-2 text-[12px] text-muted">
              <span>
                {group.names[a.student] ?? ""}
                {a.step !== null && ` · 해설 ${a.step + 1}단계${group.steps[a.step] ? ` "${group.steps[a.step]}"` : ""}`}
              </span>
              <span>{STATUS[a.status]}</span>
            </div>
            <p className="whitespace-pre-wrap">{a.text}</p>
            {a.reply && <p className="mt-1 text-[13px] text-marigold">↳ {a.reply}</p>}
          </li>
        ))}
      </ul>
      {open.length > 0 ? (
        <div className="space-y-2">
          <textarea className={`${inputClass} min-h-16 py-2 text-[14px]`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="수업 메모 또는 답" aria-label="수업 메모 또는 답" />
          <div className="flex flex-wrap gap-2">
            <Button className="h-10" disabled={busy} onClick={() => settle("class", note.trim() || "수업에서 설명했어요")}>
              수업에서 다룸
            </Button>
            <Button tone="quiet" className="h-10" disabled={busy || !note.trim()} onClick={() => settle("answered", note.trim())}>
              답장
            </Button>
          </div>
        </div>
      ) : (
        <button className="text-[13px] text-muted" disabled={busy} onClick={() => settle("open", "")}>
          되돌리기
        </button>
      )}
    </li>
  );
}
