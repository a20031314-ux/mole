import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { findAccountId } from "@community/core/server/accountStore.ts";
import { blockedEitherWay, readBlocked } from "@community/core/server/socialStore.ts";
import { suspendedResponse } from "@community/core/server/suspension.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { leaderIds } from "@community/core/server/staffStore.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant, updateTenant } from "@community/core/server/tenantStore.ts";
import { countUsage } from "@community/core/server/usageStore.ts";
import { photoPath } from "@/lib/dating/photoPath";
import { personCards } from "@/lib/server/datingCards";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { notifyLater } from "@/lib/server/notify";
import { cleanPostText, isJoinMode, type ClubHome, type ClubJoinMode, type ClubPerson, type ClubPost, type ClubPostView } from "@/lib/club/rules";
import { labelAgents, onHumanPost } from "@/lib/server/agents";
import { runAgentsLater } from "@/lib/server/agentsLater";
import { clubMembers, clubPending, clubRole, decideJoin, joinClub, leaveClub, readNotices, readPosts, removePost, writePost } from "@/lib/server/clubStore";
import { INDUSTRIES } from "@/lib/industry";
import { currentTenantConfig } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";

/**
 * 동호회 — 가게 하나가 동호회 하나. 로그인 + 데이팅 프로필(이름·사진에 씀)이 있어야 한다.
 *
 *   home                         → ClubHome   (공지는 누구나, 글·가입 신청은 회원·관리자에게만)
 *   join / leave                 → { role }
 *   post { text, notice? }       → { post }   (공지는 관리자만, 공지는 회원에게 알림. 업종이 board=false면 글쓰기도 관리자만)
 *   remove { id }                → { ok }     (쓴 사람·관리자)
 *   members                      → { members: ClubPerson[] }   (회원·관리자)
 *   approve / reject / kick { target }   (관리자, 승인하면 그 사람에게 알림. 가입 신청은 관리자에게 알림)
 *   mode { joinMode }            (관리자) 바로 가입 open / 승인제 approval
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const WRITES = ["join", "post"];

async function people(ids: string[], owners: string[], joinedAt: Map<string, number>): Promise<ClubPerson[]> {
  const cards = await personCards(ids);
  return cards.map((card) => ({
    id: card.id,
    name: card.nickname,
    photo: card.photos[0] ? photoPath(card.id, card.photos[0]) : null,
    role: owners.includes(card.id) ? "owner" : "member",
    joinedAt: joinedAt.get(card.id) ?? 0,
  }));
}

async function views(posts: ClubPost[], me: string): Promise<ClubPostView[]> {
  const blocked = new Set(await readBlocked(me));
  const shown = posts.filter((post) => !blocked.has(post.author));
  const cards = await personCards([...new Set(shown.map((post) => post.author))]);
  const byId = new Map(cards.map((card) => [card.id, card]));
  // 데모 가상 사용자(agents 모듈)는 이름 뒤에 (가상).
  const names = await labelAgents(new Map(shown.map((post) => [post.author, byId.get(post.author)?.nickname || "알 수 없음"])));
  return shown.map((post) => {
    const card = byId.get(post.author);
    return {
      ...post,
      name: names.get(post.author) ?? "알 수 없음",
      photo: card?.photos[0] ? photoPath(card.id, card.photos[0]) : null,
      mine: post.author === me,
    };
  });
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
  const off = await moduleOffResponse(request, "club");
  if (off) return off;
  const me = auth.accountId;
  const action = typeof body.action === "string" ? body.action : "";
  if (WRITES.includes(action)) {
    const stop = await suspendedResponse(request, me);
    if (stop) return stop;
  }

  const tenantId = currentTenant();
  const tenant = await readTenant(tenantId);
  // 운영진 = 관리자 + 매니저(공지·가입 승인·내보내기).
  const owners = await leaderIds(tenant);
  const joinMode: ClubJoinMode = isJoinMode(tenant?.settings.club?.joinMode) ? (tenant!.settings.club!.joinMode as ClubJoinMode) : "approval";
  const role = await clubRole(me, owners);
  const isOwner = role === "owner";
  const inside = role === "owner" || role === "member";

  if (action === "home") {
    const members = await clubMembers();
    const memberCount = new Set([...owners, ...members.map((m) => m.id)]).size;
    const home: ClubHome = {
      role,
      joinMode,
      memberCount,
      notices: await views(await readNotices(), me),
      posts: inside ? await views(await readPosts(), me) : [],
      pending: [],
    };
    if (isOwner) {
      const pending = await clubPending();
      home.pending = await people(pending.map((p) => p.id), owners, new Map(pending.map((p) => [p.id, p.at])));
    }
    return jsonWithCors(request, home);
  }

  if (action === "join") {
    if (inside) return jsonWithCors(request, { role });
    const next = await joinClub(me, joinMode);
    if (next === "pending") notifyLater(owners, { body: "가입 신청이 왔어요", tag: "club-pending" });
    return jsonWithCors(request, { role: next });
  }

  if (action === "leave") {
    if (isOwner) return bad(request, "IS_OWNER", 409);
    await leaveClub(me);
    return jsonWithCors(request, { role: "none" });
  }

  // 가상 사용자(agents 모듈, 데모 가게만): 응답 뒤 때가 된 대본·반응 처리.
  runAgentsLater();

  if (!inside) return bad(request, "NOT_MEMBER", 403);

  if (action === "post") {
    const text = cleanPostText(body.text);
    if (!text) return bad(request, "NO_TEXT");
    const notice = body.notice === true;
    if (notice && !isOwner) return bad(request, "NOT_OWNER", 403);
    // 학원·체대입시·헬스장은 관리자 공지만(회원 게시판 없음, lib/industry.ts board).
    if (!isOwner && !INDUSTRIES[(await currentTenantConfig()).kind].board) return bad(request, "NOT_OWNER", 403);
    const post = await writePost({ author: me, text, notice });
    await countUsage({ post: 1 });
    if (!notice) await onHumanPost("club", { id: post.id, author: me, text, tags: [] }).catch((error) => console.error("[agents]", error));
    if (notice) {
      const members = await clubMembers();
      notifyLater([...owners, ...members.map((m) => m.id)], { body: `공지 · ${text.slice(0, 120)}`, tag: "club-notice" }, me);
    }
    return jsonWithCors(request, { post: (await views([post], me))[0] });
  }

  if (action === "remove") {
    const id = typeof body.id === "string" ? body.id : "";
    return (await removePost(id, me, isOwner)) ? jsonWithCors(request, { ok: true }) : bad(request, "NOT_FOUND", 404);
  }

  if (action === "members") {
    const members = await clubMembers();
    const joinedAt = new Map(members.map((m) => [m.id, m.joinedAt]));
    const ids = [...new Set([...owners, ...members.map((m) => m.id)])];
    const visible: string[] = [];
    for (const id of ids) if (id === me || !(await blockedEitherWay(me, id))) visible.push(id);
    return jsonWithCors(request, { members: await people(visible, owners, joinedAt) });
  }

  if (!isOwner) return bad(request, "NOT_OWNER", 403);

  if (action === "approve" || action === "reject") {
    const target = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!target) return bad(request, "NOT_FOUND", 404);
    if (!(await decideJoin(target, action === "approve"))) return bad(request, "NOT_FOUND", 404);
    if (action === "approve") notifyLater([target], { body: "가입이 승인됐어요", tag: "club-join" });
    return jsonWithCors(request, { ok: true });
  }

  if (action === "kick") {
    const target = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!target) return bad(request, "NOT_FOUND", 404);
    if (owners.includes(target)) return bad(request, "IS_OWNER", 409);
    await leaveClub(target);
    return jsonWithCors(request, { ok: true });
  }

  if (action === "mode") {
    if (!isJoinMode(body.joinMode)) return bad(request, "BAD_MODE");
    await updateTenant(tenantId, { settings: { club: { joinMode: body.joinMode } } });
    return jsonWithCors(request, { joinMode: body.joinMode });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
