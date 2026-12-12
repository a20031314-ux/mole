import { postAction } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import type { CardLook, CardLookKind, CardCategory, CardRole, CardStatus, IdeaComment, PostKind, ReactKind, SkillProfile } from "./rules";
import type { RequestKind, RequestStatus } from "./requests";
import type { MeetingDraft, MeetingKind, MeetingRecord } from "./meeting";
import type { PullRequestRow, RoomDecision, RoomLink, RoomRef, RoomTask, StructureFeatureView, StructureScreenView, TaskStatus, ThreadItem, TimelineEntry } from "./room";
import type { RoomSetup, SetupAgent, SetupAuth, SetupModel } from "./setup";
import type { CreditsUsage, CreditsView } from "./credits";
import type { IntroView } from "./intro";

export type StructureData = { at: number; features: StructureFeatureView[]; screens: StructureScreenView[] };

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
  look?: CardLook;
};

export type IdeasHome = { posts: PostView[]; skill: SkillProfile | null; canModerate: boolean; now: number };

export const ideasApi = {
  home: (filter: { kind?: PostKind; tag?: string } = {}) => call<IdeasHome>("home", filter),
  post: (input: { kind: PostKind; text: string; tags: string[] }) => call<{ post: PostView }>("post", input),
  react: (id: string, react: ReactKind) => call<{ post: PostView }>("react", { id, react }),
  thread: (id: string) => call<{ post: PostView; comments: CommentView[] }>("thread", { id }),
  comment: (id: string, text: string, can: boolean, replyTo?: string) => call<{ post: PostView }>("comment", { id, text, can, ...(replyTo ? { replyTo } : {}) }),
  report: (id: string) => call<{ ok: true }>("report", { id }),
  block: (account: string, on = true) => call<{ blocked: string[] }>("block", { account, on }),
  remove: (id: string) => call<{ ok: true }>("remove", { id }),
  hide: (id: string, hidden: boolean) => call<{ ok: true }>("hide", { id, hidden }),
  saveSkill: (input: { tags: string[]; open: boolean; notify: boolean }) => call<{ skill: SkillProfile }>("skill.save", input),
  cards: () => call<{ cards: CardView[]; now: number }>("cards"),
  startCard: (input: { postId?: string; title: string; problem: string; roles: { name: string; need: number }[]; joinAs?: number }) => call<{ card: CardView }>("card.start", input),
  joinCard: (id: string, roleId: string) => call<{ card: CardView }>("card.join", { id, roleId }),
  leaveCard: (id: string) => call<{ card: CardView }>("card.leave", { id }),
  /** image: data URL = 새 그림, "" = 지움, 생략 = 그대로. 만든 사람만. */
  look: (id: string, input: { kind: CardLookKind; line: string; category: CardCategory; image?: string }) =>
    call<{ card: CardView }>("card.look", { id, ...input }),
};

// ── 프로젝트 방 ──


export type RoomTaskView = RoomTask & { branch: string; assigneeName: string | null };
export type ThreadItemView = ThreadItem & { name: string; own: boolean };
export type CommandView = { task: RoomTaskView; items: ThreadItemView[]; issueUrl: string; commentUrl: string };
export type RoomMember = { id: string; name: string; github: string; merge: number; task: number; decision: number };
export type RoomMessageView = { id: string; author: string; text: string; at: number; name: string; own: boolean; ref?: RoomRef };
export type RoomView = {
  card: CardView;
  room: {
    cardId: string;
    paths: Record<string, string[]>;
    github: Record<string, string>;
    repo: string;
    secret: string;
    webhookUrl: string;
    tasks: RoomTaskView[];
    decisions: RoomDecision[];
    links: RoomLink[];
    prs: PullRequestRow[];
    timeline: TimelineEntry[];
    waitlist: string[];
    structureUrl: string;
    owners: Record<string, string>;
    demoUrl: string;
    web: boolean;
    setup: RoomSetup;
  };
  members: RoomMember[];
  structure: StructureData | null;
  messages: RoomMessageView[];
  codeowners: string;
  /** 서비스 소개(숨긴 기능 포함). */
  intro: IntroView;
  /** 사용샷 자동 캡처 워크플로가 부르는 주소(가게·카드 포함). */
  shotsUrl: string;
  me: string;
};
export type PublicView = {
  card: CardView;
  timeline: (TimelineEntry & { name: string | null })[];
  waitlist: number;
  waiting: boolean;
  contributions: { account: string; name: string; merge: number; task: number; decision: number }[];
  demoUrl: string;
  meeting: { title: string; startedAt: number } | null;
  round: { title: string; status: "open" | "decide" | "done" } | null;
  screens: PublicScreenView[];
  updates: { kind: string; text: string; at: number }[];
  intro: IntroView;
};
export type PublicScreenView = { id: string; label: string; image: string; parts: { id: string; label: string; parent: string | null; kind: "screen" | "part" }[] };

// ── 공개 채팅 ──
export type ChatMessageView = { id: string; text: string; at: number; kind: "chat" | "suggest"; ref: RoomRef | null; name: string; own: boolean; host: boolean; hidden: boolean; requestId: string | null };
export type ChatState = {
  messages: ChatMessageView[];
  hiddenIds: string[];
  isHost: boolean;
  meeting: { title: string; startedAt: number } | null;
  /** 글 id → 공감 수(0이면 없음). */
  likes: Record<string, number>;
  liked: string[];
  /** 공감 많은 글(위에 고정). */
  top: (ChatMessageView & { likes: number })[];
  /** 무대에 띄운 구조도 화면 id("" = 없음). */
  stage: string;
};
export const chatApi = {
  get: (id: string, since: number) => call<ChatState>("chat.get", { id, since }),
  say: (id: string, text: string, kind: "chat" | "suggest", ref?: RoomRef | null) => call<{ ok: true }>("chat.say", { id, text, kind, ...(ref ? { ref } : {}) }),
  hide: (id: string, msgId: string, hidden: boolean) => call<{ ok: true }>("chat.hide", { id, msgId, hidden }),
  request: (id: string, msgId: string) => call<{ ok: true }>("chat.request", { id, msgId }),
  like: (id: string, msgId: string) => call<{ on: boolean }>("chat.like", { id, msgId }),
  stage: (id: string, screen: string) => call<{ ok: true }>("chat.stage", { id, screen }),
};

export type RequestView = {
  id: string;
  text: string;
  kind: RequestKind;
  ref: RoomRef | null;
  at: number;
  likes: number;
  liked: boolean;
  own: boolean;
  pinned: boolean;
  status: RequestStatus;
  takerName: string | null;
  mine: boolean;
  children: { id: string; text: string; at: number; likes: number; liked: boolean; own: boolean }[];
  people: number;
  triedPeople: number;
};
export type RequestsView = { requests: RequestView[]; canManage: boolean; canTake: boolean; aiReady: boolean; credits: CreditsView | null };
export type MergeSuggestion = { into: { id: string; text: string }; items: { id: string; text: string }[] };

export const creditApi = {
  usage: (id: string) => call<CreditsUsage>("credits.get", { id }),
  topUp: (id: string, pack: number) => call<CreditsUsage>("credits.topup", { id, pack }),
  cancelTopUp: (id: string, deposit: string) => call<CreditsUsage>("credits.cancel", { id, deposit }),
};

export const requestApi = {
  list: (id: string) => call<RequestsView>("req.list", { id }),
  add: (id: string, input: { text: string; kind: RequestKind; ref?: RoomRef | null }) => call<RequestsView>("req.add", { id, ...input }),
  like: (id: string, reqId: string) => call<RequestsView>("req.like", { id, reqId }),
  merge: (id: string, reqId: string, into: string) => call<RequestsView>("req.merge", { id, reqId, into }),
  pin: (id: string, reqId: string, on: boolean) => call<RequestsView>("req.pin", { id, reqId, on }),
  status: (id: string, reqId: string, status: RequestStatus) => call<RequestsView>("req.status", { id, reqId, status }),
  take: (id: string, reqId: string) => call<RequestsView>("req.take", { id, reqId }),
  brief: (id: string, reqId: string) => call<{ text: string }>("req.brief", { id, reqId }),
  tried: (id: string) => call<{ ok: true }>("tried", { id }),
  suggest: (id: string) => call<{ groups: MergeSuggestion[]; credits?: CreditsView }>("req.suggest", { id }),
};

// ── 공개회의실 ──

export type MeetingView = {
  id: string;
  title: string;
  streamUrl: string;
  embed: string;
  startedAt: number;
  endedAt: number | null;
  demoUrl: string;
  summary: string;
  requests: number;
  muted: boolean;
  drafts: MeetingDraft[];
};
export type MeetingMessageView = { id: string; text: string; at: number; kind: MeetingKind; name: string; own: boolean; requestId: string | null; hidden: boolean; host: boolean };
export type MeetingState = {
  meeting: MeetingView | null;
  messages: MeetingMessageView[];
  hiddenIds: string[];
  isHost: boolean;
  aiReady: boolean;
  credits: CreditsView | null;
  records: MeetingRecord[] | null;
  previews: { label: string; url: string }[];
};

export const meetApi = {
  get: (id: string, since: number, records = false) => call<MeetingState>("meet.get", { id, since, records }),
  open: (id: string, title: string, streamUrl: string) => call<{ ok: true }>("meet.open", { id, title, streamUrl }),
  say: (id: string, text: string, kind: MeetingKind) => call<{ ok: true }>("meet.say", { id, text, kind }),
  hide: (id: string, msgId: string, hidden: boolean) => call<{ ok: true }>("meet.hide", { id, msgId, hidden }),
  mute: (id: string, msgId: string) => call<{ ok: true }>("meet.mute", { id, msgId, on: true }),
  demo: (id: string, url: string) => call<{ ok: true }>("meet.demo", { id, url }),
  request: (id: string, msgId: string) => call<{ ok: true }>("meet.request", { id, msgId }),
  draft: (id: string) => call<{ ok: true }>("meet.draft", { id }),
  acceptDraft: (id: string, draftId: string, text: string) => call<{ ok: true }>("meet.draft.accept", { id, draftId, text }),
  dropDraft: (id: string, draftId: string) => call<{ ok: true }>("meet.draft.drop", { id, draftId }),
  close: (id: string, summary: string) => call<{ ok: true }>("meet.close", { id, summary }),
  summary: (id: string, meetingId: string, summary: string) => call<{ ok: true }>("meet.summary", { id, meetingId, summary }),
};

export const roomApi = {
  get: (id: string) => call<RoomView>("room.get", { id }),
  messages: (id: string, since: number) => call<{ messages: RoomMessageView[] }>("room.messages", { id, since }),
  say: (id: string, text: string, ref?: RoomRef) => call<{ message: unknown }>("room.say", { id, text, ref }),
  demo: (id: string, url: string) => call<{ ok: true }>("room.demo", { id, url }),
  auto: (id: string, rebuild = false) => call<{ ok: true }>("room.auto", { id, rebuild }),
  /** 저장소 진단 다시(응답 뒤에 돌고 room.setup.launch에 결과). */
  launch: (id: string) => call<{ ok: true }>("room.launch", { id }),
  setup: (id: string, patch: { agent?: SetupAgent; model?: SetupModel; auth?: SetupAuth; skip?: boolean }) => call<{ ok: true }>("room.setup", { id, ...patch }),
  /** 명령 만들기(할 일 + 스레드). agent면 @claude — issueUrl을 열어 GitHub에 올린다. */
  addCommand: (id: string, input: { text: string; title?: string; from?: string; agent: boolean; area?: string; assignee?: string }) =>
    call<{ task: RoomTaskView; issueUrl: string }>("room.cmd.add", { id, ...input }),
  command: (id: string, taskId: string) => call<CommandView>("room.cmd.get", { id, taskId }),
  sayCommand: (id: string, taskId: string, text: string, agent: boolean) => call<{ item: ThreadItemView; copy?: string; open?: string }>("room.cmd.say", { id, taskId, text, agent }),
  shareCommand: (id: string, taskId: string) => call<{ ok: true }>("room.cmd.share", { id, taskId }),
  web: (id: string, on: boolean) => call<{ ok: true }>("room.web", { id, on }),
  addTask: (id: string, input: { title: string; area: string; assignee: string }) => call<{ ok: true }>("room.task.add", { id, ...input }),
  updateTask: (id: string, taskId: string, patch: { status?: TaskStatus; assignee?: string; area?: string }) => call<{ ok: true }>("room.task.update", { id, taskId, ...patch }),
  removeTask: (id: string, taskId: string) => call<{ ok: true }>("room.task.remove", { id, taskId }),
  decide: (id: string, text: string) => call<{ ok: true }>("room.decide", { id, text }),
  addLink: (id: string, label: string, url: string) => call<{ ok: true }>("room.link.add", { id, label, url }),
  removeLink: (id: string, linkId: string) => call<{ ok: true }>("room.link.remove", { id, linkId }),
  paths: (id: string, roleId: string, paths: string) => call<{ ok: true }>("room.paths", { id, roleId, paths }),
  github: (id: string, login: string) => call<{ ok: true }>("room.github", { id, login }),
  repo: (id: string, repo: string) => call<{ ok: true }>("room.repo", { id, repo }),
  rotate: (id: string) => call<{ ok: true }>("room.rotate", { id }),
  structureUrl: (id: string, url: string) => call<{ structure?: StructureData }>("room.structure.url", { id, url }),
  refreshStructure: (id: string) => call<{ structure: StructureData }>("room.structure.refresh", { id }),
  owner: (id: string, nodeId: string, on: boolean) => call<{ ok: true }>("room.owner", { id, nodeId, on }),
  /** 서비스 소개 칸 고치기. value null = 자동으로. */
  introEdit: (id: string, edit: { section: "overview" | "demo" | "structure"; value: string | null } | { section: "feature"; id: string; title?: string; text?: string; hidden?: boolean; reset?: boolean } | { section: "features"; reset: true }) =>
    call<{ ok: true }>("room.intro.edit", edit.section === "feature" ? { ...edit, id, item: edit.id } : { id, ...edit }),
  /** 사용샷 직접 올리기(data URL) · "" = 지우고 자동으로. */
  introShot: (id: string, screen: string, image: string) => call<{ ok: true }>("room.intro.shot", { id, screen, image }),
  public: (id: string) => call<PublicView>("public", { id }),
  wait: (id: string) => call<PublicView>("wait", { id }),
};

/** 소개 사용샷 주소: 서버가 준 /api/ideas/shot… 은 API 서버·가게를 붙이고, 그 밖(저장소 캡처)은 그대로. */
export function shotSrc(image: string): string {
  return image.startsWith("/api/") ? withTenantQuery(apiUrl(image)) : image;
}

/** 카드 그림 주소(앱·웹 앱에서 <img>로). 그림이 없으면 "". */
export function lookSrc(cardId: string, look: CardLook | undefined): string {
  return look?.image ? withTenantQuery(apiUrl(`/api/ideas/look?c=${cardId}&v=${look.image}`)) : "";
}

// ── 후보 라운드(써보고 고르기) ──

export type RoundCandidateView = {
  id: string;
  letter: string;
  label: string;
  url: string;
  keep: boolean;
  /** 내가 써 본 시간(ms, 기준까지). */
  tried: number;
  mine: boolean;
  // 마감 뒤에만
  count?: number;
  makers?: string[];
  prs?: { number: number; url: string; state: "open" | "merged" | "closed" }[];
  requests?: string[];
  reasons?: string[];
};
export type RoundView = {
  id: string;
  title: string;
  task: string;
  openedAt: number;
  closesAt: number;
  extended: boolean;
  status: "open" | "decide" | "done";
  quorum: number;
  tryMs: number;
  votes: number;
  myVote: { cand: string; reason: string } | null;
  untried: string[];
  candidates: RoundCandidateView[];
  result: { winner: string; by: "vote" | "owner"; reason: string } | null;
  merged: boolean;
};
export type RoundState = {
  round: RoundView | null;
  past: { id: string; title: string; at: number; winner: string; by: "vote" | "owner"; votes: number }[];
  canOpen: boolean;
  canManage: boolean;
  eligible: boolean;
  prs: { number: number; title: string; url: string; mine: boolean; requests: string[] }[];
};
export type RoundCandidateInput = { label: string; url: string; prs?: number[]; mine?: boolean };

export const roundApi = {
  get: (id: string) => call<RoundState>("round.get", { id }),
  open: (id: string, input: { title: string; task: string; days: number; candidates: RoundCandidateInput[]; keep: boolean }) => call<{ ok: true }>("round.open", { id, ...input }),
  try: (id: string, cand: string, ms: number) => call<{ ok: true }>("round.try", { id, cand, ms }),
  vote: (id: string, cand: string, reason: string) => call<{ ok: true }>("round.vote", { id, cand, reason }),
  close: (id: string) => call<{ ok: true }>("round.close", { id }),
  extend: (id: string) => call<{ ok: true }>("round.extend", { id }),
  decide: (id: string, cand: string, reason: string) => call<{ ok: true }>("round.decide", { id, cand, reason }),
};
