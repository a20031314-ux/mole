/**
 * 프로젝트 요청(`ideas` 모듈) — 누구나 남기고, 만드는 사람이 골라 맡는다. 순수 함수만.
 *
 * - 요청은 가게 회원 누구나(멤버가 아니어도). 구조도 대상(ref)을 붙일 수 있다(고치자).
 * - 비슷한 요청은 대표 요청 하나로 묶는다(parent). 묶인 요청은 대표 밑에 "같은 의견"으로 보인다.
 * - 순서: 오류·고정이 먼저, 그다음 점수. 점수 = 공감(데모를 써 본 사람은 2) + 묶인 의견(각 1 + 그 공감), 30일마다 반으로.
 * - 맡으면 방의 할 일이 생기고(브랜치 t/<id6>), 작업 요청서를 복사해 자기 에이전트에 붙인다.
 */

import { actionIndex, screensUsing } from "./structureView.ts";
import type { Clean, RoomRef, StructureFeatureView, StructureScreenView } from "./room.ts";

export type RequestKind = "change" | "bug";
export const REQUEST_KINDS: readonly RequestKind[] = ["change", "bug"];
export type RequestStatus = "open" | "taken" | "done" | "closed";
export const REQUEST_STATUSES: readonly RequestStatus[] = ["open", "taken", "done", "closed"];

export type RoomRequest = {
  id: string;
  author: string;
  text: string;
  kind: RequestKind;
  ref?: RoomRef;
  at: number;
  /** 공감한 계정. */
  likes: string[];
  /** 묶인 대표 요청 id. null = 대표(또는 혼자). */
  parent: string | null;
  pinned: boolean;
  status: RequestStatus;
  /** 맡은 계정 · 그때 만든 방 할 일. */
  taker: string | null;
  taskId: string | null;
};

export const REQUEST_LIMITS = { text: 500, requests: 500, perDay: 10, tried: 5000 } as const;
const DAY = 86_400_000;
const HALF_LIFE = 30 * DAY;

export function cleanRequestText(value: unknown): Clean<string> {
  const text =
    typeof value === "string"
      ? value
          .trim()
          .replace(/\n{3,}/g, "\n\n")
          .slice(0, REQUEST_LIMITS.text)
      : "";
  return text ? { ok: true, value: text } : { ok: false, error: "EMPTY_TEXT" };
}

/** 오늘(최근 24시간) 이 사람이 이 프로젝트에 남긴 요청 수. */
export function requestsToday(list: RoomRequest[], author: string, now: number): number {
  return list.filter((r) => r.author === author && now - r.at < DAY).length;
}

const likeWeight = (likes: string[], tried: ReadonlySet<string>) => likes.reduce((sum, a) => sum + (tried.has(a) ? 2 : 1), 0);

/** 대표 요청의 점수(묶인 의견 포함, 오래되면 줄어듦). */
export function requestScore(request: RoomRequest, children: RoomRequest[], tried: ReadonlySet<string>, now: number): number {
  const raw = likeWeight(request.likes, tried) + children.reduce((sum, c) => sum + 1 + likeWeight(c.likes, tried), 0);
  const age = Math.max(0, now - Math.max(request.at, ...children.map((c) => c.at)));
  return raw * 0.5 ** (age / HALF_LIFE);
}

export type RankedRequest = {
  request: RoomRequest;
  children: RoomRequest[];
  score: number;
  /** 대표와 묶인 의견에 공감한 사람(중복 없이) · 그중 데모를 써 본 사람. */
  people: number;
  triedPeople: number;
};

/**
 * 대표 요청 순서: 열린 것(open·taken) 먼저 — 그 안에서 고정 → 오류 → 점수 → 최근. 끝난 것(done·closed)은 뒤에 최근 순.
 * 대표가 없어진 묶음 요청은 혼자 선다.
 */
export function rankRequests(list: RoomRequest[], tried: ReadonlySet<string>, now: number): RankedRequest[] {
  const ids = new Set(list.map((r) => r.id));
  const tops = list.filter((r) => !r.parent || !ids.has(r.parent));
  const ranked = tops.map((request) => {
    const children = list.filter((c) => c.parent === request.id).sort((a, b) => b.at - a.at);
    const everyone = new Set([request, ...children].flatMap((r) => [r.author, ...r.likes]));
    return {
      request,
      children,
      score: requestScore(request, children, tried, now),
      people: everyone.size,
      triedPeople: [...everyone].filter((a) => tried.has(a)).length,
    };
  });
  const live = (r: RoomRequest) => r.status === "open" || r.status === "taken";
  return ranked.sort((a, b) => {
    const x = a.request;
    const y = b.request;
    if (live(x) !== live(y)) return live(x) ? -1 : 1;
    if (!live(x)) return y.at - x.at;
    if (x.pinned !== y.pinned) return x.pinned ? -1 : 1;
    if ((x.kind === "bug") !== (y.kind === "bug")) return x.kind === "bug" ? -1 : 1;
    return b.score - a.score || y.at - x.at;
  });
}

/** 묶기: 대표가 될 요청은 그 자체로 대표여야 하고(묶인 요청 밑으로 다시 묶지 않음), 자기 자신은 안 됨. 대표였던 요청을 묶으면 그 밑 의견도 같이 옮긴다. */
export function mergeRequests(list: RoomRequest[], id: string, into: string): Clean<RoomRequest[]> {
  const source = list.find((r) => r.id === id);
  if (!source) return { ok: false, error: "NOT_FOUND" };
  if (!into) return { ok: true, value: list.map((r) => (r.id === id ? { ...r, parent: null } : r)) };
  const target = list.find((r) => r.id === into);
  if (!target || target.parent || into === id) return { ok: false, error: "BAD_MERGE" };
  return { ok: true, value: list.map((r) => (r.id === id || r.parent === id ? { ...r, parent: into } : r)) };
}

/** 구조도 대상 → 관련 파일과 동작. 구조도가 없거나 대상을 못 찾으면 빈 목록. */
export function refContext(ref: RoomRef | undefined, structure: { features: StructureFeatureView[]; screens: StructureScreenView[] } | null): { files: string[]; actions: string[] } {
  const files = new Set<string>();
  const actions = new Set<string>();
  if (!ref || !structure) return { files: [], actions: [] };
  const featureFiles = (featureId: string) => structure.features.find((f) => f.id === featureId)?.files.forEach((f) => f.path && files.add(f.path));
  if (ref.kind === "feature") {
    featureFiles(ref.id);
    structure.features.find((f) => f.id === ref.id)?.actions.forEach((a) => actions.add(a.id));
  } else if (ref.kind === "action") {
    actions.add(ref.id);
    const hit = actionIndex(structure.features).get(ref.id);
    if (hit) featureFiles(hit.feature.id);
    for (const { part } of screensUsing(ref.id, structure.screens)) if (part.path) files.add(part.path);
  } else {
    const parts = ref.kind === "screen" ? (structure.screens.find((s) => s.id === ref.id)?.parts ?? []) : structure.screens.flatMap((s) => s.parts.filter((p) => p.id === ref.id));
    for (const part of parts) {
      if (part.path) files.add(part.path);
      part.actions.forEach((a) => actions.add(a));
    }
  }
  return { files: [...files].slice(0, 30), actions: [...actions].slice(0, 40) };
}

// ── AI 묶음 제안(카드 만든 사람이 보고 누르면 묶임 — AI가 바로 묶지 않는다) ──

export type MergeGroup = { into: string; ids: string[] };

/** 열린 대표 요청만 번호로. */
export function groupPrompt(project: string, open: RoomRequest[]): string {
  return [
    `프로젝트 "${project}"에 들어온 요청 목록입니다. 같은 것을 바라는 요청끼리 묶으세요.`,
    "규칙: 표현만 다르고 바라는 변경이 같을 때만 묶습니다. 비슷한 화면을 말해도 바라는 게 다르면 묶지 마세요. 묶음마다 대표로 가장 분명한 요청 하나를 고르세요. 묶을 게 없으면 빈 목록.",
    '답은 JSON만: {"groups":[{"into":대표 번호,"ids":[나머지 번호,...]}]}',
    "",
    ...open.map((r, i) => `[${i}] ${r.text.replace(/\n+/g, " ")}`),
  ].join("\n");
}

/** AI 답 → 묶음(번호를 id로, 한 요청은 한 묶음에만, 자기 자신 빼고). 틀리면 빈 목록. */
export function parseGroups(reply: string, open: RoomRequest[]): MergeGroup[] {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  if (!json) return [];
  let body: unknown;
  try {
    body = JSON.parse(json);
  } catch {
    return [];
  }
  const groups = (body as { groups?: unknown })?.groups;
  if (!Array.isArray(groups)) return [];
  const used = new Set<number>();
  const ok = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < open.length;
  return groups.flatMap((g) => {
    const r = g as { into?: unknown; ids?: unknown };
    if (!ok(r.into) || used.has(r.into)) return [];
    const into = r.into;
    const ids = (Array.isArray(r.ids) ? r.ids : []).filter((n): n is number => ok(n) && n !== into && !used.has(n));
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    used.add(into);
    unique.forEach((n) => used.add(n));
    return [{ into: open[into].id, ids: unique.map((n) => open[n].id) }];
  });
}

const REF_KIND: Record<RoomRef["kind"], string> = { screen: "화면", part: "구역", feature: "기능", action: "동작" };

/**
 * 작업 요청서(마크다운) — 만드는 사람이 복사해 자기 에이전트(Claude Code·Cursor 등)에 그대로 붙인다.
 * 사람 이름은 넣지 않는다(공감 수·써 본 사람 수만).
 */
export function briefText(input: { project: string; repo: string; branch: string | null; ranked: RankedRequest; context: { files: string[]; actions: string[] } }): string {
  const { request, children, people, triedPeople } = input.ranked;
  const lines = [`# 작업 요청 · ${input.project}`, "", `요청 번호: ${request.id.slice(0, 6)}${request.kind === "bug" ? " (오류)" : ""}`];
  if (input.repo) lines.push(`저장소: ${input.repo}`);
  if (input.branch) lines.push(`브랜치: ${input.branch}`);
  lines.push("", "## 요청", "", request.text);
  if (request.ref) lines.push("", `대상: ${REF_KIND[request.ref.kind]} · ${request.ref.label} (${request.ref.id})`);
  lines.push("", "## 근거", "", `- 공감·같은 의견을 낸 사람 ${people}명, 그중 데모를 써 본 사람 ${triedPeople}명`, `- 묶인 의견 ${children.length}개`);
  if (children.length > 0) {
    lines.push("", "## 같은 의견");
    for (const c of children.slice(0, 20)) lines.push("", `- ${c.text.replace(/\n+/g, " ")}`);
  }
  if (input.context.files.length > 0 || input.context.actions.length > 0) {
    lines.push("", "## 볼 곳");
    if (input.context.files.length > 0) lines.push("", "파일:", ...input.context.files.map((f) => `- ${f}`));
    if (input.context.actions.length > 0) lines.push("", "동작:", ...input.context.actions.map((a) => `- ${a}`));
  }
  lines.push(
    "",
    "## 올리는 법",
    "",
    `- ${input.branch ? `브랜치 ${input.branch}에서` : "새 브랜치에서"} 작업하고 PR을 연다. PR 설명 첫 줄에 요청 번호를 적는다.`,
    "- 저장소의 AGENTS.md(또는 CLAUDE.md) 지침을 따른다.",
    "- 이 요청과 관계없는 변경, 워크플로(.github/) 변경은 같은 PR에 넣지 않는다.",
    "- PR 설명에 무엇을, 왜 바꿨는지와 남은 것을 짧게 적는다.",
  );
  return `${lines.join("\n")}\n`;
}
