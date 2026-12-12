/**
 * 포트폴리오 — 프로필을 "제 mole을 방문하세요" 한 줄로 쓰는 규칙(브라우저·서버 공용, 저장 없음).
 * - 공개 주소: `/@<주소 이름>`(가게 안에서 하나) — 주인이 정하고, 웹 공개를 켜야 로그인 없이 열린다.
 * - 이력: 쓴 글이 아니라 기록에서 센다 — 프로젝트마다 역할·맡은 화면·합친 PR·끝낸 할 일·결정·회의 참여·데모 공개.
 * - 연락하기: 방명록(공개)과 달리 주인만 보는 글. 방문: 로그인한 사람은 하루 한 번 이름으로, 웹은 수만.
 */
import type { CardStatus, IdeaCard } from "./rules.ts";
import type { Room } from "./room.ts";
import type { MeetingRecord } from "./meeting.ts";

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export type ProfileSettings = {
  /** 공개 주소 이름(`/@<handle>`). "" = 아직 없음. */
  handle: string;
  /** 로그인 없이 웹에서 열림(주소 이름이 있어야). */
  web: boolean;
  /** 연락하기 받기. */
  contact: boolean;
};

export const PORTFOLIO_LIMITS = { contactText: 500, reach: 80, contacts: 100, visits: 100, contactsPerDay: 3 } as const;

const RESERVED = new Set(["admin", "ops", "api", "w", "u", "me", "mole", "help", "install", "login", "settings", "null", "undefined"]);

export function defaultSettings(): ProfileSettings {
  return { handle: "", web: false, contact: true };
}

/** 주소 이름: 영문 소문자·숫자·밑줄, 3~20자, 글자나 숫자로 시작. "" = 지우기. */
export function cleanHandle(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim().toLowerCase().replace(/^@/, "") : "";
  if (raw === "") return { ok: true, value: "" };
  if (!/^[a-z0-9][a-z0-9_]{2,19}$/.test(raw)) return { ok: false, error: "BAD_HANDLE" };
  if (RESERVED.has(raw)) return { ok: false, error: "HANDLE_TAKEN" };
  return { ok: true, value: raw };
}

export function cleanSettings(input: Record<string, unknown>, current: ProfileSettings): Clean<ProfileSettings> {
  let handle = current.handle;
  if ("handle" in input) {
    const cleaned = cleanHandle(input.handle);
    if (!cleaned.ok) return cleaned;
    handle = cleaned.value;
  }
  const web = typeof input.web === "boolean" ? input.web : current.web;
  const contact = typeof input.contact === "boolean" ? input.contact : current.contact;
  return { ok: true, value: { handle, web: handle ? web : false, contact } };
}

export type ContactInput = { text: string; reach: string };

export function cleanContact(input: Record<string, unknown>): Clean<ContactInput> {
  const text = typeof input.text === "string" ? input.text.trim().slice(0, PORTFOLIO_LIMITS.contactText) : "";
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  const reach = typeof input.reach === "string" ? input.reach.replace(/\s+/g, " ").trim().slice(0, PORTFOLIO_LIMITS.reach) : "";
  return { ok: true, value: { text, reach } };
}

/** 이력 한 줄(프로젝트 하나). 숫자는 이 사람 것만. */
export type RecordRow = {
  id: string;
  title: string;
  status: CardStatus;
  /** 들어간 역할 이름(만든 사람이면 앞에 "만듦"). */
  role: string;
  made: boolean;
  screens: number;
  merges: number;
  tasks: number;
  decisions: number;
  meetings: number;
  /** 데모가 있음(써 볼 수 있음). */
  demo: boolean;
  /** 구조도가 있음. */
  structure: boolean;
  /** 웹 공개 카드(`/w/<카드>`로 이을 수 있음). */
  web: boolean;
  at: number;
};

export type RecordTotals = { projects: number; screens: number; merges: number; tasks: number; decisions: number; meetings: number; demos: number; ideas: number };

/** 카드·방·회의 기록에서 그 사람 이력을 센다. 보관된(모집 실패) 카드는 뺀다. */
export function recordOf(
  account: string,
  cards: IdeaCard[],
  rooms: (Room | null)[],
  meetings: MeetingRecord[][],
  ideas: number,
  statusOf: (card: IdeaCard) => CardStatus,
): { rows: RecordRow[]; totals: RecordTotals } {
  const rows: RecordRow[] = [];
  cards.forEach((card, i) => {
    const status = statusOf(card);
    if (status === "archived") return;
    const room = rooms[i];
    const timeline = room?.timeline ?? [];
    const mine = (kind: string) => timeline.filter((t) => t.kind === kind && t.account === account).length;
    const role = card.roles.find((r) => r.members.includes(account))?.name ?? "";
    rows.push({
      id: card.id,
      title: card.title,
      status,
      role,
      made: card.creator === account,
      screens: Object.entries(room?.owners ?? {}).filter(([ref, who]) => who === account && ref.startsWith("screen.")).length,
      merges: mine("merge"),
      tasks: mine("task"),
      decisions: mine("decision"),
      meetings: (meetings[i] ?? []).filter((m) => m.people?.includes(account)).length,
      demo: Boolean(room?.demoUrl),
      structure: Boolean(room?.structureUrl),
      web: Boolean(room?.web),
      at: card.at,
    });
  });
  rows.sort((a, b) => Number(b.status === "started") - Number(a.status === "started") || b.at - a.at);
  const sum = (pick: (r: RecordRow) => number) => rows.reduce((n, r) => n + pick(r), 0);
  return {
    rows,
    totals: {
      projects: rows.length,
      screens: sum((r) => r.screens),
      merges: sum((r) => r.merges),
      tasks: sum((r) => r.tasks),
      decisions: sum((r) => r.decisions),
      meetings: sum((r) => r.meetings),
      demos: rows.filter((r) => r.demo).length,
      ideas,
    },
  };
}

/** 이력 숫자 칩(0은 뺌) — 화면·웹·명함 카드가 같은 순서로. */
export function totalsChips(t: RecordTotals): { label: string; n: number }[] {
  return [
    { label: "프로젝트", n: t.projects },
    { label: "데모", n: t.demos },
    { label: "화면", n: t.screens },
    { label: "합친 PR", n: t.merges },
    { label: "끝낸 할 일", n: t.tasks },
    { label: "결정", n: t.decisions },
    { label: "회의", n: t.meetings },
    { label: "아이디어", n: t.ideas },
  ].filter((c) => c.n > 0);
}

/** 한 줄 숫자(0은 뺌). */
export function rowChips(r: RecordRow): string[] {
  return [r.screens && `화면 ${r.screens}`, r.merges && `PR ${r.merges}`, r.tasks && `할 일 ${r.tasks}`, r.decisions && `결정 ${r.decisions}`, r.meetings && `회의 ${r.meetings}`].filter(
    (x): x is string => Boolean(x),
  );
}

/** 서울 날짜(방문 하루 한 번). */
export const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
