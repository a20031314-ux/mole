import { cardStatusAt, type CardCategory, type CardLookKind, type IdeaCard } from "../ideas/rules.ts";
import { structureImage, type Room } from "../ideas/room.ts";
import { readCard, readCards } from "./ideasStore.ts";
import { peekRooms, readRoom, readStructure, webCardIds } from "./roomStore.ts";
import { rankRequests } from "../ideas/requests.ts";
import { isLive } from "../ideas/meeting.ts";
import { listRequests, readTried } from "./requestStore.ts";
import { readMeeting } from "./meetingStore.ts";
import { readRound } from "./roundStore.ts";
import { readChat } from "./publicChatStore.ts";
import { readIntro } from "./introStore.ts";
import { introView, type IntroView } from "../ideas/intro.ts";

/**
 * 웹 둘러보기(/w)용 공개 카드 — 방에서 "웹에 공개"를 켠 카드만, 보관된 카드는 빼고.
 * 사람 이름·계정은 내보내지 않는다(자리 수·진행 기록·대기 명단 수만). 가게 안(runWithTenant)에서 부른다.
 */
export type WebCard = {
  id: string;
  title: string;
  problem: string;
  status: "forming" | "started";
  roles: { name: string; need: number; filled: number }[];
  /** 빈 자리 수. */
  open: number;
  members: number;
  waitlist: number;
  /** "self"(이 서비스) · https 주소 · "". */
  demo: string;
  doneTasks: number;
  /** 최근 진행(이름 없이). */
  progress: { kind: string; text: string; at: number }[];
  at: number;
  /** 카드 모양. image = 그림 버전("" = 그림 없음 → 이름 첫 글자 타일). */
  look: { kind: CardLookKind; image: string; line: string; category: CardCategory };
};

export type WebSort = "new" | "open" | "want";
export const WEB_SORTS: readonly { id: WebSort; label: string }[] = [
  { id: "new", label: "새로운 순" },
  { id: "open", label: "빈 자리 많은 순" },
  { id: "want", label: "써보고 싶어요 순" },
];

export function webCardOf(card: IdeaCard, room: Room | null, now: number): WebCard | null {
  const status = cardStatusAt(card, now);
  if (!room?.web || status === "archived") return null;
  const roles = card.roles.map((r) => ({ name: r.name, need: r.need, filled: r.members.length }));
  return {
    id: card.id,
    title: card.title,
    problem: card.problem,
    status,
    roles,
    open: roles.reduce((n, r) => n + Math.max(0, r.need - r.filled), 0),
    members: new Set(card.roles.flatMap((r) => r.members)).size,
    waitlist: room.waitlist.length,
    demo: room.demoUrl === "self" || room.demoUrl.startsWith("https://") ? room.demoUrl : "",
    doneTasks: room.tasks.filter((t) => t.status === "done").length,
    progress: room.timeline
      .filter((e) => e.kind !== "note")
      .slice(-6)
      .reverse()
      .map((e) => ({ kind: e.kind, text: e.text, at: e.at })),
    at: card.at,
    look: { kind: card.look?.kind ?? "icon", image: card.look?.image ?? "", line: card.look?.line ?? "", category: card.look?.category ?? "etc" },
  };
}

/** 공개 카드 목록 하나(모집 중·진행 중을 나누지 않음): 찾는 말(이름·한 줄·문제) · 분류로 거르고 정렬. */
export async function webCards(
  options: { q?: string; category?: CardCategory | ""; sort?: WebSort } = {},
  now = Date.now(),
): Promise<WebCard[]> {
  const ids = await webCardIds();
  const [cards, rooms] = await Promise.all([readCards(ids), peekRooms(ids)]);
  const out = cards.flatMap((card, i) => {
    const view = card ? webCardOf(card, rooms[i], now) : null;
    return view ? [view] : [];
  });
  const q = (options.q ?? "").trim().toLowerCase();
  const rows = out.filter(
    (c) => (!options.category || c.look.category === options.category) && (!q || `${c.title} ${c.look.line} ${c.problem}`.toLowerCase().includes(q)),
  );
  const sort = options.sort ?? "new";
  return rows.sort((a, b) => (sort === "open" ? b.open - a.open : sort === "want" ? b.waitlist - a.waitlist : 0) || b.at - a.at);
}

export async function webCard(id: string, now = Date.now()): Promise<WebCard | null> {
  const card = await readCard(id);
  if (!card) return null;
  const [room] = await peekRooms([card.id]);
  return webCardOf(card, room, now);
}

/** 프로젝트 페이지: 지금 회의, 고르는 중인 후보, 업데이트, 구조도 화면, 공개 채팅 미리보기(이름 없이). 요청 상위 3개도(멤버 방·다른 화면용). */
export type WebCardExtras = {
  requests: { text: string; likes: number; same: number; bug: boolean }[];
  openRequests: number;
  meeting: { title: string } | null;
  /** 고르는 중인 후보(열린 라운드). */
  round: { title: string; candidates: number } | null;
  /** 업데이트: 반영·결정·회의 최근 8개. */
  updates: { kind: string; text: string; at: number }[];
  /** 구조도 화면(보기 전용, 캡처 주소를 풀어서). */
  screens: { id: string; label: string; image: string; parts: { id: string; label: string; parent: string | null; kind: "screen" | "part" }[] }[];
  /** 공개 채팅 최근 5개(이름 없이, 숨긴 글 빼고) · 전체 수. */
  chat: { text: string; suggest: boolean; at: number }[];
  chatCount: number;
  /** 서비스 소개(숨긴 기능 빼고). 사용샷 주소는 /api/ideas/shot…(가게 t는 페이지가 붙임). */
  intro: IntroView;
};

export async function webCardExtras(id: string, now = Date.now()): Promise<WebCardExtras> {
  const [list, tried, meeting, round, room, structure, chat, intro, card] = await Promise.all([
    listRequests(id),
    readTried(id),
    readMeeting(id),
    readRound(id, now),
    readRoom(id),
    readStructure(id),
    readChat(id),
    readIntro(id),
    readCard(id),
  ]);
  const source = room.structureUrl;
  const img = (image: string) => structureImage(room, image);
  const shown = chat.filter((m) => !m.hidden);
  const open = rankRequests(list, tried, now).filter((r) => r.request.status === "open" || r.request.status === "taken");
  const screens = source && structure?.screens ? structure.screens.map((sc) => ({ id: sc.id, label: sc.label, image: img(sc.image), parts: (sc.parts ?? []).map((p) => ({ id: p.id, label: p.label, parent: p.parent ?? null, kind: p.kind ?? "part" })) })) : [];
  return {
    intro: introView(
      { title: card?.title ?? "", problem: card?.problem ?? "", demoUrl: room.demoUrl, structure: structure ? { features: structure.features, screens: structure.screens ?? [] } : null, repoImages: Object.fromEntries(screens.map((s) => [s.id, s.image])), source: room.structureUrl === "auto" ? room.setup.auto.source : room.structureUrl },
      intro,
      (screen, kind, v) => `/api/ideas/shot?c=${id}&s=${encodeURIComponent(screen)}&k=${kind}&v=${v}`,
    ),
    requests: open.slice(0, 3).map((r) => ({ text: r.request.text, likes: r.request.likes.length, same: r.children.length, bug: r.request.kind === "bug" })),
    openRequests: open.length,
    meeting: isLive(meeting) ? { title: meeting.title } : null,
    round: round?.status === "open" ? { title: round.title, candidates: round.candidates.length } : null,
    updates: room.timeline
      .filter((e) => e.kind === "merge" || e.kind === "decision" || e.kind === "note")
      .slice(-8)
      .reverse()
      .map((e) => ({ kind: e.kind, text: e.text, at: e.at })),
    screens,
    chat: shown.slice(-5).map((m) => ({ text: m.text, suggest: m.kind === "suggest", at: m.at })),
    chatCount: shown.length,
  };
}
