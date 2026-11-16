"use client";

import { useCallback, useEffect, useState } from "react";
import { learnApi, type SnapBoard, type SnapBoardItem } from "@/lib/learn/client";
import type { LearnOutline, Problem } from "@/lib/learn/rules";
import type { SnapRead } from "@/lib/learn/snap";
import { Button, Chip, inputClass } from "../ui";
import { GraphView } from "../learn/GraphView";
import { InkPad } from "../learn/InkPad";
import { ProblemForm } from "./LearnAdmin";

/**
 * 관리자 '학습 → 📷 질문': 학생이 찍어 올린 문제(사진·AI가 읽은 글·힌트·풀이·정답)와 질문.
 * 개념별 수 · 답장 · 수업에서 다룸 · 문제은행에 넣기(읽은 글로 문제 초안 → 고쳐서 저장).
 */
type Run = (work: () => Promise<unknown>, after?: () => Promise<void>) => Promise<void>;
const STATUS: Record<SnapBoardItem["status"], string> = { new: "찍기만", asked: "질문", class: "수업에서 다룸", answered: "답장함" };

/** 읽은 문제 → 문제은행 초안(아이디 없음 = 새 문제). */
export function draftOf(read: SnapRead, unit: string, concept: string): Problem {
  return { id: "", unit, concept, level: read.level, text: read.text, answer: read.answer, choices: [], hints: read.hints, steps: read.steps, source: "", graph: read.graph, ref: "", at: 0 };
}

export function SnapBoardView({ outline, busy, run }: { outline: LearnOutline; busy: boolean; run: Run }) {
  const [classId, setClassId] = useState("all");
  const [board, setBoard] = useState<SnapBoard | null>(null);
  const load = useCallback(async () => setBoard(await learnApi.snaps(classId)), [classId]);
  useEffect(() => {
    let alive = true;
    learnApi.snaps(classId).then(
      (next) => alive && setBoard(next),
      () => alive && setBoard(null),
    );
    return () => {
      alive = false;
    };
  }, [classId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Chip on={classId === "all"} onClick={() => setClassId("all")}>
          전체
        </Chip>
        {outline.classes.map((c) => (
          <Chip key={c.id} on={classId === c.id} onClick={() => setClassId(c.id)}>
            {c.name}
          </Chip>
        ))}
      </div>
      {!board ? (
        <p className="text-muted">…</p>
      ) : board.items.length === 0 ? (
        <p className="text-muted">사진 질문 없음</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 text-[13px]">
            <span className="rounded-full bg-marigold/15 px-2.5 py-1 text-marigold">질문 {board.open}</span>
            {board.counts.map((c) => (
              <span key={c.concept} className="rounded-full bg-surface px-2.5 py-1 text-muted">
                {c.concept} {c.count}
              </span>
            ))}
          </div>
          <ul className="space-y-3">
            {board.items.map((item) => (
              <SnapCard key={item.id} item={item} outline={outline} busy={busy} run={run} reload={load} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SnapCard({ item, outline, busy, run, reload }: { item: SnapBoardItem; outline: LearnOutline; busy: boolean; run: Run; reload: () => Promise<void> }) {
  const [big, setBig] = useState(false);
  const [solution, setSolution] = useState(false);
  const [reply, setReply] = useState(item.reply);
  const [bank, setBank] = useState(false);
  const [concept, setConcept] = useState(item.conceptId);
  const [replyInk, setReplyInk] = useState(item.replyInk);
  const [inking, setInking] = useState(false);
  const unit = outline.units.find((u) => u.concepts.some((c) => c.id === concept));
  const date = new Date(item.at);

  return (
    <li className="space-y-3 rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <b className="text-[16px]">{item.studentName}</b>
        <span className="text-[13px] text-muted">
          {date.getMonth() + 1}/{date.getDate()} · {item.concept || "개념 없음"}
        </span>
        <span className={`ml-auto text-[13px] ${item.status === "asked" ? "text-marigold" : "text-muted"}`}>{STATUS[item.status]}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(180px,40%)_1fr]">
        <div className="space-y-1">
          {inking ? (
            <InkPad key="edit" image={item.image} value={replyInk} onChange={setReplyInk} layers={[item.ink]} tools={[1, 2]} />
          ) : item.ink || item.replyInk ? (
            <InkPad key="view" image={item.image} value={item.replyInk} layers={[item.ink]} />
          ) : (
            <button onClick={() => setBig(!big)} className="block w-full overflow-hidden rounded-xl border border-line" aria-label={big ? "작게" : "크게"}>
              {/* eslint-disable-next-line @next/next/no-img-element -- 학생이 찍은 사진(data URL) */}
              <img src={item.image} alt="찍은 문제" className={`w-full object-contain ${big ? "" : "max-h-40"}`} />
            </button>
          )}
          {!inking && (
            <button className="text-[13px] text-marigold" onClick={() => setInking(true)}>
              ✏️ 답장 필기
            </button>
          )}
        </div>
        <div className="space-y-2">
          <p className="whitespace-pre-wrap text-[15px]">{item.text}</p>
          <GraphView source={item.graph} width={220} />
        </div>
      </div>
      {item.question && (
        <p className="rounded-xl bg-marigold/10 px-3 py-2 text-[15px]">
          <span className="mr-2 text-[13px] text-marigold">질문</span>
          {item.question}
        </p>
      )}
      <button className="text-[14px] text-muted" onClick={() => setSolution(!solution)} aria-expanded={solution}>
        힌트 {item.hints.length} · 풀이 {item.steps.length} · 정답 {item.answer || "—"}
      </button>
      {solution && (
        <ol className="space-y-1 text-[14px]">
          {item.hints.map((h, i) => (
            <li key={`h${i}`}>
              <span className="mr-2 text-marigold">힌트 {i + 1}</span>
              {h}
            </li>
          ))}
          {item.steps.map((s, i) => (
            <li key={`s${i}`}>
              <span className="mr-2 text-muted">풀이 {i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      )}
      <textarea className={`${inputClass} min-h-16`} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={500} aria-label="답장" />
      <div className="flex flex-wrap gap-2">
        <Button
          className="h-10"
          disabled={busy || (!reply.trim() && !(inking ? replyInk : item.replyInk))}
          onClick={() => void run(() => learnApi.settleSnap(item.id, "answered", reply, inking ? replyInk : undefined), async () => {
            setInking(false);
            await reload();
          })}
        >
          답장
        </Button>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => void run(() => learnApi.settleSnap(item.id, "class", reply), reload)}>
          수업에서 다룸
        </Button>
        <Button tone="quiet" className="h-10" disabled={busy} onClick={() => setBank(!bank)} aria-expanded={bank}>
          문제은행에 넣기
        </Button>
      </div>
      {bank && (
        <div className="space-y-3 rounded-xl border border-line p-3">
          <select className={inputClass} value={concept} onChange={(e) => setConcept(e.target.value)} aria-label="개념">
            <option value="">개념</option>
            {outline.units.map((u) => (
              <optgroup key={u.id} label={u.name}>
                {u.concepts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {unit && concept && (
            <ProblemForm
              initial={draftOf(item, unit.id, concept)}
              busy={busy}
              ai
              onCancel={() => setBank(false)}
              onSave={(input) =>
                run(
                  () => learnApi.saveProblem({ ...input, unit: unit.id, concept }),
                  async () => setBank(false),
                )
              }
            />
          )}
        </div>
      )}
    </li>
  );
}
