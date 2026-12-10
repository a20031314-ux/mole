import { cardStatusAt, type IdeaCard } from "../ideas/rules.ts";
import type { Room } from "../ideas/room.ts";
import { readCard, readCards } from "./ideasStore.ts";
import { peekRooms, webCardIds } from "./roomStore.ts";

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
};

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
  };
}

/** 공개 카드 목록: 모집 중(빈 자리 많은 순) 먼저, 그다음 진행 중. */
export async function webCards(now = Date.now()): Promise<WebCard[]> {
  const ids = await webCardIds();
  const [cards, rooms] = await Promise.all([readCards(ids), peekRooms(ids)]);
  const out = cards.flatMap((card, i) => {
    const view = card ? webCardOf(card, rooms[i], now) : null;
    return view ? [view] : [];
  });
  return out.sort((a, b) => (a.status === b.status ? b.open - a.open || b.at - a.at : a.status === "forming" ? -1 : 1));
}

export async function webCard(id: string, now = Date.now()): Promise<WebCard | null> {
  const card = await readCard(id);
  if (!card) return null;
  const [room] = await peekRooms([card.id]);
  return webCardOf(card, room, now);
}
