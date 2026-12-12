import { kvGetJson, kvIncrBy, kvSetJson } from "@community/core/server/kv.ts";
import { buildStructure, collectFacts, type FactsCache } from "../ideas/codeStructure.ts";
import { cleanDemoUrl, cleanScreens, cleanStructure, type Room } from "../ideas/room.ts";
import { autoCanRun, type AutoState } from "../ideas/setup.ts";
import {
  STRUCTURE_PATHS,
  applyStructurePatch,
  bundleFiles,
  changedPaths,
  diffSummary,
  entryFiles,
  extractJson,
  homepageDemo,
  importedPaths,
  patchPrompt,
  pickFiles,
  productionDeployments,
  readablePath,
  structureDiff,
  structurePrompt,
  type DeploymentRow,
  type StructureData,
} from "../ideas/autoStructure.ts";
import { DIAG_FILES, diagnose, type Diagnosis } from "../ideas/launch.ts";
import { INTRO_DOCS, introSource } from "../ideas/intro.ts";
import { saveIntroSource } from "./introStore.ts";
import { askLong } from "./ideasAi.ts";
import { addTimeline, changeRoom, readRoom, readStructure, saveStructure } from "./roomStore.ts";
import { hostToken, isHosted } from "./githubApp.ts";

/**
 * 저장소 자동 준비(`ideas` 모듈) — 방에 저장소를 적으면 서버가 알아서:
 *   ① GitHub API로 저장소를 읽음 → 시작 단계 ② 끝(setup.repoOkAt). 못 읽으면 REPO_NO_ACCESS(비공개면 GITHUB_TOKEN 필요)
 *   ② 데모 주소가 비었으면: 저장소 홈페이지(https) → Production 배포의 성공 주소
 *   ③ 구조도가 없으면(또는 다시 만들기): 저장소의 public/structure.json·structure.json
 *      → 없으면 코드 구조에서 뽑음(codeStructure.ts — 탭 전환·라우터·파일 경로·Android·API, AI 없이)
 *      → 그래도 화면·기능을 못 찾으면 AI가 코드를 읽어 생성
 *      결과는 방 구조도 캐시(ideas:v1:struct)에, 방의 structureUrl은 "auto"
 *
 * 환경 변수(사용자가 Vercel에 직접):
 *   GITHUB_TOKEN        선택. 읽기 전용 토큰(fine-grained: Contents·Metadata·Deployments 읽기). 없으면 공개 저장소만(시간당 60번)
 *   GITHUB_APP_*        mole이 맡은 저장소(GITHUB_APP_ORG 조직)는 GitHub App 설치 토큰으로 읽음 — GITHUB_TOKEN 없이도 비공개로 됨
 *   ANTHROPIC_API_KEY   없으면 structure.json이 없는 저장소의 구조도는 못 만듦(AI_NOT_SET)
 *   IDEAS_STRUCT_MODEL  기본 claude-sonnet-5-5
 * AI 한도: 가게 하루 20번, 방 하루 3번(ideas:v1:autoday:<날>, ideas:v1:autocard:<카드>:<날> — 가게별, 2일).
 *
 * 그 뒤 바뀔 때마다(runAutoSync — 웹훅 push, 또는 웹훅 없이 방을 열 때 10분에 한 번 새 커밋 확인):
 *   맞춘 커밋(auto.sha) → 기본 브랜치 지금 커밋의 바뀐 파일(compare API)을 보고
 *   · structure.json이 바뀌었으면 그 파일로 바꿈(엔진 앱 — npm run structure가 만든 것)
 *   · 코드에서 뽑은 구조도면 같은 파서로 다시 — 파일마다 blob sha로 저장한 사실(ideas:v1:facts:<카드>)을 쓰고 바뀐 파일만 다시 읽음
 *   · AI로 만든 구조도면 바뀐 코드 파일만(15개까지) 읽혀 바뀐 기능·화면만 덮어씀(다시 만들지 않음)
 *   차이가 있으면 방 타임라인에 "구조도 · 화면 +1 · 기능 바뀜 2". AI 한도는 방 하루 10번·가게 하루 100번
 *   (ideas:v1:synccard:<카드>:<날>, ideas:v1:syncday:<날>).
 * 응답을 막지 않게 roomAutoLater.ts가 after()로 부른다. 테스트는 fetcher·ask를 바꿔 끼운다.
 */

export const AUTO_LIMITS = { tenantDay: 20, cardDay: 3, syncTenantDay: 100, syncCardDay: 10, syncFiles: 15 } as const;

type Fetcher = typeof fetch;
type Ask = (prompt: string) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
export type AutoOptions = { fetcher?: Fetcher; ask?: Ask; now?: number; /** 구조도를 다시 만듦(있어도). */ rebuild?: boolean; /** false면 코드 구조 뽑기를 건너뜀(시험용). */ useCode?: boolean };

const dayOf = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");

/** 저장소를 읽을 토큰: mole이 맡은 저장소(GITHUB_APP_ORG)면 GitHub App 설치 토큰, 아니면 GITHUB_TOKEN(없으면 공개 저장소만). */
async function tokenFor(repo: string): Promise<string | undefined> {
  if (isHosted(repo)) return (await hostToken()) ?? process.env.GITHUB_TOKEN;
  return process.env.GITHUB_TOKEN;
}

function ghHeaders(token: string | undefined, accept = "application/vnd.github+json"): Record<string, string> {
  const headers: Record<string, string> = { accept, "user-agent": "appgongbang-engine", "x-github-api-version": "2022-11-28" };
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

async function ghJson<T>(fetcher: Fetcher, path: string): Promise<{ ok: true; value: T } | { ok: false; status: number }> {
  try {
    const repo = /^\/repos\/([^/]+\/[^/?]+)/.exec(path)?.[1] ?? "";
    const res = await fetcher(`https://api.github.com${path}`, { headers: ghHeaders(await tokenFor(repo)), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, value: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** 파일 한 개(원문). 없거나 1 MB 넘으면 null. 토큰이 없으면 raw.githubusercontent.com(API 시간당 한도를 쓰지 않음). */
async function ghFile(fetcher: Fetcher, repo: string, path: string, ref: string): Promise<string | null> {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const token = await tokenFor(repo);
  const url = token ? `https://api.github.com/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(ref)}` : `https://raw.githubusercontent.com/${repo}/${encodeURIComponent(ref)}/${encoded}`;
  try {
    const res = await fetcher(url, { headers: ghHeaders(token, "application/vnd.github.raw+json"), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 1_000_000 ? null : text;
  } catch {
    return null;
  }
}

/** 여러 파일을 16개씩 나눠 읽기. */
async function ghFiles(fetcher: Fetcher, repo: string, ref: string, paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 16) {
    const chunk = await Promise.all(paths.slice(i, i + 16).map(async (p) => [p, (await ghFile(fetcher, repo, p, ref)) ?? ""] as const));
    for (const [p, text] of chunk) out.set(p, text);
  }
  return out;
}

type Blob = { path: string; type: string; size?: number; sha?: string };
const factsKey = (cardId: string) => `ideas:v1:facts:${cardId}`;

/** 코드 구조에서 구조도 뽑기(저장한 파일 사실을 쓰고 바뀐 파일만 읽음). 못 뽑으면 null. */
async function codeStructureOf(fetcher: Fetcher, cardId: string, repo: string, ref: string, blobs: Blob[]): Promise<StructureData | null> {
  const files = blobs.filter((b) => b.type === "blob" && (b.size ?? 0) <= 1_000_000);
  const cache = (await kvGetJson<FactsCache>(factsKey(cardId))) ?? {};
  const got = await collectFacts(files, (paths) => ghFiles(fetcher, repo, ref, paths), cache);
  const built = buildStructure(files.map((b) => b.path), got.facts, got.pkg);
  await kvSetJson(factsKey(cardId), got.cache);
  if (!built || built.screens.length === 0) return null;
  return built;
}

/** 저장소의 Production 배포 성공 주소(최근 배포 3개까지 봄). */
async function deployDemo(fetcher: Fetcher, repo: string): Promise<string> {
  const list = await ghJson<DeploymentRow[]>(fetcher, `/repos/${repo}/deployments?per_page=30`);
  if (!list.ok || !Array.isArray(list.value)) return "";
  for (const d of productionDeployments(list.value).slice(0, 3)) {
    const statuses = await ghJson<{ state?: string; environment_url?: string; target_url?: string }[]>(fetcher, `/repos/${repo}/deployments/${d.id}/statuses?per_page=10`);
    if (!statuses.ok || !Array.isArray(statuses.value)) continue;
    const ok = statuses.value.find((s) => s.state === "success" && /^https:\/\//.test(s.environment_url || ""));
    if (ok?.environment_url) return ok.environment_url;
  }
  return "";
}

async function setAuto(cardId: string, patch: Partial<AutoState>, extra: (room: Room) => Partial<Room> = () => ({})): Promise<Room> {
  return changeRoom(cardId, (room) => ({ ...room, ...extra(room), setup: { ...room.setup, ...extra(room).setup, auto: { ...room.setup.auto, ...patch } } }));
}

/** AI 한도 하나 쓰기 — 넘으면 false(쓴 것은 되돌리지 않음: 하루 수라 넘친 만큼 다음 날 풀림). */
async function takeAiSlot(cardId: string, now: number, sync = false): Promise<boolean> {
  const day = dayOf(now);
  const card = await kvIncrBy(`ideas:v1:${sync ? "synccard" : "autocard"}:${cardId}:${day}`, 1, 2 * 86400);
  if (card > (sync ? AUTO_LIMITS.syncCardDay : AUTO_LIMITS.cardDay)) return false;
  const tenant = await kvIncrBy(`ideas:v1:${sync ? "syncday" : "autoday"}:${day}`, 1, 2 * 86400);
  return tenant <= (sync ? AUTO_LIMITS.syncTenantDay : AUTO_LIMITS.tenantDay);
}

/**
 * 자동 준비 한 번. 이미 돌고 있으면(5분 안) 아무것도 안 함.
 * 데모·구조도 중 이미 있는 것은 건드리지 않는다(rebuild면 구조도는 다시).
 */
export async function runAutoSetup(cardId: string, options: AutoOptions = {}): Promise<AutoState> {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now();
  const ask: Ask = options.ask ?? ((prompt) => askLong(prompt));
  const start = await readRoom(cardId);
  if (!start.repo) return start.setup.auto;
  if (!autoCanRun(start.setup.auto, now)) return start.setup.auto;
  const repo = start.repo;
  await setAuto(cardId, { state: "running", at: now, error: "" });

  const info = await ghJson<{ default_branch?: string; homepage?: string | null; full_name?: string }>(fetcher, `/repos/${repo}`);
  if (!info.ok) return (await setAuto(cardId, { state: "failed", at: now, error: "REPO_NO_ACCESS" })).setup.auto;
  const defaultBranch = info.value.default_branch || "HEAD";
  // 지금 커밋에 고정해 읽음 — 다음 push 때 이 커밋부터 바뀐 파일만 본다.
  const head = await ghJson<{ sha?: string }>(fetcher, `/repos/${repo}/commits/${encodeURIComponent(defaultBranch)}`);
  const sha = head.ok && typeof head.value.sha === "string" ? head.value.sha : "";
  const branch = sha || defaultBranch;
  await changeRoom(cardId, (room) => (room.repo === repo ? { ...room, setup: { ...room.setup, repoOkAt: room.setup.repoOkAt || now } } : room));

  // 데모 주소
  let demoFrom: AutoState["demo"] = "";
  let demoUrl = (await readRoom(cardId)).demoUrl;
  if (!demoUrl) {
    let found = homepageDemo(info.value.homepage);
    demoFrom = found ? "homepage" : "";
    if (!found) {
      found = await deployDemo(fetcher, repo);
      demoFrom = found ? "deploy" : "";
    }
    const cleaned = found ? cleanDemoUrl(found) : null;
    if (cleaned?.ok && cleaned.value) {
      demoUrl = cleaned.value;
      await changeRoom(cardId, (room) => (room.repo === repo && !room.demoUrl ? { ...room, demoUrl } : room));
    } else demoFrom = "";
  }

  // 진단(구상·제작 중·웹만·앱) — 실패해도 구조도는 이어 감.
  await runDiagnose(cardId, { fetcher, now, ref: branch });

  // 구조도
  const current = await readRoom(cardId);
  if (current.repo !== repo) return current.setup.auto; // 그사이 저장소가 바뀜
  const needStructure = options.rebuild ? current.structureUrl === "" || current.structureUrl === "auto" : current.structureUrl === "";
  if (!needStructure) return (await setAuto(cardId, { state: "done", at: now, ...(demoFrom ? { demo: demoFrom } : {}) })).setup.auto;

  for (const path of STRUCTURE_PATHS) {
    const text = await ghFile(fetcher, repo, path, branch);
    if (!text) continue;
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }
    const features = cleanStructure(json);
    if (!features || features.length === 0) continue;
    await saveStructure(cardId, { at: now, features, screens: cleanScreens(json) });
    return (await setAuto(cardId, { state: "done", at: now, source: "file", sha, syncNote: "", syncError: "", ...(demoFrom ? { demo: demoFrom } : {}) }, () => ({ structureUrl: "auto" }))).setup.auto;
  }

  const fail = async (error: string) => (await setAuto(cardId, { state: "failed", at: now, error, ...(demoFrom ? { demo: demoFrom } : {}) })).setup.auto;
  const tree = await ghJson<{ tree?: Blob[] }>(fetcher, `/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (!tree.ok || !Array.isArray(tree.value.tree)) return fail("REPO_NO_ACCESS");
  const blobs = tree.value.tree.filter((t) => t.type === "blob");

  // 코드 구조에서(AI 없이)
  if (options.useCode !== false) {
    const code = await codeStructureOf(fetcher, cardId, repo, branch, blobs);
    if (code && (await readRoom(cardId)).repo === repo) {
      await saveStructure(cardId, { at: now, ...code });
      return (await setAuto(cardId, { state: "done", at: now, source: "code", sha, syncNote: "", syncError: "", ...(demoFrom ? { demo: demoFrom } : {}) }, () => ({ structureUrl: "auto" }))).setup.auto;
    }
  }

  if (!process.env.ANTHROPIC_API_KEY && !options.ask) return fail("AI_NOT_SET");
  if (pickFiles(blobs).length === 0) return fail("STRUCTURE_EMPTY");
  if (!(await takeAiSlot(cardId, now))) return fail("AI_LIMIT");

  // 입구 화면 → 그 파일이 가져오는 화면(두 단계, 20개까지)을 먼저 읽힘 — 한 페이지 앱은 화면이 components 아래에 있다.
  const texts = new Map<string, string>();
  const read = async (paths: string[]) => {
    const need = paths.filter((p) => !texts.has(p));
    for (let i = 0; i < need.length; i += 8) {
      const chunk = await Promise.all(need.slice(i, i + 8).map(async (path) => [path, (await ghFile(fetcher, repo, path, branch)) ?? ""] as const));
      for (const [path, text] of chunk) texts.set(path, text);
    }
  };
  const all = new Set(blobs.map((b) => b.path));
  const first: string[] = [];
  let layer = entryFiles([...all]);
  for (let depth = 0; depth < 3 && layer.length > 0 && first.length < 20; depth++) {
    await read(layer);
    for (const p of layer) if (!first.includes(p) && first.length < 20) first.push(p);
    layer = layer.flatMap((p) => importedPaths(p, texts.get(p) ?? "", all)).filter((p) => !first.includes(p) && /\.(tsx|jsx|vue|dart)$/.test(p));
  }
  const picked = pickFiles(blobs, 45, first);
  await read(picked);
  const files = picked.map((path) => ({ path, text: texts.get(path) ?? "" })).filter((f) => f.text);
  const prompt = structurePrompt({ repo, demoUrl, tree: blobs.map((b) => b.path).filter((p) => !/(^|\/)(node_modules|\.git)\//.test(p)), files: bundleFiles(files, 6000, 180_000, first.slice(0, 3)) });
  const answer = await ask(prompt);
  if (!answer.ok) return fail(answer.error === "AI_NOT_SET" ? "AI_NOT_SET" : "AI_FAILED");
  const json = extractJson(answer.text);
  const features = cleanStructure(json);
  if (!features || features.length === 0) return fail("AI_FAILED");
  await saveStructure(cardId, { at: now, features, screens: cleanScreens(json) });
  return (await setAuto(cardId, { state: "done", at: now, source: "ai", sha, syncNote: "", syncError: "", ...(demoFrom ? { demo: demoFrom } : {}) }, () => ({ structureUrl: "auto" }))).setup.auto;
}

/** 구조도 파일 하나를 읽어 모양대로 거름. 없거나 틀리면 null. */
async function readStructureFile(fetcher: Fetcher, repo: string, path: string, ref: string): Promise<StructureData | null> {
  const text = await ghFile(fetcher, repo, path, ref);
  if (!text) return null;
  try {
    const json: unknown = JSON.parse(text);
    const features = cleanStructure(json);
    return features && features.length > 0 ? { features, screens: cleanScreens(json) } : null;
  } catch {
    return null;
  }
}

export type SyncOptions = { fetcher?: Fetcher; ask?: Ask; now?: number; /** 웹훅이 알려 준 새 커밋(없으면 기본 브랜치를 물어봄). */ head?: string };

/**
 * 바뀐 만큼만 구조도 고치기. 자동 구조도(structureUrl "auto")일 때만 — 맞춘 커밋(auto.sha)이 없으면 지금 커밋을 적고 끝.
 * 돌려주는 값: 바뀐 요약("" = 차이 없음) 또는 실패 이유.
 */
export async function runAutoSync(cardId: string, options: SyncOptions = {}): Promise<{ note: string; error: string }> {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now();
  const ask: Ask = options.ask ?? ((prompt) => askLong(prompt));
  const start = await readRoom(cardId);
  const auto = start.setup.auto;
  const none = { note: "", error: "" };
  if (!start.repo || start.structureUrl !== "auto" || !autoCanRun(auto, now)) return none;
  const repo = start.repo;
  const base = auto.sha;
  await setAuto(cardId, { checkedAt: now });

  let head = options.head ?? "";
  if (!head) {
    const info = await ghJson<{ default_branch?: string }>(fetcher, `/repos/${repo}`);
    if (!info.ok) return none;
    const commit = await ghJson<{ sha?: string }>(fetcher, `/repos/${repo}/commits/${encodeURIComponent(info.value.default_branch || "HEAD")}`);
    head = commit.ok && typeof commit.value.sha === "string" ? commit.value.sha : "";
  }
  if (!head || head === base) return none;
  // 새 커밋 — 진단도 다시(모듈·앱 껍데기가 생겼을 수 있음).
  await runDiagnose(cardId, { fetcher, now, ref: head });
  // 맞춘 커밋을 모르는 방(이 기능 전에 만든 구조도) — 지금 커밋부터 따라감.
  if (!base) {
    await setAuto(cardId, { sha: head });
    return none;
  }

  await setAuto(cardId, { state: "running", at: now });
  const finish = async (note: string, error: string, patch: Partial<AutoState> = {}) => {
    await setAuto(cardId, { state: "done", at: now, syncAt: now, syncNote: note || (error ? auto.syncNote : ""), syncError: error, ...patch });
    if (note) await addTimeline(cardId, { kind: "note", text: `구조도 · ${note}`, account: null, at: now });
    return { note, error };
  };
  const stillSame = async () => {
    const room = await readRoom(cardId);
    return room.repo === repo && room.structureUrl === "auto";
  };

  const cmp = await ghJson<{ files?: { filename?: string; status?: string; previous_filename?: string }[] }>(fetcher, `/repos/${repo}/compare/${base}...${head}`);
  // 기록이 바뀌어(강제 push 등) 비교할 수 없으면 커밋만 옮기고 알림 — "다시 만들기"로 새로.
  if (!cmp.ok || !Array.isArray(cmp.value.files)) return finish("", "SYNC_BASE_LOST", { sha: head });
  const { changed, removed } = changedPaths(cmp.value.files);
  const cached = await readStructure(cardId);
  const current: StructureData = { features: cached?.features ?? [], screens: cached?.screens ?? [] };
  const save = async (next: StructureData) => {
    if (!(await stillSame())) return { note: "", error: "" };
    const note = diffSummary(structureDiff(current, next));
    await saveStructure(cardId, { at: now, ...next });
    return finish(note, "", { sha: head });
  };

  // 구조도 파일이 바뀜 → 그 파일 그대로(엔진 앱 — 생성기가 만든 차이). AI 구조도였어도 파일이 생겼으면 파일로.
  const filePath = STRUCTURE_PATHS.find((p) => changed.includes(p));
  if (filePath) {
    const next = await readStructureFile(fetcher, repo, filePath, head);
    if (next) {
      await setAuto(cardId, { source: "file" });
      return save(next);
    }
  }
  const code = changed.filter(readablePath);
  const gone = removed.filter(readablePath);
  const codeChanged = code.length > 0 || gone.length > 0 || changed.some((p) => /\.(xml|kt)$/.test(p));

  // 코드에서 뽑은 구조도 — 같은 파서로 다시(바뀐 파일만 새로 읽음)
  if (auto.source === "code") {
    if (!codeChanged) return finish("", "", { sha: head });
    const tree = await ghJson<{ tree?: Blob[] }>(fetcher, `/repos/${repo}/git/trees/${head}?recursive=1`);
    if (!tree.ok || !Array.isArray(tree.value.tree)) return finish("", "SYNC_READ_FAILED");
    const next = await codeStructureOf(fetcher, cardId, repo, head, tree.value.tree.filter((t) => t.type === "blob"));
    if (!next) return finish("", "SYNC_READ_FAILED");
    return save({ features: next.features, screens: next.screens.map((s) => ({ ...s, image: s.image || current.screens.find((c) => c.id === s.id)?.image || "" })) });
  }
  if (auto.source !== "ai") return finish("", "", { sha: head });
  if (!codeChanged) return finish("", "", { sha: head });
  if (!process.env.ANTHROPIC_API_KEY && !options.ask) return finish("", "AI_NOT_SET");
  if (!(await takeAiSlot(cardId, now, true))) return finish("", "AI_LIMIT");

  const picked = pickFiles(code.map((path) => ({ path })), AUTO_LIMITS.syncFiles);
  const files: { path: string; text: string }[] = [];
  for (let i = 0; i < picked.length; i += 8) {
    const chunk = await Promise.all(picked.slice(i, i + 8).map(async (path) => ({ path, text: (await ghFile(fetcher, repo, path, head)) ?? "" })));
    files.push(...chunk.filter((f) => f.text));
  }
  const answer = await ask(patchPrompt({ repo, current, files: bundleFiles(files, 8000, 120_000), removed: gone.slice(0, 50) }));
  if (!answer.ok) return finish("", answer.error === "AI_NOT_SET" ? "AI_NOT_SET" : "AI_FAILED");
  const next = applyStructurePatch(current, extractJson(answer.text));
  if (!next || next.features.length === 0) return finish("", "AI_FAILED");
  return save(next);
}

export type DiagnoseOptions = { fetcher?: Fetcher; now?: number; /** 읽을 커밋(없으면 기본 브랜치 지금 커밋). */ ref?: string };

/**
 * 저장소 진단 한 번(launch.ts diagnose) — 파일 목록(트리 한 번) + 설정 파일 몇 개(package.json·capacitor.config·app.json).
 * AI를 쓰지 않는다. 결과는 방 setup.launch. 저장소를 못 읽으면 null(그대로 둠).
 */
export async function runDiagnose(cardId: string, options: DiagnoseOptions = {}): Promise<Diagnosis | null> {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now();
  const room = await readRoom(cardId);
  if (!room.repo) return null;
  const repo = room.repo;
  let ref = options.ref ?? "";
  if (!ref) {
    const info = await ghJson<{ default_branch?: string }>(fetcher, `/repos/${repo}`);
    if (!info.ok) return null;
    const commit = await ghJson<{ sha?: string }>(fetcher, `/repos/${repo}/commits/${encodeURIComponent(info.value.default_branch || "HEAD")}`);
    ref = commit.ok && typeof commit.value.sha === "string" ? commit.value.sha : info.value.default_branch || "HEAD";
  }
  const tree = await ghJson<{ tree?: Blob[] }>(fetcher, `/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`);
  // 빈 저장소(커밋 없음)는 GitHub가 409 — 구상 단계로 본다.
  let paths: string[];
  if (tree.ok) paths = Array.isArray(tree.value.tree) ? tree.value.tree.filter((t) => t.type === "blob").map((t) => t.path) : [];
  else if (tree.status === 409) paths = [];
  else return null;
  const present = DIAG_FILES.filter((p) => paths.includes(p));
  const texts = await ghFiles(fetcher, repo, ref, present);
  const files: Record<string, string> = {};
  for (const [p, text] of texts) if (text) files[p] = text;
  const diag = diagnose({ paths, files, demoUrl: (await readRoom(cardId)).demoUrl, sha: /^[0-9a-f]{40}$/.test(ref) ? ref : "", now });
  await changeRoom(cardId, (r) => (r.repo === repo ? { ...r, setup: { ...r.setup, launch: diag } } : r));
  // 서비스 소개의 개요 재료(README·PRODUCT.md의 소개 절 → package.json → 저장소 설명) — 실패해도 진단은 그대로.
  try {
    const docPaths = INTRO_DOCS.filter((p) => paths.includes(p));
    const docs: Record<string, string> = {};
    for (const [p, text] of await ghFiles(fetcher, repo, ref, docPaths)) if (text) docs[p] = text.slice(0, 200_000);
    let src = introSource({ docs, pkg: files["package.json"] });
    if (!src.overview) {
      const info = await ghJson<{ description?: string | null }>(fetcher, `/repos/${repo}`);
      if (info.ok) src = introSource({ docs: {}, repoDescription: info.value.description });
    }
    if ((await readRoom(cardId)).repo === repo) await saveIntroSource(cardId, { ...src, sha: diag.sha ?? "" }, now);
  } catch (error) {
    console.error("[roomIntro]", error);
  }
  return diag;
}
