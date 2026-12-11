import { kvIncrBy } from "@community/core/server/kv.ts";
import { cleanDemoUrl, cleanScreens, cleanStructure, type Room } from "../ideas/room.ts";
import { autoCanRun, type AutoState } from "../ideas/setup.ts";
import { STRUCTURE_PATHS, bundleFiles, entryFiles, importedPaths, extractJson, homepageDemo, pickFiles, productionDeployments, structurePrompt, type DeploymentRow } from "../ideas/autoStructure.ts";
import { askLong } from "./ideasAi.ts";
import { changeRoom, readRoom, saveStructure } from "./roomStore.ts";

/**
 * 저장소 자동 준비(`ideas` 모듈) — 방에 저장소를 적으면 서버가 알아서:
 *   ① GitHub API로 저장소를 읽음 → 시작 단계 ② 끝(setup.repoOkAt). 못 읽으면 REPO_NO_ACCESS(비공개면 GITHUB_TOKEN 필요)
 *   ② 데모 주소가 비었으면: 저장소 홈페이지(https) → Production 배포의 성공 주소
 *   ③ 구조도가 없으면(또는 다시 만들기): 저장소의 public/structure.json·structure.json → 없으면 AI가 코드를 읽어 생성
 *      결과는 방 구조도 캐시(ideas:v1:struct)에, 방의 structureUrl은 "auto"
 *
 * 환경 변수(사용자가 Vercel에 직접):
 *   GITHUB_TOKEN        선택. 읽기 전용 토큰(fine-grained: Contents·Metadata·Deployments 읽기). 없으면 공개 저장소만(시간당 60번)
 *   ANTHROPIC_API_KEY   없으면 structure.json이 없는 저장소의 구조도는 못 만듦(AI_NOT_SET)
 *   IDEAS_STRUCT_MODEL  기본 claude-sonnet-5-5
 * AI 한도: 가게 하루 20번, 방 하루 3번(ideas:v1:autoday:<날>, ideas:v1:autocard:<카드>:<날> — 가게별, 2일).
 * 응답을 막지 않게 roomAutoLater.ts가 after()로 부른다. 테스트는 fetcher·ask를 바꿔 끼운다.
 */

export const AUTO_LIMITS = { tenantDay: 20, cardDay: 3 } as const;

type Fetcher = typeof fetch;
type Ask = (prompt: string) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
export type AutoOptions = { fetcher?: Fetcher; ask?: Ask; now?: number; /** 구조도를 다시 만듦(있어도). */ rebuild?: boolean };

const dayOf = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");

function ghHeaders(accept = "application/vnd.github+json"): Record<string, string> {
  const headers: Record<string, string> = { accept, "user-agent": "appgongbang-engine", "x-github-api-version": "2022-11-28" };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.authorization = `Bearer ${token}`;
  return headers;
}

async function ghJson<T>(fetcher: Fetcher, path: string): Promise<{ ok: true; value: T } | { ok: false; status: number }> {
  try {
    const res = await fetcher(`https://api.github.com${path}`, { headers: ghHeaders(), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, value: (await res.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}

/** 파일 한 개(원문). 없거나 1 MB 넘으면 null. */
async function ghFile(fetcher: Fetcher, repo: string, path: string, ref: string): Promise<string | null> {
  try {
    const res = await fetcher(`https://api.github.com/repos/${repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`, {
      headers: ghHeaders("application/vnd.github.raw+json"),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.length > 1_000_000 ? null : text;
  } catch {
    return null;
  }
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
async function takeAiSlot(cardId: string, now: number): Promise<boolean> {
  const day = dayOf(now);
  const card = await kvIncrBy(`ideas:v1:autocard:${cardId}:${day}`, 1, 2 * 86400);
  if (card > AUTO_LIMITS.cardDay) return false;
  const tenant = await kvIncrBy(`ideas:v1:autoday:${day}`, 1, 2 * 86400);
  return tenant <= AUTO_LIMITS.tenantDay;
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
  const branch = info.value.default_branch || "HEAD";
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
    return (await setAuto(cardId, { state: "done", at: now, source: "file", ...(demoFrom ? { demo: demoFrom } : {}) }, () => ({ structureUrl: "auto" }))).setup.auto;
  }

  const fail = async (error: string) => (await setAuto(cardId, { state: "failed", at: now, error, ...(demoFrom ? { demo: demoFrom } : {}) })).setup.auto;
  if (!process.env.ANTHROPIC_API_KEY && !options.ask) return fail("AI_NOT_SET");

  const tree = await ghJson<{ tree?: { path: string; type: string; size?: number }[] }>(fetcher, `/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  if (!tree.ok || !Array.isArray(tree.value.tree)) return fail("REPO_NO_ACCESS");
  const blobs = tree.value.tree.filter((t) => t.type === "blob");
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
  return (await setAuto(cardId, { state: "done", at: now, source: "ai", ...(demoFrom ? { demo: demoFrom } : {}) }, () => ({ structureUrl: "auto" }))).setup.auto;
}
