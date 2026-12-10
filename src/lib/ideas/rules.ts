/**
 * 아이디어·사람 찾기(`ideas` 모듈) — 앱·서버가 같이 쓰는 모양과 계산. 순수 함수만.
 *
 * - 글 두 종류: 아이디어 글(idea, "이런 거 만들 수 있지 않나?")과 사람 찾기 글(call, "이거 할 수 있는 사람?").
 * - 반응 세 가지: want(써보고 싶어요) · can(만들 수 있을 듯) · have(이미 있어요). 한 사람이 종류마다 한 번.
 * - 댓글: 그냥 댓글(note)과 사람 찾기 글에 다는 "가능해요" 응답(can).
 * - 기술 프로필: 태그·여유 있음·알림 받기. 사람 찾기 글의 태그와 겹치는 사람에게 바로 알림이 간다(matchTargets).
 * - 카드(프로젝트 만들어볼게요): 글에서 시작한 팀 모으기. 역할 자리마다 정원, 손 들면 합류, 다 차면 시작.
 *
 * 올린 아이디어는 누구나 시도할 수 있다. 대신 카드는 어느 글에서 시작했는지(postId)를 들고 있다.
 */

export type PostKind = "idea" | "call";
export type ReactKind = "want" | "can" | "have";
export const REACT_KINDS: readonly ReactKind[] = ["want", "can", "have"];

export type IdeaPost = {
  id: string;
  kind: PostKind;
  author: string;
  text: string;
  tags: string[];
  at: number;
  reacts: Record<ReactKind, string[]>;
  comments: number;
  /** 응답(가능해요) 수. 사람 찾기 글만. */
  answers: number;
  /** 첫 응답까지 걸린 시간(ms). */
  firstAnswerMs: number | null;
  /** 알림을 보낸 사람 수. */
  notified: number;
  reports: string[];
  hidden: boolean;
  /** 이 글에서 시작한 카드 id. */
  cards: string[];
};

export type IdeaComment = {
  id: string;
  author: string;
  text: string;
  kind: "note" | "can";
  at: number;
  /** 답글이면 원래 댓글 id(한 단계만 — 답글에 단 답글은 같은 원댓글 밑으로). */
  replyTo?: string;
};

export type SkillProfile = {
  tags: string[];
  /** 이번 주 여유 있음 — 알림을 먼저 받는다. */
  open: boolean;
  /** 사람 찾기 알림 받기. */
  notify: boolean;
  at: number;
};

export type CardRole = { id: string; name: string; need: number; members: string[] };
export type CardStatus = "forming" | "started" | "archived";

export type IdeaCard = {
  id: string;
  postId: string | null;
  creator: string;
  title: string;
  problem: string;
  roles: CardRole[];
  status: CardStatus;
  at: number;
  /** 이 시각까지 다 안 차면 보관(archived)으로 본다. */
  until: number;
  /** 둘러보기 카드 모양(만든 사람이 꾸밈). 없으면 이름 첫 글자 타일. */
  look?: CardLook;
};

/**
 * 카드 모양: 그림 하나 + 한 줄 + 분류.
 * - icon: 앱 아이콘처럼 타일 가운데 작게 · image: 상품·공간 사진이 타일을 꽉 채움 · card: 직접 만든 카드 그림이 통째로
 * 그림은 정사각형으로 줄여 저장(이미지 버전 id). 이름·한 줄은 그림 밖에 따로 보인다.
 */
export type CardLookKind = "icon" | "image" | "card";
export const LOOK_KINDS: readonly CardLookKind[] = ["icon", "image", "card"];
export type CardCategory = "app" | "place" | "thing" | "event" | "etc";
export const CARD_CATEGORIES: readonly { id: CardCategory; label: string }[] = [
  { id: "app", label: "앱·웹" },
  { id: "place", label: "가게·공간" },
  { id: "thing", label: "물건" },
  { id: "event", label: "행사" },
  { id: "etc", label: "기타" },
];
export type CardLook = { kind: CardLookKind; image: string; line: string; category: CardCategory };
export const LOOK_LIMITS = {
  line: 40,
  /** 줄인 그림 data URL 길이(약 300KB). */
  image: 400_000,
} as const;

/** 카드 모양 입력(그림 버전은 저장소가 정한다 — 여기서는 지금 값 유지). */
export function cleanCardLook(input: Record<string, unknown>, keepImage: string): Clean<CardLook> {
  const kind = LOOK_KINDS.find((k) => k === input.kind);
  if (!kind) return { ok: false, error: "BAD_LOOK" };
  const category = CARD_CATEGORIES.find((c) => c.id === input.category)?.id ?? "etc";
  return { ok: true, value: { kind, image: keepImage, line: squash(input.line, LOOK_LIMITS.line), category } };
}

/** 카드 그림 data URL인지(png·jpeg·webp만, 크기 한도). */
export function isLookImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= LOOK_LIMITS.image && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
}

export const IDEAS_LIMITS = {
  text: 280,
  comment: 500,
  tags: 5,
  tag: 20,
  /** 한 사람이 하루에 쓰는 글. */
  postsPerDay: 5,
  /** 글 하나가 알림을 보내는 최대 인원. */
  notifyPerPost: 30,
  /** 한 사람이 한 주에 받는 사람 찾기 알림. */
  notifyPerWeek: 10,
  /** 숨김이 되는 신고 수. */
  reportsToHide: 3,
  roles: 8,
  roleName: 20,
  roleNeed: 5,
  title: 60,
  problem: 500,
  /** 카드 모집 기간. */
  cardDays: 28,
  /** 한 사람이 동시에 들어가 있는 모집 중 카드. */
  joinedCards: 3,
} as const;

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

const squash = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** "#기계설계, 모터 제어" → ["기계설계", "모터제어"]. 소문자, 공백·# 없이, 중복 없이, 최대 5개. */
export function cleanTags(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,#\n]/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const tag = item.replace(/[#\s]/g, "").toLowerCase().slice(0, IDEAS_LIMITS.tag);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= IDEAS_LIMITS.tags) break;
  }
  return out;
}

export function emptyReacts(): Record<ReactKind, string[]> {
  return { want: [], can: [], have: [] };
}

export function cleanPostInput(input: Record<string, unknown>): Clean<{ kind: PostKind; text: string; tags: string[] }> {
  const kind = input.kind === "call" ? "call" : input.kind === "idea" ? "idea" : null;
  if (!kind) return { ok: false, error: "BAD_KIND" };
  const text = typeof input.text === "string" ? input.text.trim().slice(0, IDEAS_LIMITS.text) : "";
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  const tags = cleanTags(input.tags);
  if (kind === "call" && tags.length === 0) return { ok: false, error: "NEED_TAG" };
  return { ok: true, value: { kind, text, tags } };
}

export function cleanSkill(input: Record<string, unknown>, now: number): SkillProfile {
  return { tags: cleanTags(input.tags), open: input.open === true, notify: input.notify !== false, at: now };
}

/** 반응 켜고 끄기. 같은 반응을 다시 누르면 취소. */
export function toggleReact(post: IdeaPost, kind: ReactKind, account: string): IdeaPost {
  const reacts = { ...emptyReacts(), ...post.reacts };
  const list = reacts[kind];
  reacts[kind] = list.includes(account) ? list.filter((id) => id !== account) : [...list, account];
  return { ...post, reacts };
}

/** 신고. 같은 사람은 한 번. 3명이 신고하면 숨김. */
export function addReport(post: IdeaPost, account: string): IdeaPost {
  if (post.reports.includes(account)) return post;
  const reports = [...post.reports, account];
  return { ...post, reports, hidden: post.hidden || reports.length >= IDEAS_LIMITS.reportsToHide };
}

/**
 * 사람 찾기 글이 알림을 보낼 사람: 알림 받기를 켠 사람 중 태그가 하나라도 겹치는 사람.
 * 여유 있음 → 겹치는 태그 수 → 최근에 프로필을 고친 순. 글쓴이·차단한 사람·이번 주 한도를 넘은 사람은 뺀다.
 */
export function matchTargets(
  post: { author: string; tags: string[] },
  skills: { account: string; skill: SkillProfile; weekCount: number }[],
  blockedBy: (account: string) => boolean = () => false,
): string[] {
  const wanted = new Set(post.tags);
  return skills
    .filter(({ account, skill, weekCount }) => account !== post.author && skill.notify && weekCount < IDEAS_LIMITS.notifyPerWeek && !blockedBy(account))
    .map((row) => ({ ...row, overlap: row.skill.tags.filter((t) => wanted.has(t)).length }))
    .filter((row) => row.overlap > 0)
    .sort((a, b) => Number(b.skill.open) - Number(a.skill.open) || b.overlap - a.overlap || b.skill.at - a.skill.at)
    .slice(0, IDEAS_LIMITS.notifyPerPost)
    .map((row) => row.account);
}

/** 카드 입력. 역할 1~8개, 정원 1~5. 처음 만든 사람은 첫 역할에 들어간다(joinAs로 고를 수 있음). */
export function cleanCardInput(input: Record<string, unknown>): Clean<{ title: string; problem: string; roles: { name: string; need: number }[] }> {
  const title = squash(input.title, IDEAS_LIMITS.title);
  if (!title) return { ok: false, error: "BAD_TITLE" };
  const problem = typeof input.problem === "string" ? input.problem.trim().slice(0, IDEAS_LIMITS.problem) : "";
  const rawRoles = Array.isArray(input.roles) ? input.roles : [];
  const roles: { name: string; need: number }[] = [];
  for (const raw of rawRoles) {
    if (typeof raw !== "object" || raw === null) continue;
    const row = raw as Record<string, unknown>;
    const name = squash(row.name, IDEAS_LIMITS.roleName);
    const need = Number(row.need);
    if (!name) continue;
    if (!Number.isInteger(need) || need < 1 || need > IDEAS_LIMITS.roleNeed) return { ok: false, error: "BAD_NEED" };
    if (roles.some((r) => r.name === name)) continue;
    roles.push({ name, need });
  }
  if (roles.length === 0 || roles.length > IDEAS_LIMITS.roles) return { ok: false, error: "BAD_ROLES" };
  return { ok: true, value: { title, problem, roles } };
}

export const cardMembers = (card: IdeaCard) => [...new Set(card.roles.flatMap((r) => r.members))];
export const cardFull = (card: IdeaCard) => card.roles.every((r) => r.members.length >= r.need);

/** 지금 상태: 모집 기간이 지났는데 안 찼으면 보관. */
export function cardStatusAt(card: IdeaCard, now: number): CardStatus {
  if (card.status === "forming" && now > card.until) return "archived";
  return card.status;
}

/** 역할 자리에 합류. 다른 역할에 있으면 옮긴다. 정원이 차면 SEAT_FULL, 다 차면 시작(started). */
export function joinCard(card: IdeaCard, roleId: string, account: string, now: number): Clean<IdeaCard> {
  if (cardStatusAt(card, now) !== "forming") return { ok: false, error: "CARD_CLOSED" };
  const role = card.roles.find((r) => r.id === roleId);
  if (!role) return { ok: false, error: "NOT_FOUND" };
  if (role.members.includes(account)) return { ok: true, value: card };
  if (role.members.length >= role.need) return { ok: false, error: "SEAT_FULL" };
  const roles = card.roles.map((r) => ({ ...r, members: r.id === roleId ? [...r.members, account] : r.members.filter((id) => id !== account) }));
  const next = { ...card, roles };
  return { ok: true, value: cardFull(next) ? { ...next, status: "started" } : next };
}

/** 빠지기. 시작한 카드에서는 못 빠진다(그때부터는 프로젝트의 탈퇴 규칙). */
export function leaveCard(card: IdeaCard, account: string, now: number): Clean<IdeaCard> {
  if (cardStatusAt(card, now) !== "forming") return { ok: false, error: "CARD_CLOSED" };
  return { ok: true, value: { ...card, roles: card.roles.map((r) => ({ ...r, members: r.members.filter((id) => id !== account) })) } };
}

/** 한국 기준 주(월요일 시작) 키 — 알림 한도용. */
export function weekKeyOf(ms: number): string {
  const kst = new Date(ms + 9 * 3600_000);
  const day = (kst.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - day));
  return monday.toISOString().slice(0, 10).replace(/-/g, "");
}

/** "3분" "2시간" "1일" — 첫 응답까지 걸린 시간. */
export function durationLabel(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min}분`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours}시간`;
  return `${Math.round(hours / 24)}일`;
}
