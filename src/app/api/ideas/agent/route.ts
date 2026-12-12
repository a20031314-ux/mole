import { after, NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCard } from "@/lib/server/ideasStore";
import { addTimeline, readRoom, setRepo } from "@/lib/server/roomStore";
import { cardMembers } from "@/lib/ideas/rules";
import { cleanGithubLogin } from "@/lib/ideas/room";
import { hostedRepoName, repoOk } from "@/lib/agent/chat";
import { agentSecretsReady } from "@/lib/server/agentSecrets";
import { agentRunner } from "@/lib/server/agentRunner";
import { canPush, createHostedRepo, hostingReady, isHosted, openPull, transferHostedRepo } from "@/lib/server/githubApp";
import {
  disconnectAgent,
  gitTokenFor,
  openSession,
  pollAgent,
  prepareSession,
  readCred,
  readSession,
  saveCred,
  sayToAgent,
  sessionView,
  setSessionPr,
  type AgentContext,
} from "@/lib/server/agentStore";

export const dynamic = "force-dynamic";
// 작업 공간 준비(저장소 받기·Claude Code 설치)를 응답 뒤(after)에 하므로 넉넉히.
export const maxDuration = 300;

/**
 * 에이전트 채팅(프로젝트 방 "에이전트" 칸, `ideas` 모듈 · 카드 멤버만). 규칙 lib/agent/chat.ts, 저장·진행 lib/server/agentStore.ts.
 *
 *   status { id }                                  → 연결 상태·저장소·채팅 줄
 *   connect { id, claude?, github?, mode, repo? }  연결: Claude 키(처음 한 번) + 저장소(mode hosted = mole이 맡아 만듦 · own = 내 GitHub 저장소 + 토큰)
 *                                                  → 작업 공간 준비(응답 뒤)
 *   say { id, text }                               채팅 한 줄 = Claude Code 한 차례
 *   poll { id }                                    도는 차례의 새 줄
 *   pr { id }                                      작업 브랜치 → 기본 브랜치 PR
 *   disconnect { id, all? }                        이 카드 작업 공간 끄기(all = 키까지 지움)
 *   transfer { id, to }                            mole이 맡은 저장소를 내 GitHub 계정으로 넘기기(카드 만든 사람)
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

function later(work: () => Promise<unknown>) {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await work();
      } catch (error) {
        console.error("[agent]", error);
      }
    }),
  );
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const me = auth.accountId;
  const now = Date.now();
  const action = str(body.action);
  const card = await readCard(str(body.id));
  if (!card) return bad(request, "NOT_FOUND", 404);
  if (!cardMembers(card).includes(me)) return bad(request, "NOT_MEMBER", 403);
  const room = await readRoom(card.id);
  const ctx: AgentContext = { title: card.title, problem: card.problem, model: room.setup.model };

  const view = async () => {
    const [session, cred] = await Promise.all([readSession(card.id, me), readCred(me)]);
    const fresh = await readRoom(card.id);
    return jsonWithCors(request, {
      ...sessionView(session, cred),
      repo: fresh.repo,
      hosted: isHosted(fresh.repo),
      hosting: hostingReady(),
      ready: agentRunner().ready() && agentSecretsReady(),
      canTransfer: card.creator === me && isHosted(fresh.repo),
    });
  };

  if (action === "status") return view();

  if (action === "connect") {
    if (!agentRunner().ready()) return bad(request, "RUNNER_OFF", 503);
    const saved = await saveCred(me, { claude: body.claude, github: body.github }, now);
    if (!saved.ok) return bad(request, saved.error, saved.error === "AGENT_KEYS_OFF" ? 503 : 400);
    let repo = room.repo;
    if (!repo) {
      if (body.mode === "own") {
        const wanted = str(body.repo).replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
        if (!repoOk(wanted)) return bad(request, "BAD_REPO");
        const set = await setRepo(card.id, wanted);
        if (!set.ok) return bad(request, set.error);
        repo = wanted;
      } else {
        if (!hostingReady()) return bad(request, "HOSTING_OFF", 503);
        const made = await createHostedRepo(hostedRepoName(card.title, card.id), card.problem || card.title);
        if (!made.ok) return bad(request, made.error === "HOSTING_OFF" ? "HOSTING_OFF" : "REPO_CREATE_FAILED", 502);
        const set = await setRepo(card.id, made.value);
        if (!set.ok) return bad(request, set.error);
        repo = made.value;
        await addTimeline(card.id, { kind: "note", text: "저장소 만듦", account: me, at: now });
      }
    }
    if (!isHosted(repo)) {
      const token = await gitTokenFor(repo, saved.value);
      if (!token) return bad(request, "NEED_GITHUB_TOKEN");
      if (!(await canPush(token, repo))) return bad(request, "NO_GITHUB_ACCESS", 403);
    }
    await openSession(card.id, me, repo, now);
    later(() => prepareSession(card.id, me, ctx, Date.now()));
    return view();
  }

  if (action === "say") {
    const result = await sayToAgent(card.id, me, body.text, ctx, now);
    if (!result.ok) return bad(request, result.error, result.error === "AGENT_BUSY" || result.error === "TOO_MANY_TURNS" ? 429 : 400);
    if (result.value.prepare) later(() => prepareSession(card.id, me, ctx, Date.now()));
    return view();
  }

  if (action === "poll") {
    await pollAgent(card.id, me, now);
    return view();
  }

  if (action === "pr") {
    const session = await readSession(card.id, me);
    if (!session) return bad(request, "NOT_CONNECTED");
    const token = await gitTokenFor(session.repo, await readCred(me));
    if (!token) return bad(request, "NO_GITHUB_ACCESS", 403);
    const asked = session.items.filter((i) => i.kind === "user").slice(-5).map((i) => `- ${i.text.split("\n")[0].slice(0, 120)}`);
    const pr = await openPull(token, session.repo, session.branch, `에이전트 작업 · ${card.title}`.slice(0, 120), ["에이전트 채팅에서 요청한 것:", ...asked].join("\n"));
    if (!pr.ok) return bad(request, pr.status === 422 ? "NOTHING_TO_PR" : "PR_FAILED", pr.status === 422 ? 409 : 502);
    await setSessionPr(card.id, me, pr.value);
    await addTimeline(card.id, { kind: "note", text: `에이전트 PR #${pr.value.number}`, account: me, at: now });
    return view();
  }

  if (action === "disconnect") {
    await disconnectAgent(card.id, me, body.all === true);
    return view();
  }

  if (action === "transfer") {
    if (card.creator !== me) return bad(request, "NOT_OWNER", 403);
    if (!isHosted(room.repo)) return bad(request, "NOT_HOSTED");
    const login = cleanGithubLogin(body.to);
    if (!login.ok || !login.value) return bad(request, "BAD_LOGIN");
    const moved = await transferHostedRepo(room.repo, login.value);
    if (!moved.ok) return bad(request, "TRANSFER_FAILED", 502);
    await addTimeline(card.id, { kind: "note", text: `저장소 넘기기 요청 → ${login.value}`, account: me, at: now });
    return jsonWithCors(request, { ok: true, to: `${login.value}/${room.repo.split("/")[1]}` });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
