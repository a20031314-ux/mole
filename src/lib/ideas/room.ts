/**
 * 프로젝트 방(`ideas` 모듈) — 카드 멤버가 같이 일하는 곳. 순수 함수만.
 *
 * 노션·디스코드·GitHub를 다시 만들지 않는다. 방은 연결과 기록을 맡는다:
 * - 대화, 할 일(영역·담당·상태), 결정 기록, 링크 모음
 * - 작업 영역: 카드의 역할 자리가 곧 영역. 영역마다 저장소 경로를 적으면 CODEOWNERS를 만들어 준다
 * - GitHub 웹훅(방마다 비밀 값): PR 열림·합쳐짐, 배포 미리보기 → 방에 표시, 합쳐지면 공개 타임라인·기여 기록
 * - 공개: 멤버가 아니어도 타임라인과 "써보고 싶어요" 대기 명단을 본다
 */

import { emptySetup, type RoomSetup } from "./setup.ts";

export type TaskStatus = "todo" | "doing" | "done";
export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "doing", "done"];

export type RoomTask = {
  id: string;
  title: string;
  /** 영역 = 카드 역할 id. "" = 공용. */
  area: string;
  assignee: string | null;
  status: TaskStatus;
  /** 이 할 일의 PR(웹훅이 브랜치 이름으로 이어 줌). */
  pr: { number: number; url: string; state: "open" | "merged" | "closed"; preview: string | null } | null;
  at: number;
  doneAt: number | null;
};

/** 대화에 붙인 구조도 대상(화면·구역·기능·동작). "이걸 고치자"를 어디에 대해 말하는지. */
export type RoomRef = { kind: RefKind; id: string; label: string };
export type RefKind = "screen" | "part" | "feature" | "action";
export const REF_KINDS: readonly RefKind[] = ["screen", "part", "feature", "action"];
export type RoomMessage = { id: string; author: string; text: string; at: number; ref?: RoomRef };
export type RoomDecision = { id: string; author: string; text: string; at: number };
export type RoomLink = { id: string; label: string; url: string };

/** 공개 타임라인 한 줄. kind로 아이콘·문구를 고른다. */
export type TimelineEntry = {
  id: string;
  kind: "start" | "task" | "decision" | "merge" | "note";
  text: string;
  /** 기여한 계정(없으면 null — GitHub 사용자를 멤버와 못 이은 경우). */
  account: string | null;
  at: number;
};

export type PullRequestRow = {
  number: number;
  title: string;
  url: string;
  login: string;
  branch: string;
  state: "open" | "merged" | "closed";
  preview: string | null;
  at: number;
};

export type Room = {
  cardId: string;
  /** 영역(역할 id) → 저장소 경로들(CODEOWNERS용). */
  paths: Record<string, string[]>;
  /** 계정 → GitHub 아이디. */
  github: Record<string, string>;
  /** "owner/name". */
  repo: string;
  /** 웹훅 서명 비밀 값(멤버에게만 보임). */
  secret: string;
  tasks: RoomTask[];
  decisions: RoomDecision[];
  links: RoomLink[];
  prs: PullRequestRow[];
  timeline: TimelineEntry[];
  /** 써보고 싶어요 대기 명단(계정). */
  waitlist: string[];
  /** 구조도 원본 주소: "self"(이 서비스의 /structure.json) 또는 raw.githubusercontent.com 주소. "" = 없음. */
  structureUrl: string;
  /** 구조도 블록 id(기능 id · 기능.동작 · screen.화면 id) → 맡은 계정. */
  owners: Record<string, string>;
  /** 데모 주소: "self"(이 서비스) 또는 https 주소. "" = 없음. */
  demoUrl: string;
  /** 웹 둘러보기(/w)에 공개 — 카드 만든 사람이 켠다. 공개해도 사람 이름은 내보내지 않는다. */
  web: boolean;
  /** 시작 단계(편집 환경 → 저장소 → 데모 → 구조도) — setup.ts. */
  setup: RoomSetup;
};

export const ROOM_LIMITS = {
  message: 1000,
  messages: 500,
  task: 120,
  tasks: 300,
  decision: 300,
  decisions: 300,
  linkLabel: 40,
  links: 30,
  paths: 20,
  path: 120,
  prs: 100,
  timeline: 500,
} as const;

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export function emptyRoom(cardId: string, secret: string): Room {
  return { cardId, paths: {}, github: {}, repo: "", secret, tasks: [], decisions: [], links: [], prs: [], timeline: [], waitlist: [], structureUrl: "", owners: {}, demoUrl: "", web: false, setup: emptySetup() };
}

const squash = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function cleanTaskTitle(value: unknown): Clean<string> {
  const title = squash(value, ROOM_LIMITS.task);
  return title ? { ok: true, value: title } : { ok: false, error: "EMPTY_TEXT" };
}

/** http(s) 주소만. 이름이 비면 주소의 호스트. */
export function cleanLink(input: Record<string, unknown>): Clean<{ label: string; url: string }> {
  const raw = typeof input.url === "string" ? input.url.trim() : "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "BAD_URL" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "BAD_URL" };
  return { ok: true, value: { label: squash(input.label, ROOM_LIMITS.linkLabel) || url.host, url: url.toString() } };
}

/** "owner/name"만. GitHub 주소를 붙여 넣어도 받아 준다. */
export function cleanRepo(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "") : "";
  if (raw === "") return { ok: true, value: "" };
  return /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(raw) ? { ok: true, value: raw } : { ok: false, error: "BAD_REPO" };
}

/** GitHub 아이디: 영문·숫자·하이픈, 39자. */
export function cleanGithubLogin(value: unknown): Clean<string> {
  const login = typeof value === "string" ? value.trim().replace(/^@/, "") : "";
  if (login === "") return { ok: true, value: "" };
  return /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login) ? { ok: true, value: login } : { ok: false, error: "BAD_LOGIN" };
}

/** 저장소 경로 목록: 줄·쉼표로 나눔, 앞 / 붙임, 공백·.. 금지. */
export function cleanPaths(value: unknown): Clean<string[]> {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[\n,]/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const path = item.trim();
    if (!path) continue;
    if (path.length > ROOM_LIMITS.path || /\s/.test(path) || path.includes("..")) return { ok: false, error: "BAD_PATH" };
    const normal = path.startsWith("/") ? path : `/${path}`;
    if (!out.includes(normal)) out.push(normal);
    if (out.length >= ROOM_LIMITS.paths) break;
  }
  return { ok: true, value: out };
}

/** 할 일 브랜치 이름: t/<할 일 id 앞 6자>-<제목에서 영문·숫자>. 웹훅은 t/<id6>로 할 일을 찾는다. */
export function branchFor(task: { id: string; title: string }): string {
  const slug = task.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
  return `t/${task.id.slice(0, 6)}${slug ? `-${slug}` : ""}`;
}

export function taskForBranch(tasks: RoomTask[], branch: string): RoomTask | null {
  const match = /^t\/([0-9a-f]{6})/.exec(branch);
  return match ? (tasks.find((t) => t.id.startsWith(match[1])) ?? null) : null;
}

/**
 * CODEOWNERS 글: 영역마다 경로 × 그 역할 멤버의 GitHub 아이디. 아이디가 없는 영역은 주석으로 남긴다.
 * 맨 위 기본 줄(*)은 카드 만든 사람.
 */
export function codeownersText(
  roles: { id: string; name: string; members: string[] }[],
  room: Pick<Room, "paths" | "github">,
  creator: string,
): string {
  const at = (account: string) => (room.github[account] ? `@${room.github[account]}` : null);
  const lines = ["# 프로젝트 방에서 만든 CODEOWNERS — 영역 담당자의 승인이 있어야 합쳐진다"];
  const lead = at(creator);
  if (lead) lines.push(`* ${lead}`);
  for (const role of roles) {
    const paths = room.paths[role.id] ?? [];
    if (paths.length === 0) continue;
    const owners = role.members.map(at).filter((x): x is string => x !== null);
    lines.push("", `# ${role.name}`);
    for (const path of paths) lines.push(owners.length > 0 ? `${path} ${owners.join(" ")}` : `# ${path} (GitHub 아이디 없음)`);
  }
  return `${lines.join("\n")}\n`;
}

/** 멤버별 기여 수: 합쳐진 PR · 끝낸 할 일 · 결정 기록. 타임라인에서 센다. */
export function contributionsOf(timeline: TimelineEntry[]): Record<string, { merge: number; task: number; decision: number }> {
  const out: Record<string, { merge: number; task: number; decision: number }> = {};
  for (const entry of timeline) {
    if (!entry.account || (entry.kind !== "merge" && entry.kind !== "task" && entry.kind !== "decision")) continue;
    out[entry.account] ??= { merge: 0, task: 0, decision: 0 };
    out[entry.account][entry.kind] += 1;
  }
  return out;
}

/** GitHub 아이디 → 계정(대소문자 무시). */
export function accountForLogin(room: Pick<Room, "github">, login: string): string | null {
  const lower = login.toLowerCase();
  return Object.entries(room.github).find(([, value]) => value.toLowerCase() === lower)?.[0] ?? null;
}

// ── 구조도 ──

/** 구조도 원본 주소: "self" 또는 GitHub raw 주소(https://raw.githubusercontent.com/…/structure.json)만 — 서버가 아무 주소나 가져오지 않게. */
export function cleanStructureUrl(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (raw === "" || raw === "self") return { ok: true, value: raw };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: "BAD_URL" };
  }
  if (url.protocol !== "https:" || url.hostname !== "raw.githubusercontent.com" || !url.pathname.endsWith(".json")) return { ok: false, error: "BAD_URL" };
  return { ok: true, value: url.toString() };
}

/** 대화에 붙일 대상. 모양이 틀리면 null(대상 없이 보냄). */
export function cleanRef(value: unknown): RoomRef | null {
  const r = value as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  const kind = REF_KINDS.find((k) => k === r.kind);
  const id = typeof r.id === "string" && /^[a-z][\w.-]{0,80}$/.test(r.id) ? r.id : "";
  const label = squash(r.label, 40);
  return kind && id && label ? { kind, id, label } : null;
}

/** 데모 주소: "self" 또는 https(로컬·내부 주소 막지 않음 — 서버가 가져오지 않고 화면 안 창으로만 연다). */
export function cleanDemoUrl(value: unknown): Clean<string> {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw === "self") return { ok: true, value: raw };
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? { ok: true, value: url.toString() } : { ok: false, error: "BAD_URL" };
  } catch {
    return { ok: false, error: "BAD_URL" };
  }
}

/**
 * 구조도 화면 캡처(structure.json의 상대 경로 structure/screens/<id>.png) → 보이는 주소.
 * self = 이 서비스, https 주소 = 그 파일 옆, auto(저장소에서 가져온 structure.json) = 그 커밋의 public/ 옆.
 */
export function structureImage(room: Pick<Room, "structureUrl" | "repo" | "setup">, image: string): string {
  const source = room.structureUrl;
  if (!image || !source) return "";
  if (source === "self") return `/${image}`;
  if (source === "auto") return room.repo && room.setup.auto.source === "file" ? `https://raw.githubusercontent.com/${room.repo}/${room.setup.auto.sha || "HEAD"}/public/${image}` : "";
  return source.slice(0, source.lastIndexOf("/") + 1) + image;
}

export type StructureScreenView = {
  id: string;
  label: string;
  /** 이 화면을 켜는 기능(모듈) id. null = 늘 있는 화면. */
  feature: string | null;
  /** 구조도 원본 옆 상대 경로(structure/screens/<id>.png). "" = 캡처 없음. */
  image: string;
  /** 데모에서 이 화면을 여는 쿼리(`?tab=ideas`). 데모 주소에 덧붙인다. "" = 못 엶. */
  open: string;
  /** 화면 안 구역 트리. parent = 품은 구역 id(null = 맨 위), kind "screen" = 따로 열리는 하위 화면. 부모가 자식보다 앞. */
  parts: { id: string; label: string; path: string; actions: string[]; parent: string | null; kind: "screen" | "part" }[];
};

/** 가져온 구조 JSON의 screens(화면 20개·구역 40개·구역당 동작 40개까지). 없으면 빈 배열. parent가 앞에 없는 구역은 맨 위로. */
export function cleanScreens(value: unknown): StructureScreenView[] {
  const screens = (value as { screens?: unknown })?.screens;
  if (!Array.isArray(screens)) return [];
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const idOk = (v: string) => /^[a-z][\w.-]{0,60}$/.test(v);
  return screens.slice(0, 20).flatMap((raw) => {
    const r = raw as Record<string, unknown>;
    const id = s(r.id, 40);
    if (!idOk(id)) return [];
    const feature = typeof r.feature === "string" && idOk(r.feature) ? r.feature : null;
    const image = s(r.image, 120);
    const seenParts = new Set<string>();
    const parts = (Array.isArray(r.parts) ? r.parts.slice(0, 40) : []).flatMap((p) => {
      const q = p as Record<string, unknown>;
      const pid = s(q.id, 80);
      if (!idOk(pid) || seenParts.has(pid)) return [];
      seenParts.add(pid);
      const actions = (Array.isArray(q.actions) ? q.actions.slice(0, 40) : []).filter((a): a is string => typeof a === "string" && idOk(a));
      const parent = typeof q.parent === "string" && seenParts.has(q.parent) && q.parent !== pid ? q.parent : null;
      return [{ id: pid, label: s(q.label, 40) || pid, path: s(q.path, 200), actions, parent, kind: q.kind === "screen" ? ("screen" as const) : ("part" as const) }];
    });
    const open = s(r.open, 120);
    return [{ id, label: s(r.label, 40) || id, feature, image: /^structure\/screens\/[\w-]+\.png$/.test(image) ? image : "", open: /^(?:\/[\w.~\-/]*)?(?:\?[\w.~-]+=[\w.~-]*(?:&[\w.~-]+=[\w.~-]*)*)?$/.test(open) ? open : "", parts }];
  });
}

export type StructureFeatureView = {
  id: string;
  label: string;
  summary: string;
  description: string;
  tabs: { id: string; label: string }[];
  actions: { id: string; name: string; label: string; args: string; result: string; note: string; admin: boolean }[];
  links: { to: string; kind: string; label: string }[];
  files: { kind: string; path: string }[];
};

/** 가져온 구조 JSON을 모양대로 걸러 낸다(모르는 칸·잘못된 값은 버림, 기능 60개·동작 80개·파일 30개까지). */
export function cleanStructure(value: unknown): StructureFeatureView[] | null {
  const features = (value as { features?: unknown })?.features;
  if (!Array.isArray(features)) return null;
  const s = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : "");
  const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);
  return features.slice(0, 60).flatMap((raw) => {
    const f = raw as Record<string, unknown>;
    const id = s(f.id, 40);
    if (!/^[a-z][\w-]*$/.test(id)) return [];
    return [
      {
        id,
        label: s(f.label, 60) || id,
        summary: s(f.summary),
        description: s(f.description, 500),
        tabs: arr(f.tabs, 10).map((t) => ({ id: s((t as Record<string, unknown>).id, 40), label: s((t as Record<string, unknown>).label, 40) })),
        actions: arr(f.actions, 80).map((a) => {
          const r = a as Record<string, unknown>;
          return { id: s(r.id, 80), name: s(r.name, 40), label: s(r.label, 40), args: s(r.args, 120), result: s(r.result, 120), note: s(r.note, 200), admin: r.admin === true };
        }),
        links: arr(f.links, 20).map((l) => {
          const r = l as Record<string, unknown>;
          return { to: s(r.to, 40), kind: s(r.kind, 20), label: s(r.label, 40) };
        }),
        files: arr(f.files, 30).map((x) => {
          const r = x as Record<string, unknown>;
          return { kind: s(r.kind, 20), path: s(r.path, 200) };
        }),
      },
    ];
  });
}
