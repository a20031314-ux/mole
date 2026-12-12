import { NextRequest, after } from "next/server";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { currentTenant, runWithTenant } from "@community/core/server/tenant.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCard } from "@/lib/server/ideasStore";
import { applyGithubEvent, githubSignatureOk, readRoom, refreshStructure } from "@/lib/server/roomStore";
import { runAutoSyncLater } from "@/lib/server/roomAutoLater";

export const dynamic = "force-dynamic";
// push 뒤 구조도 고치기(AI)를 응답 뒤에 돌리므로 넉넉히.
export const maxDuration = 300;

/**
 * 프로젝트 방 GitHub 웹훅(`ideas` 모듈) — 방 멤버가 저장소 Settings → Webhooks에 넣는다:
 *   주소: https://<서버>/api/ideas/github?t=<가게>&card=<카드>   (방 "설정"에 그대로 보임)
 *   Content type: application/json, Secret: 방 "설정"의 비밀 값
 *   이벤트: Pushes, Pull requests, Deployment statuses(배포 미리보기 — Vercel 등이 보냄),
 *           @claude 명령을 쓰면 Issues · Issue comments도(명령 이슈·에이전트 진행 댓글 → 명령 스레드)
 * 로그인 없음 — 서명(X-Hub-Signature-256)으로 확인. 방에 적은 저장소와 다른 저장소의 이벤트는 무시.
 * 처음 받은 이벤트(웹훅을 만들 때 오는 ping 포함)가 방 시작 단계 ② "저장소 연결"을 끝낸다.
 * 기본 브랜치 push(병합 포함) → 응답 뒤 구조도를 바뀐 만큼만 고침(자동 구조도 = roomAuto.runAutoSync,
 *   GitHub structure.json 주소 = 그 파일을 다시 가져옴).
 */
async function handlePOST(request: NextRequest) {
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const cardId = request.nextUrl.searchParams.get("card") ?? "";
  const payload = await request.text();
  const card = await readCard(cardId);
  if (!card) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  const room = await readRoom(card.id);
  if (!githubSignatureOk(room.secret, payload, request.headers.get("x-hub-signature-256"))) return Response.json({ error: "BAD_SIGNATURE" }, { status: 401 });
  const event = request.headers.get("x-github-event") ?? "";
  let body: unknown;
  try {
    body = JSON.parse(payload);
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const result = await applyGithubEvent(card.id, event, body);
  if (event === "push" && isDefaultBranchPush(body, room.repo)) {
    const head = String((body as { after?: unknown }).after ?? "");
    if (room.structureUrl === "auto") runAutoSyncLater(card.id, /^[0-9a-f]{40}$/.test(head) ? head : "");
    else if (room.structureUrl.startsWith("https://")) {
      const tenantId = currentTenant();
      after(() => runWithTenant(tenantId, () => refreshStructure(card.id, request.nextUrl.origin).catch(() => null)));
    }
    return Response.json({ applied: true });
  }
  return Response.json(result);
}

/** 방에 적은 저장소의 기본 브랜치에 올라온 push인가(브랜치 지움은 뺌). */
function isDefaultBranchPush(body: unknown, repo: string): boolean {
  const b = body as { ref?: string; deleted?: boolean; repository?: { full_name?: string; default_branch?: string } };
  if (!repo || b?.deleted || b?.repository?.full_name?.toLowerCase() !== repo.toLowerCase()) return false;
  return Boolean(b.repository.default_branch) && b.ref === `refs/heads/${b.repository.default_branch}`;
}

export const { POST } = withTenant({ POST: handlePOST });
