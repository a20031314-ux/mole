import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson, kvZAdd, kvZRem, kvZRevRange } from "@community/core/server/kv.ts";
import { CLUB_POST_MAX, type ClubJoinMode, type ClubPost } from "../club/rules.ts";

/**
 * 동호회(가게 하나 = 동호회 하나) 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "club").
 *
 *   club:v1:members          회원(점수 = 가입 시각)
 *   club:v1:pending          가입 신청(점수 = 신청 시각) — 승인제일 때
 *   club:v1:posts            글 목록(점수 = 쓴 시각)
 *   club:v1:notices          공지 목록(점수 = 쓴 시각)
 *   club:v1:p:<글>           글 한 줄(ClubPost)
 *
 * 관리자(가게 owners)는 늘 회원으로 본다(가입하지 않아도). 가입 방식(바로 가입/승인제)은 가게 설정
 * settings.club.joinMode(운영자·관리자가 정함), 기본은 승인제.
 */

const MEMBERS = "club:v1:members";
const PENDING = "club:v1:pending";
const POSTS = "club:v1:posts";
const NOTICES = "club:v1:notices";
const postKey = (id: string) => `club:v1:p:${id}`;
/** 목록에 남기는 글 수(오래된 것부터 지움). */
const POSTS_KEEP = 500;

export type ClubRole = "owner" | "member" | "pending" | "none";

export async function clubRole(account: string, owners: string[]): Promise<ClubRole> {
  if (owners.includes(account)) return "owner";
  const [members, pending] = await Promise.all([kvZRevRange(MEMBERS, 0, -1), kvZRevRange(PENDING, 0, -1)]);
  if (members.some((row) => row.member === account)) return "member";
  if (pending.some((row) => row.member === account)) return "pending";
  return "none";
}

export async function clubMembers(): Promise<{ id: string; joinedAt: number }[]> {
  return (await kvZRevRange(MEMBERS, 0, -1)).map((row) => ({ id: row.member, joinedAt: row.score }));
}

export async function clubPending(): Promise<{ id: string; at: number }[]> {
  return (await kvZRevRange(PENDING, 0, -1)).map((row) => ({ id: row.member, at: row.score }));
}

/** 가입: 바로 가입이면 회원, 승인제면 신청. 이미 회원·신청 중이면 그대로. */
export async function joinClub(account: string, mode: ClubJoinMode, now = Date.now()): Promise<"member" | "pending"> {
  const role = await clubRole(account, []);
  if (role === "member" || role === "pending") return role;
  if (mode === "open") {
    await kvZAdd(MEMBERS, now, account);
    return "member";
  }
  await kvZAdd(PENDING, now, account);
  return "pending";
}

export async function decideJoin(target: string, approve: boolean, now = Date.now()): Promise<boolean> {
  const pending = await clubPending();
  if (!pending.some((row) => row.id === target)) return false;
  await kvZRem(PENDING, target);
  if (approve) await kvZAdd(MEMBERS, now, target);
  return true;
}

/** 탈퇴·내보내기·신청 취소. */
export async function leaveClub(account: string): Promise<void> {
  await kvZRem(MEMBERS, account);
  await kvZRem(PENDING, account);
}

const newPostId = () => randomBytes(8).toString("hex");

export async function writePost(input: { author: string; text: string; notice: boolean }, now = Date.now()): Promise<ClubPost> {
  const post: ClubPost = { id: newPostId(), author: input.author, text: input.text.slice(0, CLUB_POST_MAX), notice: input.notice, at: now };
  await kvSetJson(postKey(post.id), post);
  await kvZAdd(input.notice ? NOTICES : POSTS, now, post.id);
  if (!input.notice) {
    // 오래된 글은 목록과 함께 지운다.
    const old = await kvZRevRange(POSTS, POSTS_KEEP, -1);
    for (const row of old) {
      await kvZRem(POSTS, row.member);
      await kvDelete([postKey(row.member)]);
    }
  }
  return post;
}

export async function readPost(id: string): Promise<ClubPost | null> {
  return /^[0-9a-f]{16}$/.test(id) ? kvGetJson<ClubPost>(postKey(id)) : null;
}

/** 지우기: 쓴 사람이나 관리자만. */
export async function removePost(id: string, by: string, isOwner: boolean): Promise<boolean> {
  const post = await readPost(id);
  if (!post || (post.author !== by && !isOwner)) return false;
  await kvZRem(post.notice ? NOTICES : POSTS, id);
  await kvDelete([postKey(id)]);
  return true;
}

async function postsIn(listKey: string, limit: number): Promise<ClubPost[]> {
  const rows = await kvZRevRange(listKey, 0, limit - 1);
  const posts = await kvGetJsonMany<ClubPost>(rows.map((row) => postKey(row.member)));
  return posts.filter((post): post is ClubPost => post !== null);
}

export const readNotices = (limit = 5) => postsIn(NOTICES, limit);
export const readPosts = (limit = 50) => postsIn(POSTS, limit);

/** 계정 삭제(hooks.onAccountDelete, 가게마다): 회원·신청에서 빼고 그 사람 글을 지운다. */
export async function forgetClub(account: string): Promise<void> {
  await leaveClub(account);
  for (const listKey of [POSTS, NOTICES]) {
    for (const post of await postsIn(listKey, POSTS_KEEP)) {
      if (post.author === account) await removePost(post.id, account, false);
    }
  }
}
