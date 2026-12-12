import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCard } from "@/lib/server/ideasStore";
import { cardMembers } from "@/lib/ideas/rules";
import { cleanEntries, connectGithub, connectVercel, disconnect, keysView, saveKeys } from "@/lib/server/roomKeys";

export const dynamic = "force-dynamic";
// 저장소를 처음 훑을 때 파일을 수백 개 읽는다.
export const maxDuration = 60;

/**
 * 프로젝트 방 "만들기 › 키"(`ideas` 모듈, 카드 멤버만). 서버 동작은 lib/server/roomKeys.ts 머리 주석.
 *
 *   keys.get { id, force? }          → KeysView(키 줄·찾기 상태·Vercel·GitHub 연결 꼬리)   처음·새 커밋이면 저장소를 훑음. force = 다시 훑기(1분에 한 번)
 *   keys.summary { id }              → { summary }   체크리스트 한 줄용 — 저장해 둔 찾기 결과만(다시 훑지 않음)
 *   keys.connect.vercel { id, token, project?, team? }   Vercel 토큰(project를 비우면 이 저장소에 연결된 프로젝트를 찾음)
 *   keys.connect.github { id, token }                    Secrets 쓰기 권한이 있는 GitHub 토큰
 *   keys.disconnect { id, which: vercel|github }
 *   keys.save { id, entries[{ name, value, vercel, github }], redeploy } → { results, redeploy }   값은 저장하지 않고 바로 넣음
 * 값·토큰은 응답·로그에 다시 싣지 않는다(토큰은 꼬리 4자만).
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");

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
  const card = await readCard(str(body.id));
  if (!card) return bad(request, "NOT_FOUND", 404);
  if (!cardMembers(card).includes(me)) return bad(request, "NOT_MEMBER", 403);
  const action = str(body.action);
  const done = (result: { ok: true } | { ok: false; error: string }) => (result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, result.error === "TOKEN_REJECTED" || result.error === "PROJECT_NOT_FOUND" ? 400 : 409));

  if (action === "keys.get") return jsonWithCors(request, await keysView(card.id, { force: body.force === true }));
  if (action === "keys.summary") return jsonWithCors(request, { summary: (await keysView(card.id, { scan: false })).summary });
  if (action === "keys.connect.vercel") return done(await connectVercel(card.id, me, { token: body.token, project: body.project, team: body.team }));
  if (action === "keys.connect.github") return done(await connectGithub(card.id, me, { token: body.token }));
  if (action === "keys.disconnect") return done(await disconnect(card.id, body.which));
  if (action === "keys.save") {
    const entries = cleanEntries(body.entries);
    if (!entries.ok) return jsonWithCors(request, { error: entries.error, name: entries.name ?? "" }, { status: 400 });
    const saved = await saveKeys(card.id, me, entries.value, body.redeploy !== false);
    return saved.ok ? jsonWithCors(request, saved.value) : bad(request, saved.error, saved.error === "TOO_MANY" ? 429 : 409);
  }
  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
