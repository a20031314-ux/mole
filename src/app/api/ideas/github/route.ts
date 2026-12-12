import { NextRequest } from "next/server";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCard } from "@/lib/server/ideasStore";
import { applyGithubEvent, githubSignatureOk, readRoom } from "@/lib/server/roomStore";

export const dynamic = "force-dynamic";

/**
 * 프로젝트 방 GitHub 웹훅(`ideas` 모듈) — 방 멤버가 저장소 Settings → Webhooks에 넣는다:
 *   주소: https://<서버>/api/ideas/github?t=<가게>&card=<카드>   (방 "설정"에 그대로 보임)
 *   Content type: application/json, Secret: 방 "설정"의 비밀 값
 *   이벤트: Pull requests, Deployment statuses(배포 미리보기 — Vercel 등이 보냄),
 *           @claude 명령을 쓰면 Issues · Issue comments도(명령 이슈·에이전트 진행 댓글 → 명령 스레드)
 * 로그인 없음 — 서명(X-Hub-Signature-256)으로 확인. 방에 적은 저장소와 다른 저장소의 이벤트는 무시.
 * 처음 받은 이벤트(웹훅을 만들 때 오는 ping 포함)가 방 시작 단계 ② "저장소 연결"을 끝낸다.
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
  return Response.json(await applyGithubEvent(card.id, event, body));
}

export const { POST } = withTenant({ POST: handlePOST });
