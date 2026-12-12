/**
 * 프로젝트 공간 — 방 "공간" 칸을 프로젝트마다 자유롭게 꾸민다.
 *
 *   공간 = 페이지[] · 페이지 = 블록[](배치 순서 그대로, 넓은 화면은 2열 — half 둘이 한 줄)
 *   처음에는 기본 템플릿(DEFAULT_SPACE). 멤버는 블록을 더하고·빼고·옮기고·크기·색·이름을 바꾼다(코드 없이).
 *   "만들기"에 말하면(예: "보이스룸 회의실 만들어줘") 에이전트가 블록을 골라 페이지를 만든다 —
 *     AI 키가 있으면 AI가 카탈로그에서 고르고, 카탈로그에 없는 기능은 직접 코드(custom HTML)로 쓴다.
 *     AI가 없거나 실패하면 레시피(RECIPES — 낱말로 고름)로.
 *   직접 코드(custom)는 격리된 프레임(sandbox iframe, 같은 출처 아님·네트워크 막음)에서만 돌아
 *   잘못 만들어도 방·다른 페이지·서비스 본체는 깨지지 않는다. 저장은 mole.get/set 다리로 그 블록 칸에만.
 *   "기본 템플릿으로 되돌리기"는 언제든.
 *   공개 범위: 공간 전체 스위치(visibility) 비공개면 멤버가 아닌 사람에게 아무것도 안 보인다(블록 설정과 상관없이).
 *     공개면 블록마다 share "public"(누구나 — 프로젝트 화면 "공간" 칸)·"members"(멤버만). 멤버가 아닌 사람은
 *     공개 블록의 채팅·통화·직접 코드만 쓰고, 메모·체크리스트는 읽기만. 편집·만들기는 늘 멤버만.
 *
 * 같은 엔진을 프로필에도 쓴다(사람마다 하나): 이름·기술 같은 머리는 고정, 그 아래를 블록으로 꾸민다.
 *   프로필은 바로가기(방 칸)를 못 쓰고, 참여 프로젝트(projects — 그 사람이 들어간 카드 목록)는 프로필에만.
 *   주인 = 편집하는 사람(프로젝트 공간의 멤버 자리), 나머지는 방문자(공개 공간의 누구나 블록만).
 *
 * 앱·서버 공용(순수 함수). 저장은 server/spaceStore.ts, API는 app/api/ideas/space/route.ts.
 */

import { cleanDesign, starterDesign, type DesignNode } from "./design.ts";
import { cleanWorkflow, defaultWorkflow, type Workflow } from "./workbench.ts";
import { KANBAN_HTML } from "./blockKits.ts";

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export const BLOCK_KINDS = ["voice", "chat", "notes", "checklist", "design", "team", "projects", "shortcut", "custom", "status", "coordinator", "threads", "thread", "outputs", "jobs"] as const;
/** 에이전트 작업 공간 블록 — 엔진(/api/ideas/workbench)에 닿는다. 상태창 말고는 멤버만. */
export const AGENT_KINDS: readonly BlockKind[] = ["status", "coordinator", "threads", "thread", "outputs"];
export type BlockKind = (typeof BLOCK_KINDS)[number];

/** 바로가기 블록이 여는 방 칸(Room.tsx Section 중 일부). */
export const SHORTCUTS = ["demo", "round", "requests", "meet", "chat", "tasks", "screens", "features", "log"] as const;
export type ShortcutTarget = (typeof SHORTCUTS)[number];
export const SHORTCUT_LABEL: Record<ShortcutTarget, string> = {
  demo: "데모",
  round: "후보",
  requests: "요청",
  meet: "회의",
  chat: "대화",
  tasks: "할 일",
  screens: "화면 구조도",
  features: "기능 구조도",
  log: "기록",
};

export const BLOCK_LABEL: Record<BlockKind, string> = {
  voice: "통화",
  chat: "채팅",
  notes: "메모",
  checklist: "체크리스트",
  design: "캔버스",
  team: "팀 시간표",
  projects: "참여 프로젝트",
  shortcut: "바로가기",
  custom: "직접 코드",
  status: "상태창",
  coordinator: "코디네이터",
  threads: "스레드 목록",
  thread: "스레드",
  outputs: "결과물",
  jobs: "업무 입찰",
};

export type BlockSize = "full" | "half";
export type BlockTone = "plain" | "accent";
/** 블록 높이(직접 코드·메모 등 내용 칸) 1 작게 · 2 보통 · 3 크게. */
export type BlockHeight = 1 | 2 | 3;
export type BlockShare = "members" | "public";
export type SpaceVisibility = "private" | "public";

export type SpaceBlock = {
  id: string;
  kind: BlockKind;
  title: string;
  size: BlockSize;
  tone: BlockTone;
  h: BlockHeight;
  /** 공간이 공개일 때 멤버가 아닌 사람에게도 보이나. */
  share: BlockShare;
  /** shortcut: 여는 칸. */
  target?: ShortcutTarget;
  /** custom: 한 장짜리 HTML(스크립트·스타일 안에). */
  html?: string;
  /** design: 캔버스에 그린 화면(lib/ideas/design.ts — 토큰·컴포넌트만, 코드와 1:1). */
  design?: DesignNode;
};

export type SpacePage = {
  id: string;
  title: string;
  blocks: SpaceBlock[];
  /** 어떻게 생겼나 — 기본 템플릿 · 에이전트(말한 글) · 손으로. */
  from: "template" | "agent" | "hand";
  prompt?: string;
};

/** workflow: 일하는 방식(역할·묻기·저절로 스레드) — 배치와 같은 문서에 있어 판 기록·되돌리기·템플릿이 함께 다룬다. */
export type Space = { pages: SpacePage[]; at: number; custom: boolean; visibility: SpaceVisibility; workflow?: Workflow };

export const workflowOf = (space: Pick<Space, "workflow">): Workflow => cleanWorkflow(space.workflow);

export const SPACE_LIMITS = {
  pages: 12,
  blocks: 16,
  title: 30,
  html: 60_000,
  prompt: 300,
  /** 직접 코드 블록 하나가 mole.set으로 남길 수 있는 데이터(JSON 글자 수). */
  data: 20_000,
  notes: 5_000,
  checklistItems: 60,
  checklistText: 120,
  chatText: 500,
  chatKeep: 300,
  /** 에이전트 만들기 — 방 하루. */
  generatePerDay: 20,
} as const;

const ID_RE = /^[a-z0-9-]{1,24}$/;

export function newBlockId(rand: () => string): string {
  return `b-${rand()}`.slice(0, 24);
}

function block(id: string, kind: BlockKind, title: string, extra: Partial<SpaceBlock> = {}): SpaceBlock {
  return { id, kind, title, size: "full", tone: "plain", h: 2, share: "members", ...extra };
}

/**
 * 기본 템플릿 — 첫 페이지 "작업 공간"(코디네이터 모델: 상태창 · 코디네이터 · 스레드 목록 · 스레드 · 결과물),
 * 둘째 "홈"(공지 · 이번 주 체크리스트 · 방 칸 바로가기 · 공통 채팅). 일하는 방식은 기본(개발자·디자이너·리뷰어).
 */
export function defaultSpace(): Space {
  return {
    custom: false,
    visibility: "private",
    at: 0,
    workflow: defaultWorkflow(),
    pages: [
      {
        id: "work",
        title: "작업 공간",
        from: "template",
        blocks: [
          block("state", "status", "상태", { h: 1 }),
          block("coord", "coordinator", "코디네이터", { size: "half", h: 3, tone: "accent" }),
          block("threads", "threads", "스레드", { size: "half", h: 3 }),
          block("thread", "thread", "스레드 보기", { h: 3 }),
          block("outputs", "outputs", "결과물"),
        ],
      },
      {
        id: "home",
        title: "홈",
        from: "template",
        blocks: [
          block("notice", "notes", "공지", { tone: "accent", h: 1 }),
          block("week", "checklist", "이번 주", { size: "half" }),
          block("go-tasks", "shortcut", "할 일", { size: "half", h: 1, target: "tasks" }),
          block("go-requests", "shortcut", "요청", { size: "half", h: 1, target: "requests" }),
          block("go-demo", "shortcut", "데모", { size: "half", h: 1, target: "demo" }),
          block("lounge", "chat", "공통 채팅"),
        ],
      },
    ],
  };
}

export type SpaceKind = "card" | "profile";
/** 공간 종류마다 쓸 수 있는 블록. */
export const KINDS_FOR: Record<SpaceKind, readonly BlockKind[]> = {
  card: BLOCK_KINDS.filter((k) => k !== "projects"),
  profile: BLOCK_KINDS.filter((k) => k !== "shortcut" && k !== "team" && k !== "jobs" && !AGENT_KINDS.includes(k)),
};

/** 프로필 "소개" 블록 id — 이 블록의 글은 계정 소개(내 정보 "소개", 200자)와 같은 값이다(app/api/ideas/space). */
export const PROFILE_INTRO = "intro";

/** 프로필 기본 템플릿 — 공개, 소개 · 참여 프로젝트 · 방명록. */
export function defaultProfileSpace(): Space {
  return {
    custom: false,
    visibility: "public",
    at: 0,
    pages: [
      {
        id: "home",
        title: "프로필",
        from: "template",
        blocks: [
          block(PROFILE_INTRO, "notes", "소개", { share: "public", h: 1 }),
          block("projects", "projects", "참여 프로젝트", { share: "public", h: 1 }),
          block("guestbook", "chat", "방명록", { share: "public" }),
        ],
      },
    ],
  };
}

// ── 고치기·검사 ──

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function cleanBlock(input: unknown, fallbackId: string, rand: () => string = () => Math.random().toString(36).slice(2, 10)): Clean<SpaceBlock> {
  if (!input || typeof input !== "object") return { ok: false, error: "BAD_BLOCK" };
  const raw = input as Record<string, unknown>;
  const kind = raw.kind as BlockKind;
  if (!BLOCK_KINDS.includes(kind)) return { ok: false, error: "BAD_BLOCK" };
  const id = typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : fallbackId;
  const title = text(raw.title, SPACE_LIMITS.title) || BLOCK_LABEL[kind];
  const size: BlockSize = raw.size === "half" ? "half" : "full";
  const tone: BlockTone = raw.tone === "accent" ? "accent" : "plain";
  const h: BlockHeight = raw.h === 1 || raw.h === 3 ? raw.h : 2;
  // 팀 시간표는 멤버 시간·상태라 공개하지 않는다.
  // 에이전트 블록은 멤버의 일이라 공개하지 않는다(상태창은 공개 가능 — 숫자만).
  const share: BlockShare = raw.share === "public" && kind !== "team" && (kind === "status" || !AGENT_KINDS.includes(kind)) ? "public" : "members";
  const out: SpaceBlock = { id, kind, title, size, tone, h, share };
  if (kind === "shortcut") {
    const target = raw.target as ShortcutTarget;
    if (!SHORTCUTS.includes(target)) return { ok: false, error: "BAD_BLOCK" };
    out.target = target;
  }
  if (kind === "design") {
    const design = raw.design ? cleanDesign(raw.design, rand) : { ok: true as const, value: starterDesign(rand) };
    if (!design.ok) return design;
    out.design = design.value;
  }
  if (kind === "custom") {
    const html = typeof raw.html === "string" ? raw.html : "";
    if (!html.trim()) return { ok: false, error: "EMPTY_CODE" };
    if (html.length > SPACE_LIMITS.html) return { ok: false, error: "CODE_TOO_LONG" };
    out.html = html;
  }
  return { ok: true, value: out };
}

export function cleanPage(input: unknown, fallbackId: string, rand: () => string): Clean<SpacePage> {
  if (!input || typeof input !== "object") return { ok: false, error: "BAD_PAGE" };
  const raw = input as Record<string, unknown>;
  const id = typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : fallbackId;
  const title = text(raw.title, SPACE_LIMITS.title);
  if (!title) return { ok: false, error: "BAD_PAGE" };
  const list = Array.isArray(raw.blocks) ? raw.blocks : [];
  if (list.length > SPACE_LIMITS.blocks) return { ok: false, error: "TOO_MANY_BLOCKS" };
  const blocks: SpaceBlock[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const cleaned = cleanBlock(item, newBlockId(rand), rand);
    if (!cleaned.ok) return cleaned;
    let b = cleaned.value;
    if (seen.has(b.id)) b = { ...b, id: newBlockId(rand) };
    seen.add(b.id);
    blocks.push(b);
  }
  const from = raw.from === "template" || raw.from === "agent" ? raw.from : "hand";
  const prompt = text(raw.prompt, SPACE_LIMITS.prompt);
  return { ok: true, value: { id, title, blocks, from, ...(prompt ? { prompt } : {}) } };
}

/** 앱이 보낸 공간 전체 — 모양이 하나라도 틀리면 통째로 거절(반만 저장하지 않음). */
export function cleanSpace(input: unknown, now: number, rand: () => string, kind: SpaceKind = "card"): Clean<Space> {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const list = Array.isArray(raw.pages) ? raw.pages : [];
  if (list.length === 0) return { ok: false, error: "BAD_PAGE" };
  if (list.length > SPACE_LIMITS.pages) return { ok: false, error: "TOO_MANY_PAGES" };
  const pages: SpacePage[] = [];
  const seen = new Set<string>();
  const blockIds = new Set<string>();
  for (const item of list) {
    const cleaned = cleanPage(item, `p-${rand()}`.slice(0, 24), rand);
    if (!cleaned.ok) return cleaned;
    let page = cleaned.value;
    if (page.blocks.some((b) => !KINDS_FOR[kind].includes(b.kind))) return { ok: false, error: "BAD_BLOCK" };
    if (seen.has(page.id)) page = { ...page, id: `p-${rand()}`.slice(0, 24) };
    seen.add(page.id);
    // 블록 id는 공간 전체에서 하나 — 채팅·통화·메모 데이터가 블록 id로 저장된다.
    page = { ...page, blocks: page.blocks.map((b) => (blockIds.has(b.id) ? { ...b, id: newBlockId(rand) } : b)) };
    page.blocks.forEach((b) => blockIds.add(b.id));
    pages.push(page);
  }
  if (JSON.stringify(pages).length > 900_000) return { ok: false, error: "SPACE_TOO_BIG" };
  return {
    ok: true,
    value: { pages, at: now, custom: true, visibility: raw.visibility === "public" ? "public" : "private", ...(kind === "card" ? { workflow: cleanWorkflow(raw.workflow) } : {}) },
  };
}

export function findBlock(space: Space, blockId: string): SpaceBlock | null {
  for (const page of space.pages) {
    const found = page.blocks.find((b) => b.id === blockId);
    if (found) return found;
  }
  return null;
}

/** 멤버가 아닌 사람에게 보일 공간 — 비공개면 null, 공개면 공개 블록만(공개 블록이 없는 페이지는 뺌). 바로가기는 방 칸이라 뺌. */
export function publicSpace(space: Space): Space | null {
  if (space.visibility !== "public") return null;
  const pages = space.pages.map((p) => ({ ...p, prompt: undefined, blocks: p.blocks.filter((b) => b.share === "public" && b.kind !== "shortcut") })).filter((p) => p.blocks.length > 0);
  const { workflow: _workflow, ...rest } = space;
  void _workflow;
  return pages.length > 0 ? { ...rest, pages } : null;
}

/** 멤버가 아닌 사람이 이 블록에서 할 수 있나. */
export function visitorMay(space: Space, blockId: string, action: "read" | "write"): boolean {
  const shown = publicSpace(space);
  const found = shown ? findBlock(shown, blockId) : null;
  if (!found) return false;
  if (action === "read") return true;
  return found.kind === "chat" || found.kind === "voice" || found.kind === "custom";
}

// ── 에이전트 만들기 ──

type Recipe = { test: RegExp; title: string; blocks: Omit<SpaceBlock, "id">[] };

const r = (kind: BlockKind, title: string, extra: Partial<SpaceBlock> = {}): Omit<SpaceBlock, "id"> => ({ kind, title, size: "full", tone: "plain", h: 2, share: "members", ...extra });

/** AI가 없을 때 낱말로 고르는 레시피. 앞에 있는 것이 먼저. */
export const RECIPES: Recipe[] = [
  {
    test: /에이전트|코디네이터|스레드|agent|thread/i,
    title: "작업 공간",
    blocks: [
      r("status", "상태", { h: 1 }),
      r("coordinator", "코디네이터", { size: "half", h: 3, tone: "accent" }),
      r("threads", "스레드", { size: "half", h: 3 }),
      r("thread", "스레드 보기", { h: 3 }),
      r("outputs", "결과물"),
    ],
  },
  {
    test: /칸반|kanban|보드로|진행\s*상황/i,
    title: "칸반",
    blocks: [r("status", "상태", { h: 1 }), r("custom", "칸반", { h: 3, html: KANBAN_HTML }), r("thread", "스레드 보기", { h: 3 })],
  },
  {
    test: /회의록|minutes|회의\s*정리/i,
    title: "회의록",
    blocks: [r("voice", "통화"), r("notes", "회의록", { h: 3, tone: "accent" }), r("checklist", "정한 것", { size: "half" }), r("coordinator", "정한 것 맡기기", { size: "half" })],
  },
  {
    test: /입찰|bid|외주|지원\s*받/i,
    title: "입찰 보드",
    blocks: [r("status", "상태", { h: 1, share: "public" }), r("jobs", "업무 입찰", { share: "public" }), r("chat", "질문", { share: "public" })],
  },
  {
    test: /시간표|일정|가용|스케줄|회의\s*잡|schedule|availability|timeline/i,
    title: "팀 일정",
    blocks: [r("team", "팀 시간표", { tone: "accent", h: 3 }), r("voice", "통화"), r("notes", "회의 메모")],
  },
  {
    test: /보이스|음성|통화|회의실|화상|voice|call|meeting room/i,
    title: "보이스룸 회의실",
    blocks: [r("voice", "통화", { tone: "accent" }), r("chat", "공통 채팅", { size: "half", h: 3 }), r("notes", "회의 메모", { size: "half", h: 3 }), r("checklist", "회의에서 정한 것")],
  },
  {
    test: /포트폴리오|portfolio|이력|작업물/i,
    title: "포트폴리오",
    blocks: [r("design", "대표 작업", { share: "public" }), r("projects", "참여 프로젝트", { share: "public", h: 1 }), r("notes", "작업 설명", { share: "public" })],
  },
  {
    test: /스탠드업|데일리|standup|daily/i,
    title: "데일리 스탠드업",
    blocks: [r("checklist", "어제 한 것", { size: "half" }), r("checklist", "오늘 할 것", { size: "half" }), r("notes", "막힌 것"), r("chat", "스탠드업 채팅")],
  },
  {
    test: /회고|retro/i,
    title: "회고",
    blocks: [r("notes", "좋았던 것", { size: "half" }), r("notes", "아쉬운 것", { size: "half" }), r("checklist", "다음에 해 볼 것"), r("chat", "회고 채팅")],
  },
  {
    test: /출시|런칭|launch|릴리스|release/i,
    title: "출시 준비",
    blocks: [
      r("checklist", "출시 체크리스트", { tone: "accent", h: 3 }),
      r("shortcut", "데모", { size: "half", h: 1, target: "demo" }),
      r("shortcut", "요청", { size: "half", h: 1, target: "requests" }),
      r("notes", "출시 노트"),
    ],
  },
  {
    test: /체크|할\s*일|todo|투두/i,
    title: "체크리스트",
    blocks: [r("checklist", "체크리스트", { h: 3 })],
  },
  {
    test: /메모|노트|문서|위키|wiki|note/i,
    title: "메모",
    blocks: [r("notes", "메모", { h: 3 })],
  },
  {
    test: /채팅|대화|라운지|chat/i,
    title: "라운지",
    blocks: [r("chat", "채팅", { h: 3 })],
  },
];

export function recipeFor(prompt: string, kind: SpaceKind = "card"): Recipe | null {
  return RECIPES.find((x) => x.test.test(prompt) && x.blocks.some((b) => KINDS_FOR[kind].includes(b.kind))) ?? null;
}

/** 레시피 → 페이지(블록 id는 새로). 그 공간에서 못 쓰는 블록은 뺀다. */
export function pageFromRecipe(recipe: Recipe, prompt: string, rand: () => string, kind: SpaceKind = "card"): SpacePage {
  return {
    id: `p-${rand()}`.slice(0, 24),
    title: recipe.title,
    from: "agent",
    prompt: prompt.slice(0, SPACE_LIMITS.prompt),
    blocks: recipe.blocks.filter((b) => KINDS_FOR[kind].includes(b.kind)).map((b) => ({ ...b, id: newBlockId(rand) })),
  };
}

/** 에이전트(AI)에게 주는 글. current가 있으면 그 페이지를 고친다. */
export function generatePrompt(ask: string, project: { title: string; problem: string }, current: SpacePage | null, kind: SpaceKind = "card"): string {
  const catalog = [
    `voice — 실시간 음성 통화 공간(멤버가 들어가고 나가기, 음소거). 회의실·통화가 필요하면 이것.`,
    `chat — 이 블록만의 공통 채팅(멤버 모두, 3초마다 새 글).`,
    `notes — 함께 고치는 메모 한 장.`,
    `checklist — 함께 쓰는 체크리스트.`,
    kind === "card" ? `team — 팀 시간표: 멤버마다 지금 상태(업무·집중·개인), 날짜별 멤버 시간 띠와 모두 되는 시간, 회의 잡기(겹치는 시간 추천 → 예약·캘린더 초대). 일정·가용 시간·회의 예약이 필요하면 이것(멤버에게만 보임).` : "",
    kind === "card" ? `shortcut — 방의 다른 칸을 여는 버튼. target: ${SHORTCUTS.join(" | ")}` : `projects — 이 사람이 참여한 프로젝트 목록(저절로 채워짐).`,
    `design — 디자이너가 캔버스에 그린 화면(토큰·컴포넌트 트리). 새로 만들지 않는다. 지금 페이지에 있으면 {"id","kind":"design","title"}만 돌려주면 그대로 남는다.
  "이 디자인대로 동작하게"라는 요청이면 design 트리의 모양(틀·글·버튼·입력칸, 색 토큰)을 그대로 살린 custom 블록을 design 블록 바로 뒤에 만든다.`,
    kind === "card" ? `status — 프로젝트 상태창(작업 중 스레드·회의 중·참여 n명·구경 n명). 공개 가능.` : "",
    kind === "card" ? `coordinator — 코디네이터 채팅: 말하면 일을 스레드로 나눠 역할(개발자·디자이너·리뷰어)에게 맡긴다.` : "",
    kind === "card" ? `jobs — 업무 입찰(할 일을 올리면 누구나 n mole 또는 무상으로 지원, 만든 사람이 골라 맡김). 공개 가능.` : "",
    kind === "card" ? `threads — 스레드 목록(상태별). thread — 고른 스레드의 차례·결과물·확인. outputs — 모든 스레드의 PR·데모·파일.` : "",
    `custom — 위에 없는 기능은 직접 코드로. html에 한 장짜리 HTML(인라인 <style>·<script>만, 바깥 파일·네트워크 요청 불가).
  저장은 await mole.get(key) / await mole.set(key, value)(이 블록만의 공유 저장소, JSON 값, 모든 멤버가 같이 씀, 모두 합쳐 ${SPACE_LIMITS.data}자).
  다른 사람이 바꾼 값을 보려면 몇 초마다 mole.get을 다시 부른다. 내 이름은 mole.me.name.
  에이전트 스레드는 await mole.threads()(읽기만 — [{id,title,role,status:"working|asking|review|done",last,outputs}]), 고르면 mole.open(id)로 스레드 블록에 연다.
  색은 CSS 변수만: var(--night) 바탕 · var(--surface) 칸 · var(--line) 선 · var(--ink) 글자 · var(--muted) 흐린 글자 · var(--marigold) 강조(버튼 글자는 var(--night)). 글자 15px, 여백 12px, 폭은 블록에 맞게(가로 스크롤 없게).
  기능 설명 글은 넣지 않는다(버튼·칸 이름·상태만).`,
  ].filter(Boolean).join("\n");
  const shape = `{"title":"페이지 이름","blocks":[{"kind":"voice|chat|notes|checklist|team|projects|shortcut|custom|status|coordinator|threads|thread|outputs|jobs","title":"블록 이름","size":"full|half","tone":"plain|accent","h":1|2|3,"share":"members|public","target":"(shortcut만)","html":"(custom만)"}]}`;
  return [
    kind === "card"
      ? `너는 프로젝트 협업 공간을 꾸미는 에이전트다. 멤버의 요청에 맞게 페이지 하나를 블록으로 짠다.`
      : `너는 개인 프로필 페이지를 꾸미는 에이전트다. 주인의 요청에 맞게 페이지 하나를 블록으로 짠다.`,
    (kind === "card" ? `프로젝트: ${project.title} — ${project.problem}` : `주인: ${project.title}`).slice(0, 400),
    `쓸 수 있는 블록:\n${catalog}`,
    `share: 공간을 공개로 켰을 때 멤버가 아닌 사람에게도 보일 블록만 "public"(요청에 공개·외부·누구나가 있을 때), 나머지는 "members".`,
    `규칙: 카탈로그 블록으로 되는 것은 카탈로그로(직접 코드보다 먼저). 블록 ${SPACE_LIMITS.blocks}개 이하. size half는 넓은 화면에서 둘이 한 줄. 이름은 짧은 한국어.`,
    current ? `지금 페이지(이것을 요청대로 고친 전체 페이지를 돌려준다. 남길 블록은 id를 그대로):\n${JSON.stringify(current).slice(0, 30_000)}` : `새 페이지를 만든다.`,
    `요청: ${ask}`,
    `답은 JSON 하나만, 다른 글 없이: ${shape}`,
  ].join("\n\n");
}

/** AI 답 → 페이지. JSON을 못 찾거나 모양이 틀리면 null. */
export function parseGenerated(answer: string, prompt: string, rand: () => string, keepId?: string): SpacePage | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(answer.slice(start, end + 1));
  } catch {
    return null;
  }
  const cleaned = cleanPage({ ...(raw as object), id: keepId, from: "agent", prompt }, keepId ?? `p-${rand()}`.slice(0, 24), rand);
  if (!cleaned.ok || cleaned.value.blocks.length === 0) return null;
  return cleaned.value;
}

// ── 블록 데이터 ──

export type ChecklistItem = { id: string; text: string; done: boolean };
export type BlockData = { notes?: string; items?: ChecklistItem[]; kv?: Record<string, unknown>; at: number; by: string };

export function cleanNotes(value: unknown): Clean<string> {
  if (typeof value !== "string") return { ok: false, error: "BAD_DATA" };
  return value.length > SPACE_LIMITS.notes ? { ok: false, error: "TOO_LONG" } : { ok: true, value };
}

export function cleanItems(value: unknown, rand: () => string): Clean<ChecklistItem[]> {
  if (!Array.isArray(value)) return { ok: false, error: "BAD_DATA" };
  if (value.length > SPACE_LIMITS.checklistItems) return { ok: false, error: "TOO_MANY_ITEMS" };
  const items: ChecklistItem[] = [];
  for (const item of value) {
    const raw = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const t = text(raw.text, SPACE_LIMITS.checklistText);
    if (!t) continue;
    items.push({ id: typeof raw.id === "string" && ID_RE.test(raw.id) ? raw.id : rand().slice(0, 12), text: t, done: raw.done === true });
  }
  return { ok: true, value: items };
}

/** 직접 코드 블록의 mole.set — 키 하나 바꾸고 전체 크기를 본다. undefined면 지움. */
export function setKv(kv: Record<string, unknown>, key: unknown, value: unknown): Clean<Record<string, unknown>> {
  if (typeof key !== "string" || !key || key.length > 80) return { ok: false, error: "BAD_KEY" };
  const next = { ...kv };
  if (value === undefined || value === null) delete next[key];
  else next[key] = value;
  if (JSON.stringify(next).length > SPACE_LIMITS.data) return { ok: false, error: "TOO_LONG" };
  return { ok: true, value: next };
}

// ── 블록 채팅 ──

export type SpaceChatMessage = { id: string; author: string; text: string; at: number };

export function postSpaceChat(list: SpaceChatMessage[], input: { id: string; author: string; text: unknown; now: number }): Clean<{ list: SpaceChatMessage[]; message: SpaceChatMessage }> {
  const body = typeof input.text === "string" ? input.text.trim().slice(0, SPACE_LIMITS.chatText) : "";
  if (!body) return { ok: false, error: "EMPTY_TEXT" };
  const last = [...list].reverse().find((m) => m.author === input.author);
  if (last && input.now - last.at < 800) return { ok: false, error: "MEET_SLOW" };
  const message = { id: input.id, author: input.author, text: body, at: input.now };
  return { ok: true, value: { list: [...list, message].slice(-SPACE_LIMITS.chatKeep), message } };
}

// ── 통화(WebRTC 여러 명 서로 잇기, 신호는 서버를 거쳐 1.5초마다) ──

export const VOICE = {
  /** 이만큼 소식이 없으면 나간 것으로. */
  aliveMs: 12_000,
  /** 한 통화 최대 인원(서로 다 잇는 방식이라 작게). */
  max: 8,
  signalMax: 24_000,
} as const;

export type VoicePeer = { name: string; at: number; muted: boolean; joinedAt: number };
export type VoiceRoster = Record<string, VoicePeer>;

export function aliveRoster(roster: VoiceRoster, now: number): VoiceRoster {
  return Object.fromEntries(Object.entries(roster).filter(([, p]) => now - p.at < VOICE.aliveMs));
}

/** 들어가기·살아 있음 알림. 꽉 찼으면 FULL. */
export function touchRoster(roster: VoiceRoster, me: string, input: { name: string; muted: boolean; now: number }): Clean<VoiceRoster> {
  const alive = aliveRoster(roster, input.now);
  if (!alive[me] && Object.keys(alive).length >= VOICE.max) return { ok: false, error: "VOICE_FULL" };
  return { ok: true, value: { ...alive, [me]: { name: input.name, muted: input.muted, at: input.now, joinedAt: alive[me]?.joinedAt ?? input.now } } };
}

/** 둘 중 누가 먼저 연결을 청하나(offer) — 계정 id가 작은 쪽. 양쪽이 같은 답을 낸다. */
export function offerer(a: string, b: string): string {
  return a < b ? a : b;
}

export type VoiceSignal = { from: string; type: "offer" | "answer" | "ice" | "bye"; data: unknown };

export function cleanSignal(from: string, input: Record<string, unknown>): Clean<VoiceSignal> {
  const type = input.type;
  if (type !== "offer" && type !== "answer" && type !== "ice" && type !== "bye") return { ok: false, error: "BAD_SIGNAL" };
  const data = input.data ?? null;
  if (JSON.stringify(data).length > VOICE.signalMax) return { ok: false, error: "BAD_SIGNAL" };
  return { ok: true, value: { from, type, data } };
}
