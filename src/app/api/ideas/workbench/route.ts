import { after, NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { cardMembers } from "@/lib/ideas/rules";
import { readCard } from "@/lib/server/ideasStore";
import { readSpace } from "@/lib/server/spaceStore";
import { workflowOf } from "@/lib/ideas/space";
import { summarize, type Thread } from "@/lib/ideas/workbench";
import { coordinatorSay, namesOf, runnerOf, settleAll, settleOne, statusOf, turnRunner, type Later } from "@/lib/server/workbench";
import { countTurn, createThread, decideThread, endThread, markSeen, readCoord, readThread, startTurn } from "@/lib/server/workbenchStore";

export const dynamic = "force-dynamic";
// Claude Code 차례를 보낼 때 작업 공간을 깨우므로 넉넉히(방 에이전트 API와 같게).
export const maxDuration = 300;

/**
 * 에이전트 작업 공간 엔진 API — POST /api/ideas/workbench { action, id(카드), … }. 모든 작업 공간 블록이 이것 하나만 쓴다.
 * 규칙 lib/ideas/workbench.ts, 저장 lib/server/workbenchStore.ts, 실행기·코디네이터·상태창 lib/server/workbench.ts.
 * 일하는 방식(역할·묻기·저절로 스레드)은 공간 문서에 있다(/api/ideas/space save — 판 기록·되돌리기·템플릿).
 *
 * 멤버만:
 *   get                          → { threads[요약], coord[], workflow, status, runner, me }  (지난 차례 마무리, 나를 "참여"로)
 *   thread { thread }            → { thread }  차례 줄·결과물 전부
 *   coord.say { text }           코디네이터에게 — 일이면 스레드로 나눠 첫 차례를 건다 → { coord, threads }
 *   thread.new { title, role }   손으로 스레드 → { thread }
 *   thread.say { thread, text }  차례 걸기(작업 중) → { thread }  하루 200번(카드)
 *   thread.decide { thread, yes } "확인 필요"에 답 → { thread }
 *   thread.close { thread }      끝냄
 * 로그인한 누구나:
 *   status { ids[] }             → { status: { 카드: 상태창 } }  카드 목록 줄(작업 중·회의 중·참여 n·구경 n, 20개까지)
 *   seen { id, named }           공개 화면을 보는 중(구경) — named면 이름을 보임
 * 실행기(차례마다): 기본은 API — ANTHROPIC_API_KEY로 AI("ai"), 없으면 연습 답("mock" — 화면에 "연습 실행기").
 *   코드를 바꾸는 일(needsCode)이고 말한 사람이 방 "에이전트"에 연결돼 있을 때만 Claude Code("claude") — 그 사람 작업 공간에
 *   차례를 보내고("Claude Code로 넘김" 줄), 읽을 때 새 줄을 받아 끝나면 답·작업 브랜치를 붙인다.
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const later: Later = (work) => {
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await work();
      } catch (error) {
        console.error("[workbench]", error);
      }
    }),
  );
};
const statusCode = (e: string) => (e === "NOT_FOUND" ? 404 : e === "THREAD_BUSY" || e === "NOT_ASKING" ? 409 : e === "TURN_LIMIT" ? 429 : 400);

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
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

  if (action === "status") {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(str).filter(Boolean).slice(0, 20);
    const out: Record<string, Awaited<ReturnType<typeof statusOf>>> = {};
    for (const id of ids) {
      const card = await readCard(id);
      if (card) out[id] = await statusOf(card, now);
    }
    return jsonWithCors(request, { status: out });
  }

  const card = await readCard(str(body.id));
  if (!card) return bad(request, "NOT_FOUND", 404);
  const isMember = cardMembers(card).includes(me);

  if (action === "seen") {
    if (!isMember) await markSeen(card.id, me, "viewer", body.named === true, now);
    return jsonWithCors(request, { ok: true });
  }
  if (!isMember) return bad(request, "NOT_MEMBER", 403);

  const fail = (e: string) => bad(request, e, statusCode(e));
  const view = (t: Thread) => ({ ...t, pending: t.pending ? { due: t.pending.due } : null });
  const begin = async (threadId: string, text: string) => {
    if (!(await countTurn(card.id, now))) return { ok: false as const, error: "TURN_LIMIT" };
    const t = await readThread(card.id, threadId);
    const runner = await turnRunner(card.id, me, t?.title ?? "", text);
    const started = await startTurn(card.id, threadId, me, text, now, runner, runner === "claude" ? me : undefined);
    // Claude Code 차례는 바로 보낸다(읽을 때까지 기다리지 않게).
    if (started.ok && runner === "claude") return { ok: true as const, value: await settleOne(card, started.value, now, later) };
    return started;
  };

  if (action === "get") {
    const space = await readSpace(card.id);
    await markSeen(card.id, me, "member", true, now);
    const runner = await runnerOf(card.id, me);
    const [threads, coord, status] = await Promise.all([settleAll(card, space, now, later), readCoord(card.id), statusOf(card, now, runner)]);
    const names = await namesOf([me, ...threads.map((t) => t.by), ...coord.map((c) => c.by).filter(Boolean)]);
    return jsonWithCors(request, {
      threads: threads.map(summarize),
      coord: coord.map((c) => ({ ...c, name: c.who === "coord" ? "코디네이터" : (names.get(c.by) ?? "") })),
      workflow: workflowOf(space),
      status,
      runner,
      me,
      names: Object.fromEntries(names),
    });
  }

  if (action === "thread") {
    const t = await readThread(card.id, str(body.thread));
    if (!t) return fail("NOT_FOUND");
    const settled = await settleOne(card, t, now, later);
    const names = await namesOf(settled.items.filter((x) => x.who !== "agent").map((x) => x.by).filter(Boolean));
    return jsonWithCors(request, { thread: view(settled), names: Object.fromEntries(names) });
  }

  if (action === "coord.say") {
    const text = str(body.text).trim().slice(0, 2000);
    if (!text) return fail("EMPTY_TEXT");
    const made: string[] = [];
    const coord = await coordinatorSay(card, me, text, now, async (id, task) => {
      made.push(id);
      await begin(id, task);
    });
    return jsonWithCors(request, { coord, threads: made });
  }

  if (action === "thread.new") {
    const workflow = workflowOf(await readSpace(card.id));
    const role = workflow.roles.some((r) => r.id === str(body.role)) ? str(body.role) : (workflow.roles[0]?.id ?? "dev");
    const made = await createThread(card.id, { title: body.title, role, by: me, now });
    return made.ok ? jsonWithCors(request, { thread: view(made.value) }) : fail(made.error);
  }

  if (action === "thread.say") {
    const r = await begin(str(body.thread), body.text as string);
    return r.ok ? jsonWithCors(request, { thread: view(r.value) }) : fail(r.error);
  }

  if (action === "thread.decide") {
    const r = await decideThread(card.id, str(body.thread), body.yes === true, me, now);
    return r.ok ? jsonWithCors(request, { thread: view(r.value) }) : fail(r.error);
  }

  if (action === "thread.close") {
    const r = await endThread(card.id, str(body.thread), me, now);
    return r.ok ? jsonWithCors(request, { thread: view(r.value) }) : fail(r.error);
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
