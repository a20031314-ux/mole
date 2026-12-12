import sodium from "libsodium-wrappers";
import { kvDelete, kvGetJson, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import { openValue, sealValue, vaultReady } from "@community/core/server/keyVault.ts";
import { entryError, keyRows, keysSummary, pickScanFiles, scanText, tailOf, type EnvHit, type EnvKeyRow, type PlaceStates } from "../ideas/envScan.ts";
import { addTimeline, readRoom } from "./roomStore.ts";

/**
 * 프로젝트 방 "만들기 › 키"(`ideas` 모듈) — 연결한 저장소의 API 키 자리를 찾아 보여 주고, 값은 Vercel·GitHub Secrets에 바로 넣는다.
 *
 * 찾기(scanKeys): GitHub 트리 → 코드·워크플로·.env.example(envScan.ts pickScanFiles, 1500개까지) → 이름·줄만 남김.
 *   파일마다 blob sha로 찾은 것을 남겨(ideas:v1:envfacts:<카드>) 새 커밋에서는 바뀐 파일만 다시 읽는다. 결과 ideas:v1:envscan:<카드>.
 * 들어 있나: Vercel 프로젝트 환경 변수 이름(GET /v9/projects/<id>) · 저장소 Actions secrets 이름(GET …/actions/secrets). 값은 안 읽는다.
 * 넣기(saveKeys): Vercel은 encrypted 환경 변수(production·preview·development — 있으면 고침, 없으면 만듦),
 *   GitHub는 저장소 공개 키로 봉인(libsodium sealed box)해 PUT. 넣은 값은 이 서버 어디에도 남기지 않는다.
 *   그다음 Production 마지막 배포를 다시 배포(redeploy) — 새 값은 다시 배포해야 들어간다.
 * 연결(ideas:v1:envconn:<카드>): 사람이 붙여 넣은 Vercel 토큰·GitHub 토큰을 KEYS_SECRET으로 봉인(core keyVault sealValue)해 두고
 *   화면엔 꼬리만. KEYS_SECRET이 없으면 연결을 받지 않는다(VAULT_NOT_READY). GitHub 토큰이 없으면 서버 GITHUB_TOKEN(대개 읽기만)으로 읽기만.
 * 한도: 다시 찾기 방 1분에 한 번, 넣기 방 하루 60개(ideas:v1:envsave:<카드>:<날>, 2일).
 * 테스트는 fetcher를 바꿔 끼운다.
 */

type Fetcher = typeof fetch;
export type KeysOptions = { fetcher?: Fetcher; now?: number; env?: Record<string, string | undefined> };

/** 찾는 규칙의 판 — 바꾸면 파일마다 남긴 결과를 다시 읽는다. */
const SCAN_VERSION = 2;

export const KEYS_LIMITS = { scanFiles: 1500, rescanMs: 60_000, savesPerDay: 60, perSave: 40 } as const;

type ScanState = { at: number; sha: string; hits: EnvHit[]; files: number; capped: boolean; error: string };
type Conn = {
  /** 연결한 때의 저장소 — 방의 저장소가 바뀌면 연결은 없는 것으로 본다(다른 프로젝트에 넣지 않게). */
  repo?: string;
  vercel?: { token: string; tail: string; teamId: string; projectId: string; projectName: string; by: string; at: number };
  github?: { token: string; tail: string; by: string; at: number };
};

const scanKey = (card: string) => `ideas:v1:envscan:${card}`;
const factsKey = (card: string) => `ideas:v1:envfacts:${card}`;
const connKey = (card: string) => `ideas:v1:envconn:${card}`;
const dayOf = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");

/* ── GitHub ───────────────────────────── */

type Gh = { ok: true; value: unknown; status: number } | { ok: false; status: number; message: string };

async function gh(fetcher: Fetcher, token: string, path: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Gh> {
  const headers: Record<string, string> = { accept: init.accept ?? "application/vnd.github+json", "user-agent": "appgongbang-engine", "x-github-api-version": "2022-11-28" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  try {
    const res = await fetcher(`https://api.github.com${path}`, { method: init.method ?? "GET", headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    if (!res.ok) {
      let message = text.slice(0, 200);
      try {
        message = (JSON.parse(text) as { message?: string }).message ?? message;
      } catch {}
      return { ok: false, status: res.status, message };
    }
    if (init.accept?.includes("raw")) return { ok: true, value: text, status: res.status };
    return { ok: true, value: text ? JSON.parse(text) : null, status: res.status };
  } catch (error) {
    return { ok: false, status: 0, message: error instanceof Error ? error.message : "network" };
  }
}

async function readFileText(fetcher: Fetcher, token: string, repo: string, path: string, ref: string): Promise<string> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  if (!token) {
    try {
      const res = await fetcher(`https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/${encoded}`, { signal: AbortSignal.timeout(10_000) });
      return res.ok ? await res.text() : "";
    } catch {
      return "";
    }
  }
  const got = await gh(fetcher, token, `/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}`, { accept: "application/vnd.github.raw+json" });
  return got.ok && typeof got.value === "string" ? got.value : "";
}

/* ── 연결 ───────────────────────────── */

async function readConn(card: string, repo: string): Promise<Conn> {
  const conn = (await kvGetJson<Conn>(connKey(card))) ?? {};
  return conn.repo && conn.repo.toLowerCase() === repo.toLowerCase() ? conn : {};
}

/** 저장소를 읽고 secrets를 쓸 토큰: 방에 연결한 토큰 → 서버 GITHUB_TOKEN → 없음(공개 저장소 읽기만). */
function githubToken(conn: Conn, env: Record<string, string | undefined>): { token: string; via: "room" | "server" | "" } {
  const room = conn.github ? openValue(conn.github.token, env) : null;
  if (room) return { token: room, via: "room" };
  const server = env.GITHUB_TOKEN?.trim() ?? "";
  return server ? { token: server, via: "server" } : { token: "", via: "" };
}

const vercelQuery = (teamId: string, extra: Record<string, string> = {}) => {
  const q = new URLSearchParams({ ...(teamId ? { teamId } : {}), ...extra }).toString();
  return q ? `?${q}` : "";
};

async function vercel(fetcher: Fetcher, token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<Gh> {
  try {
    const res = await fetcher(`https://api.vercel.com${path}`, {
      method: init.method ?? "GET",
      headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    if (!res.ok) {
      let message = text.slice(0, 200);
      try {
        message = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message;
      } catch {}
      return { ok: false, status: res.status, message };
    }
    return { ok: true, value: text ? JSON.parse(text) : null, status: res.status };
  } catch (error) {
    return { ok: false, status: 0, message: error instanceof Error ? error.message : "network" };
  }
}

type VercelProject = { id?: string; name?: string; accountId?: string; link?: { type?: string; org?: string; repo?: string }; env?: { key?: string; target?: string[] | string }[] };

const linkedTo = (p: VercelProject, repo: string) => p.link?.type === "github" && `${p.link.org}/${p.link.repo}`.toLowerCase() === repo.toLowerCase();

export type ConnectResult = { ok: true } | { ok: false; error: string };

/**
 * Vercel 연결. project를 비우면 이 저장소에 연결된 프로젝트를 찾는다(내 계정 → 팀들, repoUrl 필터).
 * 찾은·적은 프로젝트가 다른 저장소에 연결돼 있으면 받지 않는다(PROJECT_OTHER_REPO).
 */
export async function connectVercel(card: string, me: string, input: { token: unknown; project?: unknown; team?: unknown }, options: KeysOptions = {}): Promise<ConnectResult> {
  const fetcher = options.fetcher ?? fetch;
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const token = typeof input.token === "string" ? input.token.trim() : "";
  const project = typeof input.project === "string" ? input.project.trim() : "";
  let team = typeof input.team === "string" ? input.team.trim() : "";
  if (!vaultReady(env)) return { ok: false, error: "VAULT_NOT_READY" };
  if (!/^[A-Za-z0-9_\-.]{16,200}$/.test(token)) return { ok: false, error: "BAD_TOKEN" };
  if (project && !/^[A-Za-z0-9_\-.]{1,100}$/.test(project)) return { ok: false, error: "BAD_PROJECT" };
  if (team && !/^[A-Za-z0-9_\-]{1,100}$/.test(team)) return { ok: false, error: "BAD_PROJECT" };
  const room = await readRoom(card);
  if (!room.repo) return { ok: false, error: "NO_REPO" };

  const user = await vercel(fetcher, token, "/v2/user");
  if (!user.ok) return { ok: false, error: user.status === 401 || user.status === 403 ? "TOKEN_REJECTED" : "VERCEL_UNREACHABLE" };

  let found: VercelProject | null = null;
  // 팀 slug를 적었으면 id로 바꿔 둔다(API는 둘 다 받지만 저장은 id로).
  if (team && !team.startsWith("team_")) {
    const t = await vercel(fetcher, token, `/v2/teams/${encodeURIComponent(team)}`);
    if (t.ok && (t.value as { id?: string }).id) team = (t.value as { id: string }).id;
  }
  if (project) {
    const got = await vercel(fetcher, token, `/v9/projects/${encodeURIComponent(project)}${vercelQuery(team)}`);
    if (!got.ok) return { ok: false, error: got.status === 404 ? "PROJECT_NOT_FOUND" : got.status === 403 ? "TOKEN_REJECTED" : "VERCEL_UNREACHABLE" };
    found = got.value as VercelProject;
    if (found.link?.repo && !linkedTo(found, room.repo)) return { ok: false, error: "PROJECT_OTHER_REPO" };
  } else {
    const scopes = team ? [team] : [""];
    if (!team) {
      const teams = await vercel(fetcher, token, "/v2/teams?limit=20");
      if (teams.ok) for (const t of ((teams.value as { teams?: { id?: string }[] }).teams ?? []).slice(0, 20)) if (t.id) scopes.push(t.id);
    }
    for (const scope of scopes) {
      const list = await vercel(fetcher, token, `/v10/projects${vercelQuery(scope, { repoUrl: `https://github.com/${room.repo}`, limit: "20" })}`);
      if (!list.ok) continue;
      const value = list.value as VercelProject[] | { projects?: VercelProject[] };
      const projects = Array.isArray(value) ? value : (value.projects ?? []);
      const hit = projects.find((p) => linkedTo(p, room.repo));
      if (hit) {
        found = hit;
        team = scope;
        break;
      }
    }
    if (!found) return { ok: false, error: "PROJECT_NOT_FOUND" };
  }
  if (!found?.id) return { ok: false, error: "PROJECT_NOT_FOUND" };
  const sealed = sealValue(token, env);
  if (!sealed) return { ok: false, error: "VAULT_NOT_READY" };
  const conn = await readConn(card, room.repo);
  conn.repo = room.repo;
  conn.vercel = { token: sealed, tail: tailOf(token), teamId: team, projectId: found.id, projectName: found.name ?? found.id, by: me, at: now };
  await kvSetJson(connKey(card), conn);
  await addTimeline(card, { kind: "note", text: `키 · Vercel ${conn.vercel.projectName} 연결`, account: me, at: now });
  return { ok: true };
}

/** GitHub 연결 — 이 저장소의 Actions 공개 키를 읽을 수 있어야(Secrets 읽기·쓰기 권한) 받는다. */
export async function connectGithub(card: string, me: string, input: { token: unknown }, options: KeysOptions = {}): Promise<ConnectResult> {
  const fetcher = options.fetcher ?? fetch;
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const token = typeof input.token === "string" ? input.token.trim() : "";
  if (!vaultReady(env)) return { ok: false, error: "VAULT_NOT_READY" };
  if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) return { ok: false, error: "BAD_TOKEN" };
  const room = await readRoom(card);
  if (!room.repo) return { ok: false, error: "NO_REPO" };
  const key = await gh(fetcher, token, `/repos/${room.repo}/actions/secrets/public-key`);
  if (!key.ok) return { ok: false, error: key.status === 401 || key.status === 403 || key.status === 404 ? "TOKEN_REJECTED" : "GITHUB_UNREACHABLE" };
  const sealed = sealValue(token, env);
  if (!sealed) return { ok: false, error: "VAULT_NOT_READY" };
  const conn = await readConn(card, room.repo);
  conn.repo = room.repo;
  conn.github = { token: sealed, tail: tailOf(token), by: me, at: now };
  await kvSetJson(connKey(card), conn);
  await addTimeline(card, { kind: "note", text: "키 · GitHub Secrets 연결", account: me, at: now });
  return { ok: true };
}

export async function disconnect(card: string, which: unknown): Promise<ConnectResult> {
  if (which !== "vercel" && which !== "github") return { ok: false, error: "BAD_TARGET" };
  const conn = (await kvGetJson<Conn>(connKey(card))) ?? {};
  delete conn[which];
  if (!conn.vercel && !conn.github) await kvDelete([connKey(card)]);
  else await kvSetJson(connKey(card), conn);
  return { ok: true };
}

/* ── 찾기 ───────────────────────────── */

type Blob = { path: string; type: string; size?: number; sha?: string };

/** 저장소를 훑어 키 자리 찾기. 같은 커밋이면 그대로, force면 1분에 한 번까지 다시. */
export async function scanKeys(card: string, options: KeysOptions & { force?: boolean } = {}): Promise<ScanState> {
  const fetcher = options.fetcher ?? fetch;
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const room = await readRoom(card);
  const before = await kvGetJson<ScanState>(scanKey(card));
  const fail = async (error: string) => {
    const state: ScanState = { ...(before ?? { sha: "", hits: [], files: 0, capped: false }), at: now, error };
    await kvSetJson(scanKey(card), state);
    return state;
  };
  if (!room.repo) return fail("NO_REPO");
  if (options.force && before && now - before.at < KEYS_LIMITS.rescanMs) return before;
  const { token } = githubToken(await readConn(card, room.repo), env);
  const info = await gh(fetcher, token, `/repos/${room.repo}`);
  if (!info.ok) return fail("REPO_NO_ACCESS");
  const branch = (info.value as { default_branch?: string }).default_branch || "HEAD";
  const head = await gh(fetcher, token, `/repos/${room.repo}/commits/${encodeURIComponent(branch)}`);
  const sha = head.ok ? ((head.value as { sha?: string }).sha ?? "") : "";
  if (before && !before.error && sha && before.sha === sha && !options.force) return before;
  const tree = await gh(fetcher, token, `/repos/${room.repo}/git/trees/${encodeURIComponent(sha || branch)}?recursive=1`);
  if (!tree.ok) return tree.status === 409 ? fail("") : fail("REPO_NO_ACCESS");
  const blobs = ((tree.value as { tree?: Blob[] }).tree ?? []).filter((b) => b.type === "blob");
  const picked = pickScanFiles(blobs, KEYS_LIMITS.scanFiles);
  // 찾는 규칙(envScan.ts)이 바뀌면 SCAN_VERSION을 올려 옛 결과를 버린다.
  const saved = await kvGetJson<{ v?: number; facts?: Record<string, EnvHit[]> }>(factsKey(card));
  const facts = saved?.v === SCAN_VERSION ? (saved.facts ?? {}) : {};
  const nextFacts: Record<string, EnvHit[]> = {};
  const need = picked.filter((b) => !(b.sha && facts[b.sha]));
  for (const b of picked) if (b.sha && facts[b.sha]) nextFacts[b.sha] = facts[b.sha].map((h) => ({ ...h, path: b.path }));
  for (let i = 0; i < need.length; i += 16) {
    const chunk = await Promise.all(need.slice(i, i + 16).map(async (b) => [b, scanText(b.path, await readFileText(fetcher, token, room.repo, b.path, sha || branch))] as const));
    for (const [b, hits] of chunk) if (b.sha) nextFacts[b.sha] = hits;
  }
  // 찾은 것이 없는 파일은 빈 배열로 남겨 다음에 다시 읽지 않는다.
  await kvSetJson(factsKey(card), { v: SCAN_VERSION, facts: nextFacts });
  const hits = picked.flatMap((b) => (b.sha ? (nextFacts[b.sha] ?? []) : []));
  const state: ScanState = { at: now, sha, hits, files: picked.length, capped: blobs.filter((b) => pickScanFiles([b]).length > 0).length > picked.length, error: "" };
  await kvSetJson(scanKey(card), state);
  return state;
}

/* ── 들어 있나 ───────────────────────────── */

type Places = PlaceStates & { vercelError: string; githubError: string };

async function placeStates(repo: string, conn: Conn, options: KeysOptions): Promise<Places> {
  const fetcher = options.fetcher ?? fetch;
  const env = options.env ?? process.env;
  const out: Places = { vercel: null, github: null, vercelError: "", githubError: "" };
  if (conn.vercel) {
    const token = openValue(conn.vercel.token, env);
    if (!token) out.vercelError = "VAULT_NOT_READY";
    else {
      const got = await vercel(fetcher, token, `/v9/projects/${encodeURIComponent(conn.vercel.projectId)}${vercelQuery(conn.vercel.teamId)}`);
      if (got.ok) out.vercel = new Set(((got.value as VercelProject).env ?? []).map((e) => e.key ?? "").filter(Boolean));
      else out.vercelError = got.status === 401 || got.status === 403 ? "TOKEN_REJECTED" : got.status === 404 ? "PROJECT_NOT_FOUND" : "VERCEL_UNREACHABLE";
    }
  }
  const { token, via } = githubToken(conn, env);
  if (token) {
    const names = new Set<string>();
    let failed = "";
    for (let page = 1; page <= 3; page++) {
      const got = await gh(fetcher, token, `/repos/${repo}/actions/secrets?per_page=100&page=${page}`);
      if (!got.ok) {
        failed = got.status === 401 || got.status === 403 || got.status === 404 ? "TOKEN_REJECTED" : "GITHUB_UNREACHABLE";
        break;
      }
      const list = (got.value as { secrets?: { name?: string }[] }).secrets ?? [];
      for (const s of list) if (s.name) names.add(s.name);
      if (list.length < 100) break;
    }
    if (!failed) out.github = names;
    // 서버 토큰은 읽기 전용인 경우가 많다 — 못 읽으면 조용히 "모름".
    else if (via === "room") out.githubError = failed;
  }
  return out;
}

export type KeysView = {
  rows: EnvKeyRow[];
  scan: { at: number; sha: string; files: number; capped: boolean; error: string };
  vercel: { connected: boolean; project: string; tail: string; error: string };
  github: { connected: boolean; via: "room" | "server" | ""; tail: string; error: string };
  vaultReady: boolean;
  summary: { todo: number; total: number; known: boolean };
};

/** 화면 한 장. scan이 false면 저장해 둔 찾기 결과만 쓴다(체크리스트용 — 저장소를 다시 훑지 않음). */
export async function keysView(card: string, options: KeysOptions & { scan?: boolean; force?: boolean } = {}): Promise<KeysView> {
  const env = options.env ?? process.env;
  const room = await readRoom(card);
  const state = options.scan === false ? ((await kvGetJson<ScanState>(scanKey(card))) ?? { at: 0, sha: "", hits: [], files: 0, capped: false, error: "" }) : await scanKeys(card, options);
  const conn = await readConn(card, room.repo);
  const places = room.repo ? await placeStates(room.repo, conn, options) : { vercel: null, github: null, vercelError: "", githubError: "" };
  const rows = keyRows(state.hits, places);
  const gt = githubToken(conn, env);
  return {
    rows,
    scan: { at: state.at, sha: state.sha, files: state.files, capped: state.capped, error: state.error },
    vercel: { connected: Boolean(conn.vercel), project: conn.vercel?.projectName ?? "", tail: conn.vercel?.tail ?? "", error: places.vercelError },
    github: { connected: Boolean(conn.github), via: gt.via, tail: conn.github?.tail ?? "", error: places.githubError },
    vaultReady: vaultReady(env),
    summary: keysSummary(rows),
  };
}

/* ── 넣기 ───────────────────────────── */

export type SaveEntry = { name: string; value: string; vercel: boolean; github: boolean };
export type SaveResult = {
  results: { name: string; vercel: "ok" | "skip" | string; github: "ok" | "skip" | string }[];
  redeploy: { ok: boolean; url: string; error: string } | null;
};

/** GitHub Secrets 봉인(libsodium sealed box) — GitHub 문서의 방법 그대로. */
export async function sealForGithub(value: string, publicKeyB64: string): Promise<string> {
  await sodium.ready;
  const key = sodium.from_base64(publicKeyB64, sodium.base64_variants.ORIGINAL);
  return sodium.to_base64(sodium.crypto_box_seal(sodium.from_string(value), key), sodium.base64_variants.ORIGINAL);
}

export function cleanEntries(raw: unknown): { ok: true; value: SaveEntry[] } | { ok: false; error: string; name?: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "EMPTY" };
  if (raw.length > KEYS_LIMITS.perSave) return { ok: false, error: "TOO_MANY" };
  const out: SaveEntry[] = [];
  for (const item of raw) {
    const r = (item ?? {}) as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const value = typeof r.value === "string" ? r.value.trim() : "";
    const dest = { vercel: r.vercel === true, github: r.github === true };
    const error = entryError(name, value, dest);
    if (error) return { ok: false, error, name };
    if (out.some((e) => e.name === name)) return { ok: false, error: "DUPLICATE", name };
    out.push({ name, value, ...dest });
  }
  return { ok: true, value: out };
}

/**
 * 값 넣기 + (Vercel에 넣은 게 있고 redeploy면) Production 다시 배포. 값은 요청 안에서만 쓰고 저장하지 않는다.
 * 방 타임라인에는 이름 수만("키 · 3개 넣음 · 다시 배포").
 */
export async function saveKeys(card: string, me: string, entries: SaveEntry[], redeploy: boolean, options: KeysOptions = {}): Promise<{ ok: true; value: SaveResult } | { ok: false; error: string }> {
  const fetcher = options.fetcher ?? fetch;
  const env = options.env ?? process.env;
  const now = options.now ?? Date.now();
  const room = await readRoom(card);
  if (!room.repo) return { ok: false, error: "NO_REPO" };
  const conn = await readConn(card, room.repo);
  const needVercel = entries.some((e) => e.vercel);
  const needGithub = entries.some((e) => e.github);
  const vToken = conn.vercel ? openValue(conn.vercel.token, env) : null;
  if (needVercel && !vToken) return { ok: false, error: conn.vercel ? "VAULT_NOT_READY" : "VERCEL_NOT_CONNECTED" };
  const { token: gToken } = githubToken(conn, env);
  if (needGithub && !gToken) return { ok: false, error: "GITHUB_NOT_CONNECTED" };
  const used = await kvIncrBy(`ideas:v1:envsave:${card}:${dayOf(now)}`, entries.length, 2 * 86400);
  if (used > KEYS_LIMITS.savesPerDay) return { ok: false, error: "TOO_MANY" };

  const results: SaveResult["results"] = entries.map((e) => ({ name: e.name, vercel: e.vercel ? "" : "skip", github: e.github ? "" : "skip" }));

  if (needVercel && vToken && conn.vercel) {
    const { projectId, teamId } = conn.vercel;
    const project = await vercel(fetcher, vToken, `/v9/projects/${encodeURIComponent(projectId)}${vercelQuery(teamId)}`);
    const existing = project.ok ? ((project.value as { env?: { id?: string; key?: string; target?: string[] | string }[] }).env ?? []) : [];
    for (const [i, e] of entries.entries()) {
      if (!e.vercel) continue;
      const same = existing.filter((x) => x.key === e.name && x.id);
      let error = "";
      if (same.length > 0) {
        // 같은 이름이 환경마다 따로 있을 수 있다 — 모두 같은 값으로.
        for (const x of same) {
          const res = await vercel(fetcher, vToken, `/v9/projects/${encodeURIComponent(projectId)}/env/${encodeURIComponent(x.id!)}${vercelQuery(teamId)}`, { method: "PATCH", body: { value: e.value, type: "encrypted" } });
          if (!res.ok) error = res.status === 401 || res.status === 403 ? "TOKEN_REJECTED" : "VERCEL_FAILED";
        }
      } else {
        const res = await vercel(fetcher, vToken, `/v10/projects/${encodeURIComponent(projectId)}/env${vercelQuery(teamId, { upsert: "true" })}`, {
          method: "POST",
          body: { key: e.name, value: e.value, type: "encrypted", target: ["production", "preview", "development"] },
        });
        const failed = res.ok ? ((res.value as { failed?: unknown[] }).failed ?? []) : [];
        if (!res.ok) error = res.status === 401 || res.status === 403 ? "TOKEN_REJECTED" : "VERCEL_FAILED";
        else if (failed.length > 0) error = "VERCEL_FAILED";
      }
      results[i].vercel = error || "ok";
    }
  }

  if (needGithub && gToken) {
    const key = await gh(fetcher, gToken, `/repos/${room.repo}/actions/secrets/public-key`);
    const pk = key.ok ? (key.value as { key?: string; key_id?: string }) : null;
    for (const [i, e] of entries.entries()) {
      if (!e.github) continue;
      if (!pk?.key || !pk.key_id) {
        results[i].github = key.ok ? "GITHUB_FAILED" : key.status === 401 || key.status === 403 || key.status === 404 ? "TOKEN_REJECTED" : "GITHUB_FAILED";
        continue;
      }
      const encrypted = await sealForGithub(e.value, pk.key);
      const res = await gh(fetcher, gToken, `/repos/${room.repo}/actions/secrets/${encodeURIComponent(e.name)}`, { method: "PUT", body: { encrypted_value: encrypted, key_id: pk.key_id } });
      results[i].github = res.ok ? "ok" : res.status === 401 || res.status === 403 || res.status === 404 ? "TOKEN_REJECTED" : "GITHUB_FAILED";
    }
  }

  let deployed: SaveResult["redeploy"] = null;
  const vercelSaved = results.some((r) => r.vercel === "ok");
  if (redeploy && vercelSaved && vToken && conn.vercel) deployed = await redeployProduction(fetcher, vToken, conn.vercel);

  const saved = results.filter((r) => r.vercel === "ok" || r.github === "ok").length;
  if (saved > 0) {
    const where = [results.some((r) => r.vercel === "ok") ? "Vercel" : "", results.some((r) => r.github === "ok") ? "GitHub" : ""].filter(Boolean).join("·");
    await addTimeline(card, { kind: "note", text: `키 · ${saved}개 넣음(${where})${deployed?.ok ? " · 다시 배포" : ""}`, account: me, at: now });
  }
  return { ok: true, value: { results, redeploy: deployed } };
}

/** Production 마지막 배포를 그대로 다시 배포(새 환경 변수를 넣으려고). */
async function redeployProduction(fetcher: Fetcher, token: string, v: NonNullable<Conn["vercel"]>): Promise<NonNullable<SaveResult["redeploy"]>> {
  const list = await vercel(fetcher, token, `/v6/deployments${vercelQuery(v.teamId, { projectId: v.projectId, target: "production", limit: "1" })}`);
  const last = list.ok ? ((list.value as { deployments?: { uid?: string; id?: string }[] }).deployments ?? [])[0] : undefined;
  const id = last?.uid ?? last?.id ?? "";
  if (!id) return { ok: false, url: "", error: "NO_DEPLOYMENT" };
  const res = await vercel(fetcher, token, `/v13/deployments${vercelQuery(v.teamId, { forceNew: "1" })}`, { method: "POST", body: { name: v.projectName, deploymentId: id, target: "production" } });
  if (!res.ok) return { ok: false, url: "", error: "REDEPLOY_FAILED" };
  const url = (res.value as { url?: string }).url ?? "";
  return { ok: true, url: url ? `https://${url.replace(/^https?:\/\//, "")}` : "", error: "" };
}
