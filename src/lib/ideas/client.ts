import { postAction } from "@community/core/api.ts";
import type { CardRole, CardStatus, IdeaComment, PostKind, ReactKind, SkillProfile } from "./rules";

/** 앱 → /api/ideas. 서버 동작 설명은 app/api/ideas/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas", { action, ...body });

export type PostView = {
  id: string;
  kind: PostKind;
  author: string;
  authorName: string;
  text: string;
  tags: string[];
  at: number;
  counts: Record<ReactKind, number>;
  mine: Record<ReactKind, boolean>;
  comments: number;
  answers: number;
  firstAnswerMs: number | null;
  notified: number;
  hidden: boolean;
  reported: boolean;
  cards: string[];
  own: boolean;
};

export type CommentView = IdeaComment & { authorName: string; own: boolean };

export type CardView = {
  id: string;
  postId: string | null;
  creator: string;
  creatorName: string;
  title: string;
  problem: string;
  roles: (CardRole & { names: string[]; mine: boolean })[];
  status: CardStatus;
  at: number;
  until: number;
  joined: boolean;
};

export type IdeasHome = { posts: PostView[]; skill: SkillProfile | null; canModerate: boolean; now: number };

export const ideasApi = {
  home: (filter: { kind?: PostKind; tag?: string } = {}) => call<IdeasHome>("home", filter),
  post: (input: { kind: PostKind; text: string; tags: string[] }) => call<{ post: PostView }>("post", input),
  react: (id: string, react: ReactKind) => call<{ post: PostView }>("react", { id, react }),
  thread: (id: string) => call<{ post: PostView; comments: CommentView[] }>("thread", { id }),
  comment: (id: string, text: string, can: boolean) => call<{ post: PostView }>("comment", { id, text, can }),
  report: (id: string) => call<{ ok: true }>("report", { id }),
  block: (account: string, on = true) => call<{ blocked: string[] }>("block", { account, on }),
  remove: (id: string) => call<{ ok: true }>("remove", { id }),
  hide: (id: string, hidden: boolean) => call<{ ok: true }>("hide", { id, hidden }),
  saveSkill: (input: { tags: string[]; open: boolean; notify: boolean }) => call<{ skill: SkillProfile }>("skill.save", input),
  cards: () => call<{ cards: CardView[]; now: number }>("cards"),
  startCard: (input: { postId?: string; title: string; problem: string; roles: { name: string; need: number }[]; joinAs?: number }) => call<{ card: CardView }>("card.start", input),
  joinCard: (id: string, roleId: string) => call<{ card: CardView }>("card.join", { id, roleId }),
  leaveCard: (id: string) => call<{ card: CardView }>("card.leave", { id }),
};
