import { readAccounts } from "@community/core/server/accountStore.ts";
import { cardMembers, type IdeaCard } from "../ideas/rules.ts";
import { statusAt } from "../ideas/availability.ts";
import {
  agentPrompt,
  agentResult,
  coordPrompt,
  mockTurn,
  needsCode,
  parseCoord,
  parseTurn,
  planCoordinator,
  projectStatus,
  turnPrompt,
  type CoordPlan,
  type ProjectStatus,
  type Runner,
  type Thread,
  type TurnResult,
  type Workflow,
  WB_LIMITS,
} from "../ideas/workbench.ts";
import { workflowOf, type Space } from "../ideas/space.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";
import { readSpace, readRoster } from "./spaceStore.ts";
import { readMeeting } from "./meetingStore.ts";
import { readAvailabilities } from "./availabilityStore.ts";
import { readRoom } from "./roomStore.ts";
import { createThread, finishAgentTurn, listSummaries, pushCoord, readSeen, readThread, readThreads, settleThread, threadIds, writeThread } from "./workbenchStore.ts";
import { errorText, pollAgent, prepareSession, readCred, readSession, sayToAgent, type AgentContext } from "./agentStore.ts";
import { agentSecretsReady } from "./agentSecrets.ts";
import { agentRunner } from "./agentRunner.ts";
import { labelAgents } from "./agents.ts";

/**
 * 에이전트 작업 공간 엔진의 서버 쪽 — 실행기(연습·AI), 코디네이터, 상태창, 저절로 스레드(요청·회의).
 * 화면은 /api/ideas/workbench 하나로만 엔진에 닿는다.
 */

export const runnerNow = (): Runner => (ideasAiReady() ? "ai" : "mock");

/** 응답 뒤에 할 일(작업 공간 준비) — 라우트가 after로 넘긴다. */
export type Later = (work: () => Promise<unknown>) => void;

/** 이 사람이 이 카드에서 방 "에이전트"(Claude Code)에 연결돼 있나 — 그러면 스레드 차례가 그 작업 공간으로 간다. */
export async function agentReady(cardId: string, account: string): Promise<boolean> {
  if (!agentRunner().ready() || !agentSecretsReady()) return false;
  const [session, cred] = await Promise.all([readSession(cardId, account), readCred(account)]);
  return Boolean(session && cred);
}

/** 상태창용 — 이 사람에게 Claude Code가 켜져 있나. */
export async function runnerOf(cardId: string, account: string): Promise<Runner> {
  return (await agentReady(cardId, account)) ? "claude" : runnerNow();
}

/** 이 차례의 실행기 — 코드를 바꾸는 일이고 말한 사람이 연결돼 있으면 Claude Code, 아니면 API(AI)·연습. */
export async function turnRunner(cardId: string, account: string, title: string, text: string): Promise<Runner> {
  return needsCode(title, text) && (await agentReady(cardId, account)) ? "claude" : runnerNow();
}

async function agentCtx(card: IdeaCard): Promise<AgentContext> {
  const room = await readRoom(card.id);
  return { title: card.title, problem: card.problem, model: room.setup.model };
}

/** Claude Code 차례 — 안 보냈으면 보내고(작업 공간이 바쁘면 다음 읽기에), 보냈으면 새 줄을 읽어 끝났을 때 답을 붙인다. */
async function settleAgent(card: IdeaCard, stale: Thread, workflow: Workflow, now: number, later: Later): Promise<Thread> {
  // 옛 사본으로 불려도 같은 말을 두 번 보내지 않게 늘 새로 읽는다.
  const t = (await readThread(card.id, stale.id)) ?? stale;
  const p = t.pending?.agent;
  if (!t.pending || !p) return t;
  const ctx = await agentCtx(card);
  if (!p.sent) {
    const role = workflow.roles.find((r) => r.id === t.role);
    const sent = await sayToAgent(card.id, p.account, agentPrompt(t, role, t.pending.text), ctx, now);
    if (!sent.ok) {
      if (sent.error === "AGENT_BUSY") return t;
      return (await finishAgentTurn(card.id, t.id, "", { reply: errorText(sent.error), outputs: [], ask: "" }, workflow, now)) ?? t;
    }
    if (sent.value.prepare) later(() => prepareSession(card.id, p.account, ctx, Date.now()));
    const fresh = await readThread(card.id, t.id);
    if (!fresh?.pending?.agent || fresh.pending.agent.sent) return fresh ?? t;
    const items = [...fresh.items, { id: `s-${now}`, who: "system" as const, by: "", text: `Claude Code로 넘김 · ${sent.value.session.branch}`, at: now }].slice(-WB_LIMITS.items);
    const next: Thread = { ...fresh, items, pending: { ...fresh.pending, agent: { ...p, sent: true, mark: `u${now}` } } };
    await writeThread(card.id, next);
    return next;
  }
  const session = await pollAgent(card.id, p.account, now);
  if (session && (session.turn || session.pending)) return t;
  const result = session
    ? agentResult(session.items, p.mark, { repo: session.repo, branch: session.branch })
    : { reply: "에이전트 연결이 끊겼어요", outputs: [], ask: "" };
  return (await finishAgentTurn(card.id, t.id, p.mark, result, workflow, now)) ?? t;
}

export async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"])));
}

/** 실행기 하나 — AI 키가 있으면 역할 지시와 함께 AI, 없거나 실패하면 연습 답. */
export function runnerFor(card: IdeaCard, workflow: Workflow, ctx: { repo: string; demo: string }) {
  return async (t: Thread, text: string): Promise<TurnResult> => {
    if (ideasAiReady()) {
      const answer = await askText(turnPrompt(t, workflow.roles.find((r) => r.id === t.role), card, text), 800);
      const parsed = answer.ok ? parseTurn(answer.text) : null;
      if (parsed) return { ...parsed, outputs: parsed.outputs.map((o) => ({ ...o, url: o.kind === "pr" && ctx.repo ? `https://github.com/${ctx.repo}/pulls` : o.kind === "demo" ? ctx.demo : "" })) };
    }
    return mockTurn(t, text, ctx);
  };
}

async function roomCtx(cardId: string) {
  const room = await readRoom(cardId);
  return { repo: room.repo, demo: /^https:\/\//.test(room.demoUrl) ? room.demoUrl : "" };
}

/** 끝날 시각이 지난 차례를 모두 마무리하고 스레드 전부를 돌려준다. */
export async function settleAll(card: IdeaCard, space: Space, now: number, later: Later): Promise<Thread[]> {
  const threads = await readThreads(card.id);
  if (!threads.some((t) => t.pending && t.pending.due <= now)) return threads;
  const workflow = workflowOf(space);
  const run = runnerFor(card, workflow, await roomCtx(card.id));
  return Promise.all(threads.map((t) => (t.pending?.agent ? settleAgent(card, t, workflow, now, later) : settleThread(card.id, t, workflow, now, run))));
}

export async function settleOne(card: IdeaCard, t: Thread, now: number, later: Later): Promise<Thread> {
  if (!t.pending || t.pending.due > now) return t;
  const space = await readSpace(card.id);
  const workflow = workflowOf(space);
  if (t.pending.agent) return settleAgent(card, t, workflow, now, later);
  return settleThread(card.id, t, workflow, now, runnerFor(card, workflow, await roomCtx(card.id)));
}

/** 코디네이터 차례 — 말을 남기고, 일이면 스레드를 만들어 첫 차례를 건다. */
export async function coordinatorSay(card: IdeaCard, me: string, text: string, now: number, start: (threadId: string, text: string) => Promise<void>) {
  const space = await readSpace(card.id);
  const workflow = workflowOf(space);
  const summaries = await listSummaries(card.id);
  let plan: CoordPlan | null = null;
  if (ideasAiReady()) {
    const answer = await askText(coordPrompt(text, workflow, summaries, card), 600);
    plan = answer.ok ? parseCoord(answer.text, workflow) : null;
  }
  plan ??= planCoordinator(text, workflow, summaries);
  const made: string[] = [];
  for (const task of plan.tasks) {
    const t = await createThread(card.id, { title: task.title, role: task.role, by: me, now, from: "coordinator" });
    if (!t.ok) continue;
    made.push(t.value.id);
    await start(t.value.id, task.title);
  }
  return pushCoord(card.id, [
    { who: "me", by: me, text, at: now },
    { who: "coord", by: "", text: plan.reply, at: now, ...(made.length ? { threads: made } : {}) },
  ]);
}

/** 저절로 스레드 — 일하는 방식에서 켠 것만(요청·회의). */
export async function autoThread(card: IdeaCard, from: "request" | "meeting", title: string, by: string, now: number): Promise<string | null> {
  const workflow = workflowOf(await readSpace(card.id));
  if (from === "request" && !workflow.auto.requests) return null;
  if (from === "meeting" && !workflow.auto.meeting) return null;
  const head = title.split("\n")[0].trim();
  if (!head) return null;
  const made = await createThread(card.id, { title: head, role: workflow.roles[0]?.id ?? "dev", by, now, from });
  if (!made.ok) return null;
  await pushCoord(card.id, [{ who: "coord", by: "", text: `${from === "request" ? "새 요청" : "회의에서 정한 것"}을 스레드로 만들었어요 · ${made.value.title}`, at: now, threads: [made.value.id] }]);
  return made.value.id;
}

/** 상태창 — 작업 중·확인 필요·회의 중·참여(얼굴)·구경(숫자)·업무 시간 멤버. */
export async function statusOf(card: IdeaCard, now: number, runner: Runner = runnerNow()): Promise<ProjectStatus> {
  const space = await readSpace(card.id);
  const voiceBlocks = space.pages.flatMap((p) => p.blocks.filter((b) => b.kind === "voice").map((b) => b.id));
  const members = cardMembers(card);
  const [ids, meeting, seen, rosters, avail] = await Promise.all([
    threadIds(card.id),
    readMeeting(card.id),
    readSeen(card.id),
    Promise.all(voiceBlocks.map((b) => readRoster(card.id, b, now))),
    readAvailabilities(members),
  ]);
  const threads = ids.length ? (await readThreads(card.id)).map((t) => ({ status: t.status })) : [];
  const voice = [...new Set(rosters.flatMap((r) => Object.keys(r)))];
  const onDuty = members.filter((m) => {
    const a = avail.get(m);
    const s = a ? statusAt(a, now) : "off";
    return s === "work" || s === "focus";
  }).length;
  const names = await namesOf([...Object.keys(seen), ...voice]);
  return projectStatus({ threads, meeting: Boolean(meeting && meeting.endedAt === null), seen, voice, onDuty, names, runner, now });
}
