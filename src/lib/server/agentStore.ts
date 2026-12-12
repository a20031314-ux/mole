/**
 * 에이전트 채팅 저장·진행(프로젝트 방 "에이전트" 칸). 화면 → /api/ideas/agent → 여기 → 작업 공간(agentRunner).
 *
 * 저장(가게 밖 전체 이름공간 `agentchat` — 가게는 해시에 넣음):
 *   agentchat:v1:cred:<계정>          Claude 키(암호화)·종류·꼬리, 내 GitHub 토큰(암호화, 내 저장소를 쓸 때만)
 *   agentchat:v1:s:<해시>             사람 × 카드 작업 공간(샌드박스 이름·저장소·브랜치·상태·차례·채팅 줄 최근 400·PR)
 *   agentchat:v1:mine:<계정>          내 작업 공간 해시들(계정을 지울 때 끄고 지움)
 * 해시 = sha256(가게, 카드, 계정). 채팅 줄은 에이전트의 답·도구 한 줄·내 말 — 키·토큰은 남기지 않는다.
 */

import { kvDelete, kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import {
  LOG_DIR,
  claudeKeyKind,
  completeLines,
  githubTokenOk,
  maskKey,
  parseStream,
  sandboxName,
  systemNote,
  workBranch,
  type AgentItem,
  type ClaudeKeyKind,
} from "../agent/chat.ts";
import { agentSecretsReady, hashOf, openSecret, sealSecret } from "./agentSecrets.ts";
import { agentRunner } from "./agentRunner.ts";
import { hostToken, isHosted } from "./githubApp.ts";

export const AGENT_LIMITS = { items: 400, text: 4000, turnsPerDay: 60 };
const DEFAULT_MODEL = "claude-sonnet-5-5";

export type AgentCred = { claude: string; kind: ClaudeKeyKind; tail: string; github: string; at: number };

export type AgentTurn = { id: string; path: string; offset: number; lines: number; at: number };
export type AgentSession = {
  name: string;
  repo: string;
  branch: string;
  state: "preparing" | "ready" | "failed";
  error: string;
  turn: AgentTurn | null;
  /** 준비 중에 보낸 말(준비가 끝나면 바로 차례로). */
  pending: string;
  turns: number;
  items: AgentItem[];
  pr: { number: number; url: string } | null;
  day: { date: string; count: number };
  at: number;
};

export type AgentContext = { title: string; problem: string; model: string };
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const credKey = (account: string) => `agentchat:v1:cred:${account}`;
const sessionKey = (hash: string) => `agentchat:v1:s:${hash}`;
const mineKey = (account: string) => `agentchat:v1:mine:${account}`;

export function sessionHash(cardId: string, account: string): string {
  return hashOf(currentTenant(), cardId, account);
}

/* ── 키 ─────────────────────────────── */

export async function readCred(account: string): Promise<AgentCred | null> {
  return kvGetJson<AgentCred>(credKey(account));
}

/** 키를 받아 암호화해 둔다. github은 내 저장소를 쓸 때만(빈 값이면 있던 것 유지). */
export async function saveCred(account: string, input: { claude?: unknown; github?: unknown }, now: number): Promise<Result<AgentCred>> {
  if (!agentSecretsReady()) return { ok: false, error: "AGENT_KEYS_OFF" };
  const old = await readCred(account);
  const claudeRaw = typeof input.claude === "string" ? input.claude.trim() : "";
  const githubRaw = typeof input.github === "string" ? input.github.trim() : "";
  let next: AgentCred | null = old;
  if (claudeRaw) {
    const kind = claudeKeyKind(claudeRaw);
    if (!kind) return { ok: false, error: "BAD_CLAUDE_KEY" };
    next = { claude: sealSecret(claudeRaw) ?? "", kind, tail: maskKey(claudeRaw), github: old?.github ?? "", at: now };
  }
  if (!next) return { ok: false, error: "NEED_CLAUDE_KEY" };
  if (githubRaw) {
    if (!githubTokenOk(githubRaw)) return { ok: false, error: "BAD_GITHUB_TOKEN" };
    next = { ...next, github: sealSecret(githubRaw) ?? "" };
  }
  await kvSetJson(credKey(account), next);
  return { ok: true, value: next };
}

function claudeEnv(cred: AgentCred): Record<string, string> | null {
  const token = openSecret(cred.claude);
  if (!token) return null;
  return cred.kind === "api" ? { ANTHROPIC_API_KEY: token } : { CLAUDE_CODE_OAUTH_TOKEN: token };
}

/** 이 저장소에 쓸 git 토큰: mole이 맡은 저장소면 조직 설치 토큰, 아니면 내 GitHub 토큰. */
export async function gitTokenFor(repo: string, cred: AgentCred | null): Promise<string | null> {
  if (isHosted(repo)) return hostToken();
  return cred?.github ? openSecret(cred.github) : null;
}

/* ── 작업 공간 ─────────────────────────── */

export async function readSession(cardId: string, account: string): Promise<AgentSession | null> {
  return kvGetJson<AgentSession>(sessionKey(sessionHash(cardId, account)));
}

async function writeSession(cardId: string, account: string, session: AgentSession): Promise<void> {
  await kvSetJson(sessionKey(sessionHash(cardId, account)), session);
}

/** 작업 공간 줄을 만든다(준비는 prepareSession이 뒤에서). 저장소가 바뀌었으면 새 작업 공간. */
export async function openSession(cardId: string, account: string, repo: string, now: number): Promise<AgentSession> {
  const hash = sessionHash(cardId, account);
  const old = await kvGetJson<AgentSession>(sessionKey(hash));
  const fresh = !old || old.repo.toLowerCase() !== repo.toLowerCase();
  const name = fresh ? sandboxName(hashOf(hash, repo)) : old.name;
  const session: AgentSession = {
    name,
    repo,
    branch: workBranch(hashOf(cardId, account)),
    state: "preparing",
    error: "",
    turn: null,
    pending: old?.pending ?? "",
    turns: fresh ? 0 : old.turns,
    items: fresh ? [] : old.items,
    pr: fresh ? null : old.pr,
    day: old?.day ?? { date: "", count: 0 },
    at: now,
  };
  await kvSetJson(sessionKey(hash), session);
  const mine = (await kvGetJson<string[]>(mineKey(account))) ?? [];
  if (!mine.includes(hash)) await kvSetJson(mineKey(account), [...mine, hash].slice(-50));
  return session;
}

/** 저장소 받기·Claude Code 설치(뒤에서). 끝나면 준비 중에 보낸 말을 바로 돌린다. */
export async function prepareSession(cardId: string, account: string, ctx: AgentContext, now: number): Promise<AgentSession | null> {
  const session = await readSession(cardId, account);
  if (!session) return null;
  const cred = await readCred(account);
  const gitToken = await gitTokenFor(session.repo, cred);
  let next: AgentSession;
  if (!gitToken) {
    next = { ...session, state: "failed", error: "NO_GITHUB_ACCESS" };
  } else {
    const done = await agentRunner().prepare(session.name, { MOLE_REPO: session.repo, MOLE_BRANCH: session.branch, GIT_TOKEN: gitToken });
    next = done.ok ? { ...session, state: "ready", error: "" } : { ...session, state: "failed", error: done.error };
  }
  // 준비하는 동안 다른 요청이 바꾼 것(보낸 말)을 덮지 않게 다시 읽고 상태만 얹는다.
  const latest = (await readSession(cardId, account)) ?? session;
  let saved: AgentSession = { ...latest, state: next.state, error: next.error };
  if (saved.state === "ready" && saved.pending && !saved.turn) {
    const started = await startTurn(saved, saved.pending, cred, ctx, now);
    saved = started.ok ? { ...started.value, pending: "" } : { ...saved, pending: "", items: pushItems(saved.items, [{ id: `e${now}`, kind: "error", text: errorText(started.error), at: now }]) };
  }
  await writeSession(cardId, account, saved);
  return saved;
}

function pushItems(items: AgentItem[], add: AgentItem[]): AgentItem[] {
  const seen = new Set(items.map((i) => i.id));
  return [...items, ...add.filter((i) => !seen.has(i.id))].slice(-AGENT_LIMITS.items);
}

export function errorText(error: string): string {
  const known: Record<string, string> = {
    NO_CLAUDE_KEY: "Claude 키를 다시 넣어 주세요",
    NO_GITHUB_ACCESS: "저장소에 쓸 권한이 없어요",
    RUNNER_OFF: "작업 공간을 켤 수 없는 서버예요",
    TOO_MANY_TURNS: "오늘 보낼 수 있는 만큼 보냈어요",
  };
  return known[error] ?? error;
}

async function startTurn(session: AgentSession, prompt: string, cred: AgentCred | null, ctx: AgentContext, now: number): Promise<Result<AgentSession>> {
  const runner = agentRunner();
  if (!runner.ready()) return { ok: false, error: "RUNNER_OFF" };
  const claude = cred ? claudeEnv(cred) : null;
  if (!claude) return { ok: false, error: "NO_CLAUDE_KEY" };
  const gitToken = await gitTokenFor(session.repo, cred);
  if (!gitToken) return { ok: false, error: "NO_GITHUB_ACCESS" };
  const id = `t${session.turns + 1}`;
  const path = `${LOG_DIR}/${id}.jsonl`;
  const started = await runner.start(session.name, {
    ...claude,
    GIT_TOKEN: gitToken,
    MOLE_PROMPT: prompt,
    MOLE_SYSTEM: systemNote({ title: ctx.title, problem: ctx.problem, branch: session.branch }),
    MOLE_BRANCH: session.branch,
    MOLE_MODEL: ctx.model || DEFAULT_MODEL,
    MOLE_LOG: path,
    MOLE_CONTINUE: session.turns > 0 ? "1" : "0",
  });
  if (!started.ok) return started;
  return { ok: true, value: { ...session, turn: { id, path, offset: 0, lines: 0, at: now }, turns: session.turns + 1 } };
}

/** 채팅에 한 줄 보내기 = 차례 하나. 준비 중이면 끝나고 바로, 실패한 공간이면 다시 준비. */
export async function sayToAgent(cardId: string, account: string, text: unknown, ctx: AgentContext, now: number): Promise<Result<{ session: AgentSession; prepare: boolean }>> {
  const prompt = typeof text === "string" ? text.trim().slice(0, AGENT_LIMITS.text) : "";
  if (!prompt) return { ok: false, error: "EMPTY_TEXT" };
  const session = await readSession(cardId, account);
  if (!session) return { ok: false, error: "NOT_CONNECTED" };
  if (session.turn || session.pending) return { ok: false, error: "AGENT_BUSY" };
  const date = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  const day = session.day.date === date ? session.day : { date, count: 0 };
  if (day.count >= AGENT_LIMITS.turnsPerDay) return { ok: false, error: "TOO_MANY_TURNS" };
  const withUser: AgentSession = {
    ...session,
    day: { date, count: day.count + 1 },
    items: pushItems(session.items, [{ id: `u${now}`, kind: "user", text: prompt, at: now }]),
    at: now,
  };
  if (session.state !== "ready") {
    const queued = { ...withUser, pending: prompt, state: "preparing" as const, error: "" };
    await writeSession(cardId, account, queued);
    return { ok: true, value: { session: queued, prepare: session.state === "failed" } };
  }
  const started = await startTurn(withUser, prompt, await readCred(account), ctx, now);
  if (!started.ok) {
    const failed = { ...withUser, items: pushItems(withUser.items, [{ id: `e${now}`, kind: "error" as const, text: errorText(started.error), at: now }]) };
    await writeSession(cardId, account, failed);
    return { ok: true, value: { session: failed, prepare: false } };
  }
  await writeSession(cardId, account, started.value);
  return { ok: true, value: { session: started.value, prepare: false } };
}

/** 도는 차례의 새 줄을 읽어 채팅에 붙인다. 오래(30분) 소식이 없으면 끝난 것으로. */
export async function pollAgent(cardId: string, account: string, now: number): Promise<AgentSession | null> {
  const session = await readSession(cardId, account);
  if (!session?.turn) return session;
  const turn = session.turn;
  let text: string | null = null;
  try {
    text = await agentRunner().read(session.name, turn.path, turn.offset, true);
  } catch (error) {
    console.error("[agent] read", error);
  }
  if (text === null) {
    if (now - turn.at < 30 * 60_000) return session;
    const stale = { ...session, turn: null, items: pushItems(session.items, [{ id: `${turn.id}-lost`, kind: "error" as const, text: "응답이 끊겼어요", at: now }]) };
    await writeSession(cardId, account, stale);
    return stale;
  }
  const { lines, next } = completeLines(text, turn.offset);
  if (lines.length === 0) return session;
  const parsed = parseStream(lines, turn.id, turn.lines, now);
  // 같은 줄을 두 요청이 동시에 읽어도 id가 같아 한 번만 붙는다.
  const latest = (await readSession(cardId, account)) ?? session;
  if (latest.turn?.id !== turn.id || latest.turn.offset > turn.offset) return latest;
  const updated: AgentSession = {
    ...latest,
    items: pushItems(latest.items, parsed.items),
    turn: parsed.finished ? null : { ...turn, offset: next, lines: turn.lines + lines.length },
    at: now,
  };
  await writeSession(cardId, account, updated);
  return updated;
}

export async function setSessionPr(cardId: string, account: string, pr: { number: number; url: string }): Promise<void> {
  const session = await readSession(cardId, account);
  if (session) await writeSession(cardId, account, { ...session, pr });
}

/** 연결 끊기: 이 카드의 작업 공간을 끄고 지운다(키는 남김 — 다른 카드에서 씀). all이면 키와 모든 작업 공간. */
export async function disconnectAgent(cardId: string, account: string, all: boolean): Promise<void> {
  const hashes = all ? ((await kvGetJson<string[]>(mineKey(account))) ?? []) : [sessionHash(cardId, account)];
  for (const hash of hashes) {
    const session = await kvGetJson<AgentSession>(sessionKey(hash));
    if (session) await agentRunner().stop(session.name);
  }
  await kvDelete(hashes.map(sessionKey));
  if (all) await kvDelete([credKey(account), mineKey(account)]);
  else {
    const mine = (await kvGetJson<string[]>(mineKey(account))) ?? [];
    await kvSetJson(mineKey(account), mine.filter((h) => !hashes.includes(h)));
  }
}

/** 계정을 지울 때(hooks.onAccountDelete). */
export async function forgetAgent(account: string): Promise<void> {
  await disconnectAgent("", account, true);
}

/** 화면에 보낼 모양(키·토큰은 꼬리만). */
export function sessionView(session: AgentSession | null, cred: AgentCred | null) {
  return {
    key: cred ? { kind: cred.kind, tail: cred.tail, github: Boolean(cred.github) } : null,
    session: session
      ? {
          repo: session.repo,
          branch: session.branch,
          state: session.state,
          error: session.error ? errorText(session.error) : "",
          running: Boolean(session.turn) || Boolean(session.pending),
          items: session.items.slice(-200),
          pr: session.pr,
        }
      : null,
  };
}
