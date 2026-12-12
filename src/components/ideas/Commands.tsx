"use client";

import { useEffect, useRef, useState } from "react";
import { roomApi, type CommandView, type RoomTaskView, type RoomView, type ThreadItemView } from "@/lib/ideas/client";
import { commandSteps, type TaskStatus } from "@/lib/ideas/room";
import { copyText } from "@/lib/copy";
import { Button, Chip, ErrorLine, Icon, inputClass } from "../ui";

/**
 * 작업실 명령(토의 → 의견 취합 → 명령): 명령 = 할 일 + 그 일만의 스레드.
 * - 위: 명령 쓰기(@claude에게 / 직접). 공감 많은 의견의 "명령"을 누르면 초안(draft)으로 들어온다.
 * - 목록: 명령마다 제목 · 맡은 이 · 단계 점(이슈 · PR · 미리보기 · 반영). 누르면 스레드.
 * - 스레드: 단계 줄, GitHub에 올리기(@claude 명령 — 이슈 본문을 채운 GitHub 새 이슈), PR · 미리보기,
 *   대화(방 멤버 · GitHub 댓글 · 에이전트 진행 — 웹훅이 쌓음, 5초마다 새로), 추가 명령(@claude면 복사 + 이슈 댓글 칸 열기),
 *   끝나면 공개회의실에 올리기.
 */

type Props = {
  view: RoomView;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  /** 공감 많은 의견에서 온 초안. */
  draft: { text: string; from: string } | null;
  onDraftUsed: () => void;
};

const STATUS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "할 일" },
  { id: "doing", label: "진행 중" },
  { id: "done", label: "끝냄" },
];

export function Commands({ view, busy, run, draft, onDraftUsed }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const open = view.room.tasks.find((t) => t.id === openId) ?? null;
  if (open) return <Thread key={open.id} view={view} task={open} busy={busy} run={run} onBack={() => setOpenId(null)} />;

  const order: Record<TaskStatus, number> = { doing: 0, todo: 1, done: 2 };
  const tasks = [...view.room.tasks].sort((a, b) => order[a.status] - order[b.status] || b.at - a.at);
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-8 pt-3">
      <Composer key={draft?.text ?? "-"} view={view} busy={busy} run={run} draft={draft} onMade={(id) => (onDraftUsed(), setOpenId(id))} />
      {tasks.length > 0 && (
        <ul aria-label="명령" className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {tasks.map((task) => (
            <li key={task.id}>
              <button className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setOpenId(task.id)}>
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-1 text-[15px] ${task.status === "done" ? "text-muted" : ""}`}>{task.title}</span>
                  <span className="mt-0.5 flex items-center gap-2 text-[12px] text-muted">
                    {task.agent ? <span className="text-marigold">@claude</span> : <span>{task.assigneeName ?? "담당 없음"}</span>}
                    <span>· {STATUS.find((s) => s.id === task.status)?.label}</span>
                  </span>
                </span>
                <Steps task={task} small />
                <span className="text-muted">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Composer({ view, busy, run, draft, onMade }: { view: RoomView; busy: boolean; run: Props["run"]; draft: Props["draft"]; onMade: (id: string) => void }) {
  const canAgent = view.room.setup.agent === "claude";
  const [text, setText] = useState(draft?.text ?? "");
  const [agent, setAgent] = useState(canAgent);
  return (
    <section className={`space-y-2 rounded-2xl border bg-surface p-3 ${draft ? "border-marigold" : "border-line"}`}>
      {draft && (
        <p className="line-clamp-2 border-l-2 border-marigold pl-2 text-[13px] text-muted">
          <Icon.agree className="mr-1 inline h-3.5 w-3.5 text-marigold" />
          {draft.from}
        </p>
      )}
      <textarea className={`${inputClass} min-h-20 resize-none py-3`} value={text} onChange={(e) => setText(e.target.value)} placeholder="명령" aria-label="명령" />
      <div className="flex items-center gap-2">
        {canAgent && (
          <Chip on={agent} onClick={() => setAgent(true)}>
            @claude
          </Chip>
        )}
        <Chip on={!agent} onClick={() => setAgent(false)}>
          직접
        </Chip>
        <span className="flex-1" />
        <Button
          className="h-10 px-5"
          disabled={busy || !text.trim()}
          onClick={() =>
            run(async () => {
              const made = await roomApi.addCommand(view.card.id, { text, from: draft?.from ?? "", agent: agent && canAgent });
              setText("");
              onMade(made.task.id);
            })
          }
        >
          명령
        </Button>
      </div>
    </section>
  );
}

/** 단계 점: 이슈 · PR · 미리보기 · 반영. */
function Steps({ task, small = false }: { task: RoomTaskView; small?: boolean }) {
  const s = commandSteps(task);
  const steps = [
    ...(task.agent ? [{ on: s.issue, label: "이슈" }] : []),
    { on: s.pr, label: "PR" },
    { on: s.preview, label: "미리보기" },
    { on: s.merged, label: "반영" },
  ];
  if (small)
    return (
      <span aria-label={steps.filter((x) => x.on).map((x) => x.label).join(" · ") || "시작 전"} className="flex shrink-0 gap-1">
        {steps.map((x) => (
          <span key={x.label} className={`h-1.5 w-4 rounded-full ${x.on ? "bg-marigold" : "bg-line"}`} />
        ))}
      </span>
    );
  return (
    <ol className="flex items-center gap-1 text-[12px]">
      {steps.map((x, i) => (
        <li key={x.label} className="flex items-center gap-1">
          {i > 0 && <span className={`h-px w-3 ${x.on ? "bg-marigold" : "bg-line"}`} />}
          <span className={`rounded-full border px-2 py-0.5 ${x.on ? "border-marigold text-marigold" : "border-line text-muted"}`}>{x.label}</span>
        </li>
      ))}
    </ol>
  );
}

function Thread({ view, task, busy, run, onBack }: { view: RoomView; task: RoomTaskView; busy: boolean; run: Props["run"]; onBack: () => void }) {
  const id = view.card.id;
  const [data, setData] = useState<CommandView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [text, setText] = useState("");
  const [toAgent, setToAgent] = useState(true);
  const [tick, setTick] = useState(0);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    const load = () => roomApi.command(id, task.id).then((next) => alive && setData(next), (caught) => alive && setError(caught));
    void load();
    const timer = setInterval(load, 5_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [id, task.id, tick]);
  const count = data?.items.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count]);

  const t = data?.task ?? task;
  const steps = commandSteps(t);
  const agentReady = Boolean(t.agent && t.issue);
  const send = () =>
    run(async () => {
      const out = await roomApi.sayCommand(id, t.id, text, toAgent && agentReady);
      setText("");
      if (out.copy) {
        await copyText(out.copy);
        if (out.open) window.open(out.open, "_blank", "noreferrer");
      }
      setTick((n) => n + 1);
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-3 border-b border-line px-4 pb-3">
        <div className="flex items-center gap-2">
          <button aria-label="명령 목록" className="-ml-2 flex h-10 w-10 items-center justify-center text-muted" onClick={onBack}>
            <Icon.back className="h-5 w-5" />
          </button>
          <h3 className="line-clamp-2 min-w-0 flex-1 text-[16px] font-semibold">{t.title}</h3>
          {t.agent && <span className="shrink-0 text-[12px] text-marigold">@claude</span>}
        </div>
        <Steps task={t} />
        <div className="flex flex-wrap gap-2">
          {data?.issueUrl && (
            <a className="inline-flex h-10 items-center rounded-full bg-marigold px-4 text-[14px] font-semibold text-night" href={data.issueUrl} target="_blank" rel="noreferrer">
              GitHub에 올리기
            </a>
          )}
          {t.agent && !view.room.repo && <span className="inline-flex h-10 items-center text-[13px] text-muted">저장소 없음</span>}
          {t.issue && (
            <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[13px]" href={t.issue.url} target="_blank" rel="noreferrer">
              이슈 #{t.issue.number}
            </a>
          )}
          {t.pr && (
            <a className="inline-flex h-10 items-center rounded-full border border-line px-4 text-[13px]" href={t.pr.url} target="_blank" rel="noreferrer">
              PR #{t.pr.number}
            </a>
          )}
          {t.pr?.preview && (
            <a className="inline-flex h-10 items-center rounded-full border border-marigold px-4 text-[13px] text-marigold" href={t.pr.preview} target="_blank" rel="noreferrer">
              미리보기
            </a>
          )}
          {steps.merged && (
            <Button tone="quiet" className="h-10 text-[13px]" disabled={busy} onClick={() => run(() => roomApi.shareCommand(id, t.id)).then(() => setTick((n) => n + 1))}>
              공개회의실에 올리기
            </Button>
          )}
        </div>
      </div>

      <ul aria-label="스레드" className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {data?.items.map((item) => <Item key={item.id} item={item} />)}
        <div ref={end} />
      </ul>

      <div className="shrink-0 space-y-2 border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-2">
        <ErrorLine error={error} />
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {STATUS.filter((s) => s.id !== t.status).map((s) => (
            <button key={s.id} className="h-8 rounded-full border border-line px-3 text-muted" disabled={busy} onClick={() => run(() => roomApi.updateTask(id, t.id, { status: s.id })).then(() => setTick((n) => n + 1))}>
              {s.label}
            </button>
          ))}
          {!t.agent && t.assignee !== view.me && (
            <button className="h-8 rounded-full border border-line px-3 text-muted" disabled={busy} onClick={() => run(() => roomApi.updateTask(id, t.id, { assignee: view.me }))}>
              내가 맡기
            </button>
          )}
          {!t.agent && <code className="min-w-0 flex-1 truncate text-right text-muted">{t.branch}</code>}
        </div>
        <div className="flex items-center gap-2">
          {agentReady && (
            <button aria-pressed={toAgent} className={`h-11 shrink-0 rounded-full border px-3 text-[13px] ${toAgent ? "border-marigold text-marigold" : "border-line text-muted"}`} onClick={() => setToAgent(!toAgent)}>
              @claude
            </button>
          )}
          <input
            className={`${inputClass} min-w-0 flex-1`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && text.trim() && !busy && void send()}
            placeholder={agentReady && toAgent ? "추가 명령" : "메시지"}
            aria-label="메시지"
          />
          <button aria-label="보내기" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-marigold text-night disabled:opacity-40" disabled={busy || !text.trim()} onClick={() => void send()}>
            <Icon.send className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function Item({ item }: { item: ThreadItemView }) {
  if (item.kind === "event") {
    const body = <span>{item.text}</span>;
    return (
      <li className="flex items-center gap-2 text-[12px] text-muted">
        <span className="h-px flex-1 bg-line" />
        {item.url ? (
          <a className="text-marigold" href={item.url} target="_blank" rel="noreferrer">
            {body}
          </a>
        ) : (
          body
        )}
        <span className="h-px flex-1 bg-line" />
      </li>
    );
  }
  const agent = item.kind === "agent";
  return (
    <li className={`space-y-1 ${item.own ? "pl-8" : ""}`}>
      <div className="flex items-center gap-2 text-[12px] text-muted">
        <span className={agent ? "font-semibold text-marigold" : "text-ink"}>{agent ? "Claude" : item.name}</span>
        {item.kind === "github" && <span>GitHub</span>}
        {item.toAgent && <span className="text-marigold">@claude</span>}
        {item.url && (
          <a className="ml-auto text-muted" href={item.url} target="_blank" rel="noreferrer">
            ↗
          </a>
        )}
      </div>
      <p className={`whitespace-pre-wrap break-words rounded-2xl border px-3 py-2 text-[14px] leading-relaxed ${agent ? "border-marigold/50 bg-surface" : "border-line bg-surface"}`}>{item.text}</p>
    </li>
  );
}
