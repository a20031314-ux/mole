import { randomBytes } from "node:crypto";
import { createPasswordAccount, readAccount, saveProfile } from "@community/core/server/accountStore.ts";
import { kvDelete, kvGetJson, kvGetNumber, kvIncrBy, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import {
  AGENT_LABEL,
  AGENT_LIMITS,
  BOARD_IDS,
  chatPrompt,
  cleanPersonas,
  cleanReply,
  cleanScript,
  delayOf,
  jsonOf,
  personasPrompt,
  pickResponders,
  replyPrompt,
  scriptPrompt,
  type AgentJob,
  type AppContext,
  type BoardId,
  type Persona,
  type ScriptLine,
} from "../agents/rules.ts";
import type { Clean } from "../ideas/room.ts";
import { BOARDS } from "./agentBoards.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";
import { readMeeting, sayInMeeting } from "./meetingStore.ts";
import { currentTenantConfig } from "./tenantConfig.ts";

/**
 * 데모 가상 사용자 실행(`agents` 모듈) — 규칙은 lib/agents/rules.ts, 게시판 연결은 agentBoards.ts.
 * 도는 조건: 모듈을 켬 + 가게가 데모(settings.app.demo). 하나라도 아니면 대본도 반응도 멈춘다(설정은 남음).
 *
 *   agents:v1:personas      페르소나[](가게 관리자가 저장 — AI 초안 가능)
 *   agents:v1:accounts      페르소나 키 → 계정 id(처음 필요할 때 만든다 — 비밀번호는 아무도 모름). 이름이 바뀌면 프로필도 고침
 *   agents:v1:script        대본 줄[](저장한 것)
 *   agents:v1:run           대본 진행 { start, next, refs(ref → { board, id }) } — "대본 시작"에서 처음부터
 *   agents:v1:queue         반응 할 일[](최근 300)
 *   agents:v1:day:<날짜>    오늘 쓴 글 수(하루 200)
 *   agents:v1:lock          동시에 두 번 돌지 않게(30초)
 *
 * 따로 도는 예약 작업 없이, 게시판 API가 불릴 때 응답을 보낸 뒤(agentsLater.ts의 after) 때가 된 것만 처리한다.
 */

const PERSONAS = "agents:v1:personas";
const ACCOUNTS = "agents:v1:accounts";
const SCRIPT = "agents:v1:script";
const RUN = "agents:v1:run";
const QUEUE = "agents:v1:queue";
const LOCK = "agents:v1:lock";
const dayKey = (now: number) => `agents:v1:day:${new Date(now + 9 * 3_600_000).toISOString().slice(0, 10)}`;
const newId = () => randomBytes(6).toString("hex");

type Run = { start: number; next: number; refs: Record<string, { board: BoardId; id: string }> };

// ── 상태 ──

/** 이 가게에서 가상 사용자가 움직이나: 모듈 켬 + 데모 가게. */
export async function agentsActive(): Promise<boolean> {
  const config = await currentTenantConfig();
  return Boolean(config.modules.agents && config.demo);
}

async function appContext(): Promise<AppContext> {
  const config = await currentTenantConfig();
  return { name: config.name, description: config.description };
}

/** 켠 모듈의 게시판만. */
export async function activeBoards(): Promise<BoardId[]> {
  const config = await currentTenantConfig();
  return BOARD_IDS.filter((b) => config.modules[BOARDS[b].module]);
}

export async function readPersonas(): Promise<Persona[]> {
  return (await kvGetJson<Persona[]>(PERSONAS)) ?? [];
}

export async function readScript(): Promise<ScriptLine[]> {
  return (await kvGetJson<ScriptLine[]>(SCRIPT)) ?? [];
}

/** 계정 id → 페르소나. 모듈·데모가 꺼져도 이미 만든 가상 계정은 표시해야 하니 늘 읽는다. */
export async function agentAccounts(): Promise<Map<string, Persona>> {
  const [accounts, personas] = await Promise.all([kvGetJson<Record<string, string>>(ACCOUNTS), readPersonas()]);
  const map = new Map<string, Persona>();
  for (const [key, id] of Object.entries(accounts ?? {})) map.set(id, personas.find((p) => p.key === key) ?? { key, nickname: "", tags: [], tone: "" });
  return map;
}

/** 이름 표에 (가상) 붙이기 — 이름을 내는 라우트에서 쓴다. */
export async function labelAgents(names: Map<string, string>): Promise<Map<string, string>> {
  const agents = await agentAccounts();
  if (agents.size === 0) return names;
  return new Map([...names].map(([id, name]) => [id, agents.has(id) ? `${name}${AGENT_LABEL}` : name]));
}

export type AgentStatus = {
  active: boolean;
  demo: boolean;
  moduleOn: boolean;
  aiReady: boolean;
  boards: BoardId[];
  personas: Persona[];
  script: ScriptLine[];
  run: { start: number; next: number } | null;
  queue: number;
  today: number;
};

export async function agentStatus(now = Date.now()): Promise<AgentStatus> {
  const config = await currentTenantConfig();
  const [personas, script, run, queue, today, boards] = await Promise.all([
    readPersonas(),
    readScript(),
    kvGetJson<Run>(RUN),
    kvGetJson<AgentJob[]>(QUEUE),
    kvGetNumber(dayKey(now)),
    activeBoards(),
  ]);
  return {
    active: Boolean(config.modules.agents && config.demo),
    demo: config.demo,
    moduleOn: Boolean(config.modules.agents),
    aiReady: ideasAiReady(),
    boards,
    personas,
    script,
    run: run ? { start: run.start, next: run.next } : null,
    queue: (queue ?? []).length,
    today,
  };
}

// ── 설정 ──

/** 페르소나 저장 — 이미 만든 계정은 이름을 고친다. 없어진 페르소나의 계정은 남겨 둔다(쓴 글이 (가상)으로 보이게). */
export async function savePersonas(input: unknown): Promise<Clean<Persona[]>> {
  const clean = cleanPersonas(input);
  if (!clean.ok) return clean;
  await kvSetJson(PERSONAS, clean.value);
  const accounts = (await kvGetJson<Record<string, string>>(ACCOUNTS)) ?? {};
  for (const p of clean.value) {
    const id = accounts[p.key];
    const record = id ? await readAccount(id) : null;
    if (record && record.profile.nickname !== p.nickname) await saveProfile(record, { nickname: p.nickname, bio: "" });
  }
  return clean;
}

export async function saveScript(input: unknown): Promise<Clean<ScriptLine[]>> {
  const clean = cleanScript(input, await readPersonas());
  if (clean.ok) await kvSetJson(SCRIPT, clean.value);
  return clean;
}

/** AI 초안: 앱 설명으로 페르소나(저장하지 않음 — 관리자가 보고 저장). */
export async function draftPersonas(): Promise<Clean<Persona[]>> {
  const reply = await askText(personasPrompt(await appContext(), await activeBoards()), 1500);
  if (!reply.ok) return { ok: false, error: reply.error === "AI_NOT_SET" ? "IDEAS_AI_OFF" : "IDEAS_AI_FAILED" };
  return cleanPersonas((jsonOf(reply.text) as { personas?: unknown } | null)?.personas);
}

/** AI 초안: 페르소나로 대본(저장하지 않음). */
export async function draftScript(): Promise<Clean<ScriptLine[]>> {
  const personas = await readPersonas();
  const boards = await activeBoards();
  if (personas.length === 0 || boards.length === 0) return { ok: false, error: "BAD_PERSONAS" };
  const reply = await askText(scriptPrompt(await appContext(), personas, boards), 4000);
  if (!reply.ok) return { ok: false, error: reply.error === "AI_NOT_SET" ? "IDEAS_AI_OFF" : "IDEAS_AI_FAILED" };
  const lines = cleanScript((jsonOf(reply.text) as { script?: unknown } | null)?.script, personas);
  return lines.ok ? { ok: true, value: lines.value.filter((l) => l.kind !== "post" || boards.includes(l.board)) } : lines;
}

/** 페르소나 키 → 계정. 없으면 만든다. */
async function ensureAccounts(personas: Persona[]): Promise<Record<string, string>> {
  const known = (await kvGetJson<Record<string, string>>(ACCOUNTS)) ?? {};
  let changed = false;
  for (const p of personas) {
    if (known[p.key]) continue;
    const made = await createPasswordAccount(`agent-${currentTenant()}-${p.key}-${newId()}`, randomBytes(24).toString("hex"), "");
    if ("error" in made) continue;
    await saveProfile(made.account, { nickname: p.nickname, bio: "" });
    known[p.key] = made.account.id;
    changed = true;
  }
  if (changed) await kvSetJson(ACCOUNTS, known);
  return known;
}

/** 대본 시작(처음부터). 계정도 이때 만든다. */
export async function startScript(now = Date.now()): Promise<Clean<{ lines: number }>> {
  const [personas, script] = await Promise.all([readPersonas(), readScript()]);
  if (personas.length === 0) return { ok: false, error: "BAD_PERSONAS" };
  await ensureAccounts(personas);
  await kvSetJson(RUN, { start: now, next: 0, refs: {} } satisfies Run);
  return { ok: true, value: { lines: script.length } };
}

/** 멈춤: 대본 진행과 반응 줄을 비운다(페르소나·대본·계정·이미 쓴 글은 그대로). */
export async function stopAgents(): Promise<void> {
  await kvDelete([RUN, QUEUE]);
}

// ── 사람이 무언가 했을 때 ──

async function enqueue(jobs: Omit<AgentJob, "id">[]): Promise<void> {
  if (jobs.length === 0) return;
  const queue = (await kvGetJson<AgentJob[]>(QUEUE)) ?? [];
  await kvSetJson(QUEUE, [...queue, ...jobs.map((j) => ({ ...j, id: newId() }))].slice(-AGENT_LIMITS.queue));
}

/** 사람이 글을 올림 → 1~2명이 반응하고, AI가 있으면(댓글 있는 게시판) 댓글. */
export async function onHumanPost(board: BoardId, post: { id: string; author: string; text: string; tags: string[] }, now = Date.now(), rand = Math.random): Promise<void> {
  if (!(await agentsActive())) return;
  const personas = await readPersonas();
  if (personas.length === 0 || (await agentAccounts()).has(post.author)) return;
  await ensureAccounts(personas);
  const b = BOARDS[board];
  const ai = ideasAiReady() && Boolean(b.comments);
  const jobs = pickResponders({ personas, tags: post.tags, text: post.text, exclude: [], rand }).flatMap((p, i) => {
    const at = now + delayOf(rand()) + i * 30_000;
    return [
      ...(b.react ? [{ due: at, persona: p.key, kind: "react" as const, board, target: post.id, react: "want" }] : []),
      ...(ai ? [{ due: at + 20_000, persona: p.key, kind: "comment" as const, board, target: post.id }] : []),
    ];
  });
  await enqueue(jobs);
}

/** 사람이 댓글·답글 → 가상의 글이거나 가상 댓글에 단 답글이면 그 가상이 답(AI 있을 때). */
export async function onHumanComment(
  board: BoardId,
  input: { postId: string; postAuthor: string; commentId: string; author: string; parent: { id: string; author: string } | null },
  now = Date.now(),
  rand = Math.random,
): Promise<void> {
  if (!(await agentsActive()) || !ideasAiReady()) return;
  const agents = await agentAccounts();
  if (agents.has(input.author)) return;
  const target = input.parent && agents.has(input.parent.author) ? input.parent.author : agents.has(input.postAuthor) ? input.postAuthor : null;
  const persona = target ? agents.get(target) : undefined;
  if (!persona) return;
  await enqueue([{ due: now + delayOf(rand()), persona: persona.key, kind: "reply", board, target: input.postId, replyTo: (input.parent ?? { id: input.commentId }).id }]);
}

/** 사람이 회의 채팅 → 셋 중 하나꼴로 한 명이 한 줄(AI 있을 때). */
export async function onHumanChat(cardId: string, author: string, now = Date.now(), rand = Math.random): Promise<void> {
  if (!(await agentsActive()) || !ideasAiReady() || rand() > 0.35) return;
  const personas = await readPersonas();
  if (personas.length === 0 || (await agentAccounts()).has(author)) return;
  await ensureAccounts(personas);
  const persona = personas[Math.floor(rand() * personas.length)];
  await enqueue([{ due: now + 20_000 + Math.round(rand() * 70_000), persona: persona.key, kind: "chat", board: "meeting", target: cardId }]);
}

// ── 처리 ──

export async function runDue(now: number): Promise<number> {
  if (!(await agentsActive())) return 0;
  if (!(await kvSetJsonIfAbsent(LOCK, now, 30))) return 0;
  try {
    const personas = await readPersonas();
    const accounts = await ensureAccounts(personas);
    let done = await runScript(now, accounts);
    const queue = (await kvGetJson<AgentJob[]>(QUEUE)) ?? [];
    const due = queue.filter((j) => j.due <= now).slice(0, AGENT_LIMITS.runPerRequest);
    if (due.length > 0) {
      await kvSetJson(QUEUE, queue.filter((j) => !due.some((d) => d.id === j.id)));
      const app = await appContext();
      for (const job of due) if (await runJob(job, personas, accounts, app, now)) done += 1;
    }
    return done;
  } finally {
    await kvDelete([LOCK]);
  }
}

async function underDailyCap(now: number): Promise<boolean> {
  return (await kvIncrBy(dayKey(now), 1, 2 * 86_400)) <= AGENT_LIMITS.perDay;
}

async function runScript(now: number, accounts: Record<string, string>): Promise<number> {
  const run = await kvGetJson<Run>(RUN);
  const script = await readScript();
  if (!run || run.next >= script.length) return 0;
  const boards = await activeBoards();
  let { next } = run;
  const refs = { ...run.refs };
  let done = 0;
  while (next < script.length && run.start + script[next].after * 60_000 <= now && done < 10) {
    const line = script[next];
    const at = run.start + line.after * 60_000;
    const account = accounts[line.persona];
    if (account) {
      if (line.kind === "post") {
        if (boards.includes(line.board)) {
          const id = await BOARDS[line.board].createPost(account, { text: line.text, tags: line.tags ?? [], post: line.post }, at);
          if (id) refs[line.ref] = { board: line.board, id };
        }
      } else {
        const on = refs[line.on];
        const board = on ? BOARDS[on.board] : null;
        if (on && board) {
          if (line.kind === "react") await board.react?.(on.id, account, line.react);
          else if (board.comments) {
            const replyTo = line.kind === "reply" ? refs[line.to]?.id : undefined;
            const id = await board.comments.add(on.id, account, { text: line.text, replyTo }, at);
            if (id) refs[line.ref] = { board: on.board, id };
          }
        }
      }
    }
    next += 1;
    done += 1;
  }
  await kvSetJson(RUN, { ...run, next, refs });
  return done;
}

async function runJob(job: AgentJob, personas: Persona[], accounts: Record<string, string>, app: AppContext, now: number): Promise<boolean> {
  const account = accounts[job.persona];
  const persona = personas.find((p) => p.key === job.persona);
  if (!account || !persona) return false;
  const agents = await agentAccounts();

  if (job.board === "meeting") {
    const meeting = await readMeeting(job.target);
    if (!meeting || meeting.endedAt !== null || !(await underDailyCap(now))) return false;
    const lines = meeting.messages.filter((m) => !m.hidden).slice(-10).map((m) => ({ who: agents.get(m.author)?.nickname || "참여자", text: m.text }));
    const reply = await askText(chatPrompt({ app, persona, title: meeting.title, lines }), 200);
    const text = reply.ok ? cleanReply(reply.text, 80) : null;
    return text ? (await sayInMeeting(job.target, account, { text, kind: "chat" }, false, now)).ok : false;
  }

  const board = BOARDS[job.board];
  const post = await board.readPost(job.target);
  if (!post || post.hidden) return false;
  if (job.kind === "react") {
    await board.react?.(post.id, account, job.react ?? "want");
    return true;
  }
  if (!board.comments) return false;
  const comments = await board.comments.list(post.id);
  if (comments.filter((c) => c.author === account).length >= AGENT_LIMITS.perThread || !(await underDailyCap(now))) return false;
  const people = new Map<string, string>();
  const who = (a: string) => {
    if (a === post.author) return "글쓴이";
    const agent = agents.get(a);
    if (agent?.nickname) return agent.nickname;
    if (!people.has(a)) people.set(a, `사람${people.size + 1}`);
    return people.get(a)!;
  };
  const parent = job.replyTo ? comments.find((c) => c.id === job.replyTo) : undefined;
  const reply = await askText(
    replyPrompt({
      app,
      persona,
      post: { text: post.text, tags: post.tags },
      thread: comments.map((c) => ({ who: who(c.author), text: c.text })),
      replyTo: parent ? { who: who(parent.author), text: parent.text } : undefined,
    }),
    300,
  );
  const text = reply.ok ? cleanReply(reply.text) : null;
  return text ? Boolean(await board.comments.add(post.id, account, { text, replyTo: parent?.id }, now)) : false;
}
