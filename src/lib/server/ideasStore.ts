import { randomBytes } from "node:crypto";
import {
  kvDelete,
  kvGetJson,
  kvGetJsonMany,
  kvGetNumbers,
  kvIncrBy,
  kvSetJson,
  kvZAdd,
  kvZRem,
  kvZRevRange,
} from "@community/core/server/kv.ts";
import { ymdOf } from "../book/rules.ts";
import {
  addReport,
  cardStatusAt,
  cleanCardInput,
  cleanCardLook,
  isLookImage,
  cleanPostInput,
  cleanSkill,
  emptyReacts,
  IDEAS_LIMITS,
  joinCard,
  leaveCard,
  matchTargets,
  toggleReact,
  weekKeyOf,
  type Clean,
  type IdeaCard,
  type IdeaComment,
  type IdeaPost,
  type PostKind,
  type ReactKind,
  type SkillProfile,
} from "../ideas/rules.ts";

/**
 * 아이디어·사람 찾기 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "ideas").
 *
 *   ideas:v1:p:<글>                 글 하나(반응·신고·숨김·시작한 카드 포함)
 *   ideas:v1:posts                  모든 글(점수 = 쓴 시각)
 *   ideas:v1:c:<글>                 댓글·응답[]
 *   ideas:v1:skill:<계정>           기술 프로필(태그·여유 있음·알림 받기)
 *   ideas:v1:skills                 기술 프로필이 있는 계정(점수 = 고친 시각)
 *   ideas:v1:block:<계정>           내가 차단한 계정[]
 *   ideas:v1:day:<계정>:<YYYYMMDD>  그날 쓴 글 수(이틀 뒤 사라짐)
 *   ideas:v1:wk:<계정>:<주>         그 주에 받은 사람 찾기 알림 수(8일 뒤 사라짐)
 *   ideas:v1:card:<카드>            카드(프로젝트 만들어볼게요) 하나 — 모양(look)도 여기
 *   ideas:v1:look:<카드>:<버전>     카드 그림 { image: data URL }(바꾸면 옛 버전은 지움)
 *   ideas:v1:cards                  모든 카드(점수 = 만든 시각)
 *   ideas:v1:mycards:<계정>         내가 만들었거나 들어간 카드(점수 = 들어간 시각)
 */

const POSTS = "ideas:v1:posts";
const SKILLS = "ideas:v1:skills";
const CARDS = "ideas:v1:cards";
const postKey = (id: string) => `ideas:v1:p:${id}`;
const commentsKey = (id: string) => `ideas:v1:c:${id}`;
const skillKey = (account: string) => `ideas:v1:skill:${account}`;
const blockKey = (account: string) => `ideas:v1:block:${account}`;
const dayKey = (account: string, ymd: string) => `ideas:v1:day:${account}:${ymd}`;
const weekKey = (account: string, week: string) => `ideas:v1:wk:${account}:${week}`;
const cardKey = (id: string) => `ideas:v1:card:${id}`;
const lookImageKey = (card: string, version: string) => `ideas:v1:look:${card}:${version}`;
const myCardsKey = (account: string) => `ideas:v1:mycards:${account}`;
const newId = () => randomBytes(8).toString("hex");
const DAY = 86_400_000;

// ── 글 ──

export async function readPost(id: string): Promise<IdeaPost | null> {
  if (!id) return null;
  const post = await kvGetJson<IdeaPost>(postKey(id));
  return post ? { ...post, reacts: { ...emptyReacts(), ...post.reacts } } : null;
}

const writePost = (post: IdeaPost) => kvSetJson(postKey(post.id), post);

/** 최근 글 200개 중에서 거른다. 숨긴 글은 관리자만(withHidden). */
export async function listPosts(filter: { kind?: PostKind; tag?: string; blocked?: string[]; withHidden?: boolean } = {}): Promise<IdeaPost[]> {
  const ids = (await kvZRevRange(POSTS, 0, 199)).map((row) => row.member);
  const posts = (await kvGetJsonMany<IdeaPost>(ids.map(postKey))).filter((p): p is IdeaPost => p !== null);
  const blocked = new Set(filter.blocked ?? []);
  return posts
    .map((p) => ({ ...p, reacts: { ...emptyReacts(), ...p.reacts } }))
    .filter((p) => (filter.withHidden || !p.hidden) && !blocked.has(p.author))
    .filter((p) => !filter.kind || p.kind === filter.kind)
    .filter((p) => !filter.tag || p.tags.includes(filter.tag));
}

export async function createPost(author: string, input: Record<string, unknown>, now = Date.now()): Promise<Clean<IdeaPost>> {
  const cleaned = cleanPostInput(input);
  if (!cleaned.ok) return cleaned;
  const count = await kvIncrBy(dayKey(author, ymdOf(now)), 1, 2 * 86_400);
  if (count > IDEAS_LIMITS.postsPerDay) return { ok: false, error: "TOO_MANY_POSTS" };
  const post: IdeaPost = {
    id: newId(),
    ...cleaned.value,
    author,
    at: now,
    reacts: emptyReacts(),
    comments: 0,
    answers: 0,
    firstAnswerMs: null,
    notified: 0,
    reports: [],
    hidden: false,
    cards: [],
  };
  await writePost(post);
  await kvZAdd(POSTS, now, post.id);
  return { ok: true, value: post };
}

export async function reactPost(id: string, kind: ReactKind, account: string): Promise<Clean<IdeaPost>> {
  const post = await readPost(id);
  if (!post || post.hidden) return { ok: false, error: "NOT_FOUND" };
  const next = toggleReact(post, kind, account);
  await writePost(next);
  return { ok: true, value: next };
}

export async function reportPost(id: string, account: string): Promise<Clean<IdeaPost>> {
  const post = await readPost(id);
  if (!post) return { ok: false, error: "NOT_FOUND" };
  if (post.author === account) return { ok: false, error: "OWN_POST" };
  const next = addReport(post, account);
  await writePost(next);
  return { ok: true, value: next };
}

/** 관리자: 숨기기·다시 보이기. 다시 보이면 신고도 비운다. */
export async function setHidden(id: string, hidden: boolean): Promise<Clean<IdeaPost>> {
  const post = await readPost(id);
  if (!post) return { ok: false, error: "NOT_FOUND" };
  const next = { ...post, hidden, reports: hidden ? post.reports : [] };
  await writePost(next);
  return { ok: true, value: next };
}

/** 글쓴이나 관리자가 지움. 댓글도 같이. 시작한 카드는 남는다. */
export async function removePost(id: string): Promise<void> {
  await kvDelete([postKey(id), commentsKey(id)]);
  await kvZRem(POSTS, id);
}

// ── 댓글·응답 ──

export async function listComments(id: string): Promise<IdeaComment[]> {
  return (await kvGetJson<IdeaComment[]>(commentsKey(id))) ?? [];
}

/**
 * 댓글(note) 또는 가능해요 응답(can — 사람 찾기 글만, 한 사람 한 번). 첫 응답이면 걸린 시간을 남긴다.
 * replyTo = 답글(한 단계: 답글에 단 답글은 그 원댓글 밑으로 모은다). 답글은 가능해요가 될 수 없다.
 */
export async function addComment(id: string, account: string, input: { text: unknown; can: unknown; replyTo?: unknown }, now = Date.now()): Promise<Clean<{ post: IdeaPost; comment: IdeaComment; firstAnswer: boolean; parent: IdeaComment | null }>> {
  const post = await readPost(id);
  if (!post || post.hidden) return { ok: false, error: "NOT_FOUND" };
  const can = input.can === true;
  if (can && post.kind !== "call") return { ok: false, error: "NOT_CALL" };
  if (can && post.author === account) return { ok: false, error: "OWN_POST" };
  const text = typeof input.text === "string" ? input.text.trim().slice(0, IDEAS_LIMITS.comment) : "";
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  const comments = await listComments(id);
  if (can && comments.some((c) => c.kind === "can" && c.author === account)) return { ok: false, error: "ALREADY_ANSWERED" };
  let parent: IdeaComment | null = null;
  if (typeof input.replyTo === "string" && input.replyTo) {
    const target = comments.find((c) => c.id === input.replyTo);
    if (!target) return { ok: false, error: "NOT_FOUND" };
    parent = target.replyTo ? (comments.find((c) => c.id === target.replyTo) ?? target) : target;
  }
  if (parent && can) return { ok: false, error: "NOT_CALL" };
  const comment: IdeaComment = { id: newId(), author: account, text, kind: can ? "can" : "note", at: now, ...(parent ? { replyTo: parent.id } : {}) };
  await kvSetJson(commentsKey(id), [...comments, comment].slice(-300));
  const firstAnswer = can && post.answers === 0;
  const next: IdeaPost = {
    ...post,
    comments: post.comments + 1,
    answers: post.answers + (can ? 1 : 0),
    firstAnswerMs: firstAnswer ? now - post.at : post.firstAnswerMs,
  };
  await writePost(next);
  return { ok: true, value: { post: next, comment, firstAnswer, parent } };
}

// ── 차단 ──

export async function readBlocks(account: string): Promise<string[]> {
  return (await kvGetJson<string[]>(blockKey(account))) ?? [];
}

export async function setBlock(account: string, target: string, on: boolean): Promise<string[]> {
  const current = await readBlocks(account);
  const next = on ? [...new Set([...current, target])].filter((id) => id !== account) : current.filter((id) => id !== target);
  await kvSetJson(blockKey(account), next);
  return next;
}

// ── 기술 프로필·알림 ──

export async function readSkill(account: string): Promise<SkillProfile | null> {
  return kvGetJson<SkillProfile>(skillKey(account));
}

export async function saveSkill(account: string, input: Record<string, unknown>, now = Date.now()): Promise<SkillProfile> {
  const skill = cleanSkill(input, now);
  await kvSetJson(skillKey(account), skill);
  if (skill.tags.length > 0) await kvZAdd(SKILLS, now, account);
  else await kvZRem(SKILLS, account);
  return skill;
}

/**
 * 사람 찾기 글을 맞는 사람에게 보낸다: 알림 대상 계정을 고르고, 각자의 이번 주 수를 올리고, 글에 보낸 수를 적는다.
 * 실제 알림은 부르는 쪽(route)이 notifyLater로.
 */
export async function pickCallTargets(post: IdeaPost, now = Date.now()): Promise<string[]> {
  if (post.kind !== "call") return [];
  const accounts = (await kvZRevRange(SKILLS, 0, 1999)).map((row) => row.member);
  if (accounts.length === 0) return [];
  const week = weekKeyOf(now);
  const [skills, counts] = await Promise.all([kvGetJsonMany<SkillProfile>(accounts.map(skillKey)), kvGetNumbers(accounts.map((a) => weekKey(a, week)))]);
  const rows = accounts.flatMap((account, i) => (skills[i] ? [{ account, skill: skills[i]!, weekCount: counts[i] ?? 0 }] : []));
  // 글쓴이를 차단한 사람에게는 보내지 않는다.
  const blocks = await kvGetJsonMany<string[]>(rows.map((r) => blockKey(r.account)));
  const blockedAuthor = new Set(rows.filter((_, i) => (blocks[i] ?? []).includes(post.author)).map((r) => r.account));
  const targets = matchTargets(post, rows, (account) => blockedAuthor.has(account));
  await Promise.all(targets.map((account) => kvIncrBy(weekKey(account, week), 1, 8 * 86_400)));
  const fresh = await readPost(post.id);
  if (fresh) await writePost({ ...fresh, notified: fresh.notified + targets.length });
  return targets;
}

// ── 카드(프로젝트 만들어볼게요) ──

export async function readCard(id: string): Promise<IdeaCard | null> {
  return id ? kvGetJson<IdeaCard>(cardKey(id)) : null;
}

const writeCard = (card: IdeaCard) => kvSetJson(cardKey(card.id), card);

/** 여러 카드(없는 건 null, 순서 그대로). */
export async function readCards(ids: string[]): Promise<(IdeaCard | null)[]> {
  return kvGetJsonMany<IdeaCard>(ids.map(cardKey));
}

export async function listCards(): Promise<IdeaCard[]> {
  const ids = (await kvZRevRange(CARDS, 0, 99)).map((row) => row.member);
  return (await kvGetJsonMany<IdeaCard>(ids.map(cardKey))).filter((c): c is IdeaCard => c !== null);
}

/** 내가 모집 중 카드에 몇 개 들어가 있나(동시 상한). */
async function formingCount(account: string, now: number, except?: string): Promise<number> {
  const ids = (await kvZRevRange(myCardsKey(account), 0, 49)).map((row) => row.member).filter((id) => id !== except);
  const cards = (await kvGetJsonMany<IdeaCard>(ids.map(cardKey))).filter((c): c is IdeaCard => c !== null);
  return cards.filter((c) => cardStatusAt(c, now) === "forming" && c.roles.some((r) => r.members.includes(account))).length;
}

/** 카드 만들기. 만든 사람은 joinAs번째 역할(기본 첫 역할)에 들어간다. 글에서 시작하면 글에 카드 id를 남긴다. */
export async function createCard(creator: string, input: Record<string, unknown>, now = Date.now()): Promise<Clean<IdeaCard>> {
  const cleaned = cleanCardInput(input);
  if (!cleaned.ok) return cleaned;
  if ((await formingCount(creator, now)) >= IDEAS_LIMITS.joinedCards) return { ok: false, error: "TOO_MANY_CARDS" };
  const postId = typeof input.postId === "string" && input.postId ? input.postId : null;
  const post = postId ? await readPost(postId) : null;
  if (postId && (!post || post.hidden)) return { ok: false, error: "NOT_FOUND" };
  const joinAs = Number.isInteger(input.joinAs) ? Math.min(Math.max(Number(input.joinAs), 0), cleaned.value.roles.length - 1) : 0;
  const card: IdeaCard = {
    id: newId(),
    postId,
    creator,
    title: cleaned.value.title,
    problem: cleaned.value.problem,
    roles: cleaned.value.roles.map((r, i) => ({ id: newId(), name: r.name, need: r.need, members: i === joinAs ? [creator] : [] })),
    status: "forming",
    at: now,
    until: now + IDEAS_LIMITS.cardDays * DAY,
  };
  if (card.roles.every((r) => r.members.length >= r.need)) card.status = "started";
  await writeCard(card);
  await kvZAdd(CARDS, now, card.id);
  await kvZAdd(myCardsKey(creator), now, card.id);
  if (post) await writePost({ ...post, cards: [...post.cards, card.id] });
  return { ok: true, value: card };
}

/**
 * 카드 모양 저장(만든 사람만 — 부르는 쪽이 확인). image: data URL이면 새 그림(버전 새로), ""이면 그림 지움, 없으면 그대로.
 */
export async function setCardLook(id: string, input: Record<string, unknown>): Promise<Clean<IdeaCard>> {
  const card = await readCard(id);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  const old = card.look?.image ?? "";
  let image = old;
  if (input.image === "") image = "";
  else if (input.image !== undefined) {
    if (!isLookImage(input.image)) return { ok: false, error: "BAD_IMAGE" };
    image = randomBytes(6).toString("hex");
    await kvSetJson(lookImageKey(id, image), { image: input.image });
  }
  const look = cleanCardLook(input, image);
  if (!look.ok) return look;
  if (old && old !== image) await kvDelete([lookImageKey(id, old)]);
  const next = { ...card, look: look.value };
  await writeCard(next);
  return { ok: true, value: next };
}

/** 카드 그림(data URL). 버전이 지금 카드 것이 아니어도 남아 있으면 준다(캐시된 주소). */
export async function readLookImage(id: string, version: string): Promise<string | null> {
  if (!/^[0-9a-f]{12}$/.test(version)) return null;
  return (await kvGetJson<{ image: string }>(lookImageKey(id, version)))?.image ?? null;
}

export async function joinCardSeat(id: string, roleId: string, account: string, now = Date.now()): Promise<Clean<{ card: IdeaCard; started: boolean }>> {
  const card = await readCard(id);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  const already = card.roles.some((r) => r.members.includes(account));
  if (!already && (await formingCount(account, now, id)) >= IDEAS_LIMITS.joinedCards) return { ok: false, error: "TOO_MANY_CARDS" };
  const joined = joinCard(card, roleId, account, now);
  if (!joined.ok) return joined;
  await writeCard(joined.value);
  await kvZAdd(myCardsKey(account), now, id);
  return { ok: true, value: { card: joined.value, started: card.status !== "started" && joined.value.status === "started" } };
}

export async function leaveCardSeat(id: string, account: string, now = Date.now()): Promise<Clean<IdeaCard>> {
  const card = await readCard(id);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  const left = leaveCard(card, account, now);
  if (!left.ok) return left;
  await writeCard(left.value);
  await kvZRem(myCardsKey(account), id);
  return left;
}

/** 그 사람이 만들었거나 들어간 카드(최근 들어간 순, 30개) — 프로필 "참여 프로젝트". */
export async function listCardsOf(account: string): Promise<IdeaCard[]> {
  const ids = (await kvZRevRange(myCardsKey(account), 0, 29)).map((row) => row.member);
  return (await readCards(ids)).filter((c): c is IdeaCard => Boolean(c));
}
