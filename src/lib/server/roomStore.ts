import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { kvGetJson, kvGetJsonMany, kvSetJson, kvZAdd, kvZRem, kvZRevRange } from "@community/core/server/kv.ts";
import {
  ROOM_LIMITS,
  TASK_STATUSES,
  accountForLogin,
  cleanGithubLogin,
  cleanLink,
  cleanPaths,
  cleanRepo,
  cleanDemoUrl,
  cleanRef,
  cleanScreens,
  cleanStructure,
  cleanStructureUrl,
  cleanTaskTitle,
  emptyRoom,
  taskForBranch,
  type Clean,
  type PullRequestRow,
  type Room,
  type RoomMessage,
  type StructureFeatureView,
  type StructureScreenView,
  type RoomTask,
  type TaskStatus,
  type TimelineEntry,
} from "../ideas/room.ts";
import { cleanSetupPatch, emptyAuto, isProductionDeploy } from "../ideas/setup.ts";

/**
 * 프로젝트 방 저장소 — 가게마다 따로(TENANT_SCOPED "ideas").
 *
 *   ideas:v1:room:<카드>   방(할 일·결정·링크·영역 경로·GitHub 아이디·저장소·웹훅 비밀 값·PR·타임라인·대기 명단)
 *   ideas:v1:msgs:<카드>   대화[](최근 500개)
 *   ideas:v1:struct:<카드> 가져온 구조도 { at, features, screens } (원본 주소는 방의 structureUrl)
 *   ideas:v1:web           웹에 공개한 카드(정렬 집합, 점수 = 켠 시각)
 *
 * 방은 처음 읽을 때 만든다(웹훅 비밀 값도 그때).
 */

const roomKey = (cardId: string) => `ideas:v1:room:${cardId}`;
const msgsKey = (cardId: string) => `ideas:v1:msgs:${cardId}`;
const newId = () => randomBytes(8).toString("hex");

export async function readRoom(cardId: string): Promise<Room> {
  const room = await kvGetJson<Room>(roomKey(cardId));
  if (room) return withDefaults(cardId, room);
  const fresh = emptyRoom(cardId, randomBytes(20).toString("hex"));
  await kvSetJson(roomKey(cardId), fresh);
  return fresh;
}

/** 저장된 방 + 새로 생긴 칸의 기본값(시작 단계 안쪽 칸까지). */
function withDefaults(cardId: string, room: Room): Room {
  const base = emptyRoom(cardId, room.secret);
  const setup = { ...base.setup, ...room.setup };
  return { ...base, ...room, setup: { ...setup, auto: { ...emptyAuto(), ...room.setup?.auto } } };
}

const writeRoom = (room: Room) => kvSetJson(roomKey(room.cardId), room);

function pushTimeline(room: Room, entry: Omit<TimelineEntry, "id">): Room {
  return { ...room, timeline: [...room.timeline, { id: newId(), ...entry }].slice(-ROOM_LIMITS.timeline) };
}

/** 고치기 한 번: 읽고 → 바꾸고 → 쓰기. */
async function update(cardId: string, change: (room: Room) => Clean<Room>): Promise<Clean<Room>> {
  const result = change(await readRoom(cardId));
  if (result.ok) await writeRoom(result.value);
  return result;
}

/** 다른 저장 모듈(roomAuto)이 방을 고칠 때: 읽고 → 바꾸고 → 쓰기. */
export async function changeRoom(cardId: string, change: (room: Room) => Room): Promise<Room> {
  const next = change(await readRoom(cardId));
  await writeRoom(next);
  return next;
}

export async function addTimeline(cardId: string, entry: Omit<TimelineEntry, "id">): Promise<void> {
  await update(cardId, (room) => ({ ok: true, value: pushTimeline(room, entry) }));
}

// ── 대화 ──

export async function listMessages(cardId: string): Promise<RoomMessage[]> {
  return (await kvGetJson<RoomMessage[]>(msgsKey(cardId))) ?? [];
}

export async function addMessage(cardId: string, author: string, text: unknown, now = Date.now(), ref: unknown = null): Promise<Clean<RoomMessage>> {
  const body = typeof text === "string" ? text.trim().slice(0, ROOM_LIMITS.message) : "";
  if (!body) return { ok: false, error: "EMPTY_TEXT" };
  const target = cleanRef(ref);
  const message: RoomMessage = { id: newId(), author, text: body, at: now, ...(target ? { ref: target } : {}) };
  await kvSetJson(msgsKey(cardId), [...(await listMessages(cardId)), message].slice(-ROOM_LIMITS.messages));
  return { ok: true, value: message };
}

// ── 할 일 ──

export function addTask(cardId: string, input: { title: unknown; area: unknown; assignee: unknown }, now = Date.now()) {
  return update(cardId, (room) => {
    const title = cleanTaskTitle(input.title);
    if (!title.ok) return title;
    if (room.tasks.length >= ROOM_LIMITS.tasks) return { ok: false, error: "TOO_MANY" };
    const task: RoomTask = {
      id: newId(),
      title: title.value,
      area: typeof input.area === "string" ? input.area : "",
      assignee: typeof input.assignee === "string" && input.assignee ? input.assignee : null,
      status: "todo",
      pr: null,
      at: now,
      doneAt: null,
    };
    return { ok: true, value: { ...room, tasks: [...room.tasks, task] } };
  });
}

/** 상태·담당·영역 바꾸기. 끝냄(done)으로 처음 바뀌면 공개 타임라인에 남는다(담당자의 기여). */
export function updateTask(cardId: string, id: string, patch: { status?: unknown; assignee?: unknown; area?: unknown }, by: string, now = Date.now()) {
  return update(cardId, (room) => {
    const task = room.tasks.find((t) => t.id === id);
    if (!task) return { ok: false, error: "NOT_FOUND" };
    const status = TASK_STATUSES.includes(patch.status as TaskStatus) ? (patch.status as TaskStatus) : task.status;
    const next: RoomTask = {
      ...task,
      status,
      assignee: patch.assignee === undefined ? task.assignee : typeof patch.assignee === "string" && patch.assignee ? patch.assignee : null,
      area: typeof patch.area === "string" ? patch.area : task.area,
      doneAt: status === "done" ? (task.doneAt ?? now) : null,
    };
    let out: Room = { ...room, tasks: room.tasks.map((t) => (t.id === id ? next : t)) };
    if (task.status !== "done" && status === "done") out = pushTimeline(out, { kind: "task", text: next.title, account: next.assignee ?? by, at: now });
    return { ok: true, value: out };
  });
}

export function removeTask(cardId: string, id: string) {
  return update(cardId, (room) => ({ ok: true, value: { ...room, tasks: room.tasks.filter((t) => t.id !== id) } }));
}

// ── 결정·링크 ──

export function addDecision(cardId: string, author: string, text: unknown, now = Date.now()) {
  return update(cardId, (room) => {
    const body = typeof text === "string" ? text.replace(/\s+/g, " ").trim().slice(0, ROOM_LIMITS.decision) : "";
    if (!body) return { ok: false, error: "EMPTY_TEXT" };
    const decisions = [...room.decisions, { id: newId(), author, text: body, at: now }].slice(-ROOM_LIMITS.decisions);
    return { ok: true, value: pushTimeline({ ...room, decisions }, { kind: "decision", text: body, account: author, at: now }) };
  });
}

export function addLink(cardId: string, input: Record<string, unknown>) {
  return update(cardId, (room) => {
    const link = cleanLink(input);
    if (!link.ok) return link;
    if (room.links.length >= ROOM_LIMITS.links) return { ok: false, error: "TOO_MANY" };
    return { ok: true, value: { ...room, links: [...room.links, { id: newId(), ...link.value }] } };
  });
}

export function removeLink(cardId: string, id: string) {
  return update(cardId, (room) => ({ ok: true, value: { ...room, links: room.links.filter((l) => l.id !== id) } }));
}

// ── 영역·GitHub ──

export function setAreaPaths(cardId: string, roleId: string, paths: unknown) {
  return update(cardId, (room) => {
    const cleaned = cleanPaths(paths);
    if (!cleaned.ok) return cleaned;
    return { ok: true, value: { ...room, paths: { ...room.paths, [roleId]: cleaned.value } } };
  });
}

export function setGithubLogin(cardId: string, account: string, login: unknown) {
  return update(cardId, (room) => {
    const cleaned = cleanGithubLogin(login);
    if (!cleaned.ok) return cleaned;
    const github = { ...room.github };
    if (cleaned.value) github[account] = cleaned.value;
    else delete github[account];
    return { ok: true, value: { ...room, github } };
  });
}

export function setRepo(cardId: string, repo: unknown) {
  return update(cardId, (room) => {
    const cleaned = cleanRepo(repo);
    if (!cleaned.ok) return cleaned;
    // 저장소를 바꾸면 웹훅 연결 확인을 다시 받는다.
    const same = cleaned.value.toLowerCase() === room.repo.toLowerCase();
    return { ok: true, value: { ...room, repo: cleaned.value, setup: same ? room.setup : { ...room.setup, hookAt: 0, repoOkAt: 0, auto: emptyAuto() } } };
  });
}

/** 웹훅 비밀 값을 새로 — 새어 나갔을 때. */
export function rotateSecret(cardId: string) {
  return update(cardId, (room) => ({ ok: true, value: { ...room, secret: randomBytes(20).toString("hex") } }));
}

// ── 공개: 대기 명단 ──

export function toggleWaitlist(cardId: string, account: string) {
  return update(cardId, (room) => ({
    ok: true,
    value: { ...room, waitlist: room.waitlist.includes(account) ? room.waitlist.filter((id) => id !== account) : [...room.waitlist, account] },
  }));
}

// ── GitHub 웹훅 ──

/** X-Hub-Signature-256 = "sha256=" + HMAC(비밀 값, 본문). */
export function githubSignatureOk(secret: string, payload: string, header: string | null): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(payload, "utf8").digest("hex"));
  const given = Buffer.from(header.slice(7));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

type PullRequestEvent = {
  action?: string;
  repository?: { full_name?: string };
  pull_request?: { number?: number; title?: string; html_url?: string; merged?: boolean; user?: { login?: string }; head?: { ref?: string } };
};
type DeploymentStatusEvent = {
  repository?: { full_name?: string };
  deployment_status?: { state?: string; environment_url?: string; target_url?: string; environment?: string };
  deployment?: { ref?: string; environment?: string; production_environment?: boolean };
};

/**
 * 웹훅 하나 반영. 저장소가 방에 적힌 것과 다르면 무시.
 * - pull_request: 열림·고침 → PR 목록, 브랜치 t/<id6>…면 그 할 일에 PR을 붙이고 진행 중으로. 합쳐짐 → 할 일 끝냄 + 타임라인(GitHub 아이디로 멤버를 찾음)
 * - deployment_status(success): 그 브랜치 PR의 미리보기 주소. 운영(Production) 배포이고 데모 주소가 비었으면 데모 주소로
 * - ping 포함 어떤 이벤트든 처음 받으면 시작 단계 ②(저장소 연결) 확인 시각(setup.hookAt)
 */
export async function applyGithubEvent(cardId: string, event: string, body: unknown, now = Date.now()): Promise<{ applied: boolean }> {
  const stored = await readRoom(cardId);
  const repoName = (body as { repository?: { full_name?: string } })?.repository?.full_name ?? "";
  if (!stored.repo || repoName.toLowerCase() !== stored.repo.toLowerCase()) return { applied: false };
  // 시작 단계 ② 자동 확인: 그 저장소의 이벤트(ping 포함)를 처음 받은 시각.
  const room: Room = stored.setup.hookAt ? stored : { ...stored, setup: { ...stored.setup, hookAt: now } };

  if (event === "ping") {
    if (room !== stored) await writeRoom(room);
    return { applied: room !== stored };
  }

  if (event === "pull_request") {
    const { action, pull_request: pr } = body as PullRequestEvent;
    if (!pr || typeof pr.number !== "number") return { applied: false };
    const merged = action === "closed" && pr.merged === true;
    const state: PullRequestRow["state"] = merged ? "merged" : action === "closed" ? "closed" : "open";
    const old = room.prs.find((p) => p.number === pr.number);
    const row: PullRequestRow = {
      number: pr.number,
      title: String(pr.title ?? "").slice(0, 200),
      url: String(pr.html_url ?? ""),
      login: String(pr.user?.login ?? ""),
      branch: String(pr.head?.ref ?? ""),
      state,
      preview: old?.preview ?? null,
      at: now,
    };
    let next: Room = { ...room, prs: [row, ...room.prs.filter((p) => p.number !== pr.number)].slice(0, ROOM_LIMITS.prs) };
    const task = taskForBranch(next.tasks, row.branch);
    const account = accountForLogin(room, row.login);
    if (task) {
      const status: TaskStatus = merged ? "done" : state === "open" && task.status === "todo" ? "doing" : task.status;
      next = {
        ...next,
        tasks: next.tasks.map((t) =>
          t.id === task.id ? { ...t, status, doneAt: status === "done" ? (t.doneAt ?? now) : t.doneAt, assignee: t.assignee ?? account, pr: { number: row.number, url: row.url, state, preview: row.preview } } : t,
        ),
      };
    }
    if (merged && old?.state !== "merged") next = pushTimeline(next, { kind: "merge", text: row.title, account, at: now });
    await writeRoom(next);
    return { applied: true };
  }

  if (event === "deployment_status") {
    const { deployment_status: status, deployment } = body as DeploymentStatusEvent;
    const url = status?.environment_url || status?.target_url || "";
    if (status?.state !== "success" || !/^https?:\/\//.test(url) || !deployment?.ref) {
      if (room !== stored) await writeRoom(room);
      return { applied: false };
    }
    const ref = deployment.ref;
    // 시작 단계 ③ 자동 확인: 데모 주소가 비어 있으면 첫 운영 배포 주소로.
    const prod = !room.demoUrl && url.startsWith("https://") && isProductionDeploy(deployment, status.environment) ? cleanDemoUrl(url) : null;
    const demoUrl = prod?.ok ? prod.value : room.demoUrl;
    const next: Room = {
      ...room,
      demoUrl,
      prs: room.prs.map((p) => (p.branch === ref ? { ...p, preview: url } : p)),
      tasks: room.tasks.map((t) => (t.pr && room.prs.some((p) => p.number === t.pr!.number && p.branch === ref) ? { ...t, pr: { ...t.pr, preview: url } } : t)),
    };
    await writeRoom(next);
    return { applied: true };
  }

  if (room !== stored) await writeRoom(room);
  return { applied: false };
}

/** 시작 단계 설정(에이전트·모델·접기). 모르는 값은 무시. */
export function setSetup(cardId: string, input: Record<string, unknown>) {
  return update(cardId, (room) => ({ ok: true, value: { ...room, setup: { ...room.setup, ...cleanSetupPatch(input) } } }));
}

// ── 구조도 ──

const structKey = (cardId: string) => `ideas:v1:struct:${cardId}`;
export type CachedStructure = { at: number; features: StructureFeatureView[]; screens: StructureScreenView[] };

const WEB = "ideas:v1:web";

/** 웹 둘러보기에 공개·내리기. */
export async function setWeb(cardId: string, on: boolean, now = Date.now()): Promise<Clean<Room>> {
  const result = await update(cardId, (room) => ({ ok: true, value: { ...room, web: on } }));
  if (result.ok) await (on ? kvZAdd(WEB, now, cardId) : kvZRem(WEB, cardId));
  return result;
}

/** 웹에 공개한 카드 id(최근 켠 순, 100개). 읽기만 — 방을 새로 만들지 않는다. */
export async function webCardIds(): Promise<string[]> {
  return (await kvZRevRange(WEB, 0, 99)).map((row) => row.member);
}

/** 방이 있으면 읽고, 없으면 null(공개 페이지용 — 읽다가 방을 만들지 않는다). */
export async function peekRooms(cardIds: string[]): Promise<(Room | null)[]> {
  const rows = await kvGetJsonMany<Room>(cardIds.map(roomKey));
  return rows.map((room, i) => (room ? withDefaults(cardIds[i], room) : null));
}

export function setDemoUrl(cardId: string, url: unknown) {
  return update(cardId, (room) => {
    const cleaned = cleanDemoUrl(url);
    return cleaned.ok ? { ok: true, value: { ...room, demoUrl: cleaned.value } } : cleaned;
  });
}

export function setStructureUrl(cardId: string, url: unknown) {
  return update(cardId, (room) => {
    const cleaned = cleanStructureUrl(url);
    return cleaned.ok ? { ok: true, value: { ...room, structureUrl: cleaned.value } } : cleaned;
  });
}

/** 블록 맡기·놓기. account가 null이면 놓기. */
export function setOwner(cardId: string, nodeId: string, account: string | null) {
  return update(cardId, (room) => {
    if (!/^[a-z][\w.-]{0,80}$/.test(nodeId)) return { ok: false, error: "NOT_FOUND" };
    const owners = { ...room.owners };
    if (account) owners[nodeId] = account;
    else delete owners[nodeId];
    return { ok: true, value: { ...room, owners } };
  });
}

/** 가져오거나 만든 구조도를 저장(roomAuto). */
export async function saveStructure(cardId: string, cached: CachedStructure): Promise<void> {
  await kvSetJson(structKey(cardId), cached);
}

export async function readStructure(cardId: string): Promise<CachedStructure | null> {
  return kvGetJson<CachedStructure>(structKey(cardId));
}

/**
 * 구조도를 다시 가져온다. self = 이 서비스 주소(origin)의 /structure.json.
 * 1 MB·5초까지만, 모양은 cleanStructure로 거른다.
 */
export async function refreshStructure(cardId: string, origin: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<Clean<CachedStructure>> {
  const room = await readRoom(cardId);
  if (!room.structureUrl) return { ok: false, error: "NO_STRUCTURE" };
  // "auto" = 저장소에서 자동으로 가져오거나 만든 구조도 — 다시 만들기는 roomAuto가 맡는다(여기서는 지금 것).
  if (room.structureUrl === "auto") {
    const cached = await readStructure(cardId);
    return cached ? { ok: true, value: cached } : { ok: false, error: "NO_STRUCTURE" };
  }
  const url = room.structureUrl === "self" ? `${origin}/structure.json` : room.structureUrl;
  let text: string;
  try {
    const res = await fetcher(url, { signal: AbortSignal.timeout(5000), redirect: "error" });
    if (!res.ok) return { ok: false, error: "STRUCTURE_FETCH" };
    text = await res.text();
  } catch {
    return { ok: false, error: "STRUCTURE_FETCH" };
  }
  if (text.length > 1_000_000) return { ok: false, error: "STRUCTURE_FETCH" };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "STRUCTURE_FETCH" };
  }
  const features = cleanStructure(json);
  if (!features) return { ok: false, error: "STRUCTURE_FETCH" };
  const cached = { at: now, features, screens: cleanScreens(json) };
  await kvSetJson(structKey(cardId), cached);
  return { ok: true, value: cached };
}
