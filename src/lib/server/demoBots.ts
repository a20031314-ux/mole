import { randomBytes } from "node:crypto";
import { createPasswordAccount, saveProfile } from "@community/core/server/accountStore.ts";
import { kvDelete, kvGetJson, kvIncrBy, kvSetJson, kvSetJsonIfAbsent } from "@community/core/server/kv.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import {
  BOT_LIMITS,
  PERSONAS,
  checkScript,
  cleanReply,
  delayOf,
  meetPrompt,
  pickResponders,
  replyPrompt,
  type BotJob,
  type Persona,
  type ScriptLine,
} from "../ideas/bots.ts";
import type { IdeaComment, IdeaPost } from "../ideas/rules.ts";
import { DEMO_SCRIPT } from "../ideas/demoScript.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";
import { addComment, createPost, listComments, reactPost, readPost } from "./ideasStore.ts";
import { readMeeting, sayInMeeting } from "./meetingStore.ts";

/**
 * 데모 가상 사용자 실행 — 데모 가게(settings.app.demo)에서만. 규칙·페르소나는 lib/ideas/bots.ts, 대본은 lib/ideas/demoScript.ts.
 *
 *   ideas:v1:bots          페르소나 키 → 계정 id(처음 필요할 때 만든다 — 비밀번호는 아무도 모름)
 *   ideas:v1:botq          반응 할 일[](최근 300)
 *   ideas:v1:script        대본 { start, next(다음 줄), refs(대본 ref → 글·댓글 id) }
 *   ideas:v1:botday:<날짜>  오늘 쓴 글 수(하루 200)
 *   ideas:v1:botlock       동시에 두 번 돌지 않게(30초)
 *
 * 따로 도는 예약 작업 없이, 아이디어 API가 불릴 때 응답을 보낸 뒤(after — demoBotsLater.ts) 때가 된 것만 처리한다.
 */

const BOTS = "ideas:v1:bots";
const QUEUE = "ideas:v1:botq";
const SCRIPT = "ideas:v1:script";
const LOCK = "ideas:v1:botlock";
const dayKey = (now: number) => `ideas:v1:botday:${new Date(now + 9 * 3_600_000).toISOString().slice(0, 10)}`;
const newId = () => randomBytes(6).toString("hex");

type ScriptState = { start: number; next: number; refs: Record<string, string> };

export async function demoOn(): Promise<boolean> {
  const tenant = await readTenant(currentTenant());
  return tenant?.settings?.app?.demo === true;
}

/** 페르소나 키 → 계정. 없으면 만든다. */
export async function ensureBots(): Promise<Record<string, string>> {
  const known = (await kvGetJson<Record<string, string>>(BOTS)) ?? {};
  let changed = false;
  for (const p of PERSONAS) {
    if (known[p.key]) continue;
    const made = await createPasswordAccount(`bot-${currentTenant()}-${p.key}-${newId()}`, randomBytes(24).toString("hex"), "");
    if ("error" in made) continue;
    await saveProfile(made.account, { nickname: p.nickname, bio: "" });
    known[p.key] = made.account.id;
    changed = true;
  }
  if (changed) await kvSetJson(BOTS, known);
  return known;
}

/** 계정 id → 페르소나(가상 사용자만). 데모가 아니어도 이미 만든 가상 계정은 표시해야 하니 데모 여부와 상관없이 읽는다. */
export async function botAccounts(): Promise<Map<string, Persona>> {
  const known = (await kvGetJson<Record<string, string>>(BOTS)) ?? {};
  return new Map(PERSONAS.filter((p) => known[p.key]).map((p) => [known[p.key], p]));
}

async function enqueue(jobs: Omit<BotJob, "id">[]): Promise<void> {
  if (jobs.length === 0) return;
  const queue = (await kvGetJson<BotJob[]>(QUEUE)) ?? [];
  await kvSetJson(QUEUE, [...queue, ...jobs.map((j) => ({ ...j, id: newId() }))].slice(-BOT_LIMITS.queue));
}

/** 대본 시작(처음부터 다시). 가상 계정도 이때 만든다. */
export async function startScript(now = Date.now()): Promise<{ lines: number }> {
  await ensureBots();
  const bad = checkScript(DEMO_SCRIPT);
  if (bad.length > 0) throw new Error(`대본 줄이 틀림: ${bad.join(",")}`);
  await kvSetJson(SCRIPT, { start: now, next: 0, refs: {} } satisfies ScriptState);
  return { lines: DEMO_SCRIPT.length };
}

// ── 사람이 무언가 했을 때 ──

/** 사람이 글을 올림 → 1~2명이 반응(써보고 싶어요·가능해요)하고, AI가 있으면 댓글. */
export async function onHumanPost(post: IdeaPost, now = Date.now(), rand = Math.random): Promise<void> {
  if (!(await demoOn())) return;
  await ensureBots();
  const bots = await botAccounts();
  if (bots.has(post.author)) return;
  const ai = ideasAiReady();
  const responders = pickResponders({ tags: post.tags, text: post.text, exclude: [], rand });
  await enqueue(
    responders.flatMap((p, i) => {
      const react = post.kind === "call" ? (p.tags.some((t) => post.tags.includes(t)) ? "can" : "want") : "want";
      const at = now + delayOf(rand()) + i * 30_000;
      return [
        { due: at, bot: p.key, kind: "react" as const, target: post.id, react: react as "want" | "can" },
        ...(ai ? [{ due: at + 20_000, bot: p.key, kind: "comment" as const, target: post.id }] : []),
      ];
    }),
  );
}

/** 사람이 댓글·답글을 닮 → 가상 사용자의 글이거나 가상 사용자의 댓글에 단 답글이면 그 가상이 답한다(AI 있을 때). */
export async function onHumanComment(post: IdeaPost, comment: IdeaComment, parent: IdeaComment | null, now = Date.now(), rand = Math.random): Promise<void> {
  if (!(await demoOn()) || !ideasAiReady()) return;
  const bots = await botAccounts();
  if (bots.has(comment.author)) return;
  const target = parent && bots.has(parent.author) ? parent : null;
  const bot = target ? bots.get(target.author) : bots.get(post.author);
  if (!bot) return;
  await enqueue([{ due: now + delayOf(rand()), bot: bot.key, kind: "reply", target: post.id, replyTo: (parent ?? comment).id }]);
}

/** 사람이 회의에서 말함 → 셋 중 하나꼴로 한 명이 채팅에 끼어든다(AI 있을 때). */
export async function onHumanMeetSay(cardId: string, author: string, now = Date.now(), rand = Math.random): Promise<void> {
  if (!(await demoOn()) || !ideasAiReady() || rand() > 0.35) return;
  await ensureBots();
  const bots = await botAccounts();
  if (bots.has(author)) return;
  const persona = PERSONAS[Math.floor(rand() * PERSONAS.length)];
  await enqueue([{ due: now + 20_000 + Math.round(rand() * 70_000), bot: persona.key, kind: "meet", target: cardId }]);
}

// ── 처리 ──

export async function runDue(now: number): Promise<number> {
  if (!(await kvSetJsonIfAbsent(LOCK, now, 30))) return 0;
  try {
    const known = await ensureBots();
    let done = 0;
    done += await runScript(now, known);
    const queue = (await kvGetJson<BotJob[]>(QUEUE)) ?? [];
    const due = queue.filter((j) => j.due <= now).slice(0, BOT_LIMITS.runPerRequest);
    if (due.length > 0) {
      await kvSetJson(QUEUE, queue.filter((j) => !due.some((d) => d.id === j.id)));
      for (const job of due) if (await runJob(job, known, now)) done += 1;
    }
    return done;
  } finally {
    await kvDelete([LOCK]);
  }
}

async function underDailyCap(now: number): Promise<boolean> {
  return (await kvIncrBy(dayKey(now), 1, 2 * 86_400)) <= BOT_LIMITS.perDay;
}

async function runScript(now: number, known: Record<string, string>): Promise<number> {
  const state = await kvGetJson<ScriptState>(SCRIPT);
  if (!state || state.next >= DEMO_SCRIPT.length) return 0;
  let { next } = state;
  const refs = { ...state.refs };
  let done = 0;
  while (next < DEMO_SCRIPT.length && state.start + DEMO_SCRIPT[next].after * 60_000 <= now && done < 10) {
    const line = DEMO_SCRIPT[next];
    const id = await runLine(line, known[line.bot], refs, state.start + line.after * 60_000);
    if (id && "ref" in line) refs[line.ref] = id;
    next += 1;
    done += 1;
  }
  await kvSetJson(SCRIPT, { ...state, next, refs });
  return done;
}

async function runLine(line: ScriptLine, account: string | undefined, refs: Record<string, string>, at: number): Promise<string | null> {
  if (!account) return null;
  if (line.kind === "post") {
    const made = await createPost(account, { kind: line.post, text: line.text, tags: line.tags }, at);
    return made.ok ? made.value.id : null;
  }
  const postId = refs[line.on];
  if (!postId) return null;
  if (line.kind === "react") {
    await reactPost(postId, line.react, account);
    return null;
  }
  const replyTo = line.kind === "reply" ? refs[line.to] : undefined;
  const made = await addComment(postId, account, { text: line.text, can: line.kind === "comment" && line.can === true, replyTo }, at);
  return made.ok ? made.value.comment.id : null;
}

async function runJob(job: BotJob, known: Record<string, string>, now: number): Promise<boolean> {
  const account = known[job.bot];
  const persona = PERSONAS.find((p) => p.key === job.bot);
  if (!account || !persona) return false;

  if (job.kind === "meet") {
    const meeting = await readMeeting(job.target);
    if (!meeting || meeting.endedAt !== null) return false;
    if (!(await underDailyCap(now))) return false;
    const bots = await botAccounts();
    const lines = meeting.messages.filter((m) => !m.hidden).slice(-10).map((m) => ({ who: bots.get(m.author)?.nickname ?? "참여자", text: m.text }));
    const reply = await askText(meetPrompt({ persona, title: meeting.title, lines }), 200);
    const text = reply.ok ? cleanReply(reply.text, 80) : null;
    if (!text) return false;
    return (await sayInMeeting(job.target, account, { text, kind: "chat" }, false, now)).ok;
  }

  const post = await readPost(job.target);
  if (!post || post.hidden) return false;
  if (job.kind === "react") {
    if (!post.reacts[job.react ?? "want"].includes(account)) await reactPost(post.id, job.react ?? "want", account);
    return true;
  }
  const comments = await listComments(post.id);
  if (comments.filter((c) => c.author === account).length >= BOT_LIMITS.perThread) return false;
  if (!(await underDailyCap(now))) return false;
  const bots = await botAccounts();
  const people = new Map<string, string>();
  const who = (a: string) => (a === post.author ? "글쓴이" : (bots.get(a)?.nickname ?? (people.get(a) || (people.set(a, `사람${people.size + 1}`), people.get(a)!))));
  const parent = job.replyTo ? comments.find((c) => c.id === job.replyTo) : undefined;
  const text =
    job.text ??
    (await (async () => {
      const reply = await askText(
        replyPrompt({
          persona,
          post: { text: post.text, tags: post.tags, kind: post.kind },
          thread: comments.map((c) => ({ who: who(c.author), text: c.text })),
          replyTo: parent ? { who: who(parent.author), text: parent.text } : undefined,
        }),
        300,
      );
      return reply.ok ? cleanReply(reply.text) : null;
    })());
  if (!text) return false;
  return (await addComment(post.id, account, { text, can: false, replyTo: parent?.id }, now)).ok;
}

/** 이름 뒤에 (가상)을 붙일 계정인지 — 이름을 내는 곳에서 쓴다. */
export async function isBot(account: string): Promise<boolean> {
  return (await botAccounts()).has(account);
}
