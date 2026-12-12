/**
 * 저장소 → 데모 주소·구조도 자동 준비(`ideas` 모듈)의 순수 부분 — GitHub·AI 호출은 server/roomAuto.ts.
 *
 * 데모: 저장소 홈페이지(https) → Production 배포의 성공 주소 순.
 * 구조도: 저장소의 public/structure.json·structure.json(엔진 앱은 npm run structure로 이미 있음) →
 *   없으면 코드 파일을 골라 AI에게 읽혀 같은 형식(features·screens, 화면마다 open 쿼리)으로 만든다.
 * 그 뒤 push·병합마다: structure.json이 바뀌었으면 그 파일(차이만 요약), AI로 만든 구조도면 바뀐 파일만 읽혀
 *   바뀐 기능·화면만 덮어쓴다(structureDiff · patchPrompt · applyStructurePatch).
 */

import { cleanScreens, cleanStructure, type StructureFeatureView, type StructureScreenView } from "./room.ts";

/** 저장소 정보에서 데모 주소 후보: https 홈페이지만(http면 https로 바꿔 봄). */
export function homepageDemo(homepage: unknown): string {
  if (typeof homepage !== "string" || !homepage.trim()) return "";
  let raw = homepage.trim();
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const url = new URL(raw.replace(/^http:/i, "https:"));
    if (url.protocol !== "https:" || !url.hostname.includes(".")) return "";
    if (/^(github\.com|www\.github\.com)$/i.test(url.hostname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

export type DeploymentRow = { id: number; environment?: string; production_environment?: boolean; created_at?: string };

/** Production 배포만, 최근 것부터. */
export function productionDeployments(rows: DeploymentRow[]): DeploymentRow[] {
  return rows
    .filter((d) => d.production_environment === true || String(d.environment ?? "").toLowerCase() === "production")
    .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
}

/** 저장소에 이미 있는 구조도 파일 위치(앞에 있는 것부터 찾음). */
export const STRUCTURE_PATHS = ["public/structure.json", "structure.json"] as const;

const SKIP_DIR = /(^|\/)(node_modules|\.git|\.next|dist|build|out|coverage|vendor|android|ios|\.github|\.vscode|public|static|assets|fonts|images|img|__snapshots__|\.claude)(\/|$)/i;
const CODE_EXT = /\.(tsx?|jsx?|mjs|vue|svelte|py|rb|go|kt|swift|dart|java|php|rs)$/i;
const TEST = /(\.test\.|\.spec\.|(^|\/)tests?\/|(^|\/)__tests__\/|\.stories\.|\.d\.ts$)/i;

/** 첫 화면 파일(앱의 입구) — 이 파일들이 가져오는 화면을 먼저 읽힌다. */
export function entryFiles(paths: string[]): string[] {
  const entries = [/^(src\/)?app\/page\.(tsx|jsx|ts|js)$/, /^(src\/)?pages\/(index|_app)\.(tsx|jsx|ts|js)$/, /^(src\/)?(App|main)\.(tsx|jsx|vue|ts|js)$/, /^lib\/main\.dart$/];
  return paths.filter((p) => entries.some((re) => re.test(p)));
}

/**
 * 파일이 가져오는(import) 저장소 안 파일들 — "@/…"(= src/…)와 상대 경로만, 확장자·index를 채워 찾음.
 */
export function importedPaths(from: string, text: string, all: Set<string>): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const hit = resolveImport(from, m[1] ?? m[2] ?? "", all);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** import 경로 하나 → 저장소 안 파일("@/"= src/, "~/"·"@@/"= 루트, 상대 경로). 패키지면 "". */
export function resolveImport(from: string, spec: string, all: Set<string>): string {
  let bases: string[][];
  if (spec.startsWith("@/")) bases = [["src", ...spec.slice(2).split("/")], spec.slice(2).split("/")];
  else if (spec.startsWith("~/") || spec.startsWith("@@/")) bases = [spec.replace(/^(~|@@)\//, "").split("/")];
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    const base = from.split("/").slice(0, -1);
    for (const seg of spec.split("/")) {
      if (seg === "..") base.pop();
      else if (seg !== ".") base.push(seg);
    }
    bases = [base];
  } else return "";
  const exts = [".tsx", ".ts", ".jsx", ".js", ".vue", ".svelte"];
  for (const base of bases) {
    const stem = base.join("/");
    const hit = [stem, ...exts.map((e) => stem + e), ...exts.map((e) => `${stem}/index${e}`)].find((p) => all.has(p));
    if (hit) return hit;
  }
  return "";
}

/** AI가 읽을 만한 파일인가(코드·README·package.json·AGENTS.md — 시험·빌드 결과·그림 빼고). */
export function readablePath(path: string): boolean {
  if (SKIP_DIR.test(path) || TEST.test(path)) return false;
  return CODE_EXT.test(path) || /^readme(\.\w+)?$/i.test(path) || /^(package\.json|pubspec\.yaml)$/i.test(path) || /(^|\/)(agents|claude)\.md$/i.test(path);
}

/**
 * AI가 읽을 파일 고르기: 사람이 쓰는 화면·API·설명을 먼저, 시험·빌드 결과·그림은 빼고.
 * first(입구 화면이 가져오는 파일)는 설명 다음에 먼저. API 라우트는 15개, 페이지는 12개까지만(화면 몫을 남김).
 * 점수 높은 순으로 max개.
 */
export function pickFiles(paths: { path: string; size?: number }[], max = 45, first: string[] = []): string[] {
  const score = (p: string): number => {
    const lower = p.toLowerCase();
    const depth = p.split("/").length;
    if (/^readme(\.\w+)?$/i.test(p)) return 100;
    if (lower === "package.json" || lower === "pubspec.yaml") return 95;
    if (/(^|\/)(agents|claude)\.md$/i.test(p)) return 90;
    if (/(^|\/)(app|pages)\/.*(page|layout)\.(tsx|jsx|ts|js)$/i.test(p)) return 80 - depth;
    if (/(^|\/)app\/api\/.*route\.(ts|js)$/i.test(p)) return 75 - depth;
    if (/(^|\/)pages\/api\//i.test(p)) return 74 - depth;
    if (/(^|\/)(App|Home|Main|Root|Router|routes?|navigation|tabs?)\.(tsx|jsx|ts|js|vue|dart|kt|swift)$/i.test(p)) return 72;
    if (/(^|\/)(screens?|views?|pages|routes)\//i.test(p)) return 60 - depth;
    if (/(^|\/)components\//i.test(p)) return 45 - depth;
    if (/(^|\/)(lib|server|services?|api|store|hooks)\//i.test(p)) return 40 - depth;
    return 20 - depth;
  };
  const counts: Record<string, number> = {};
  return paths
    .filter((f) => {
      if ((f.size ?? 0) > 200_000) return false;
      return readablePath(f.path);
    })
    .map((f) => ({ path: f.path, score: first.includes(f.path) ? 85 - first.indexOf(f.path) / 100 : score(f.path) }))
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .filter((f) => {
      if (first.includes(f.path)) return true;
      if (/(^|\/)app\/api\/|(^|\/)pages\/api\//i.test(f.path)) return (counts.api = (counts.api ?? 0) + 1) <= 15;
      if (/(^|\/)(app|pages)\/.*(page|layout)\.(tsx|jsx|ts|js)$/i.test(f.path)) return (counts.page = (counts.page ?? 0) + 1) <= 12;
      return true;
    })
    .slice(0, max)
    .map((f) => f.path);
}

/** 파일 내용 묶기: 파일마다 perFile자(big에 든 파일 — 입구 화면 — 은 4배), 모두 합쳐 total자까지. */
export function bundleFiles(files: { path: string; text: string }[], perFile = 6000, total = 180_000, big: string[] = []): string {
  let out = "";
  for (const f of files) {
    const limit = big.includes(f.path) ? perFile * 4 : perFile;
    const body = f.text.length > limit ? `${f.text.slice(0, limit)}\n… (이하 생략)` : f.text;
    const block = `\n=== ${f.path} ===\n${body}\n`;
    if (out.length + block.length > total) break;
    out += block;
  }
  return out;
}

/** AI에게 보내는 지시 — 방이 읽는 structure.json 형식 그대로. */
export function structurePrompt(input: { repo: string; demoUrl: string; tree: string[]; files: string }): string {
  return [
    `GitHub 저장소 ${input.repo}의 코드를 읽고, 이 앱의 구조도를 JSON 하나로 만들어 줘.`,
    input.demoUrl ? `배포 주소: ${input.demoUrl}` : "",
    "",
    "형식(이 모양 그대로, 다른 글 없이 JSON만):",
    "{",
    '  "features": [ { "id": "menu", "label": "메뉴", "summary": "한 줄 설명", "description": "",',
    '      "tabs": [ { "id": "menu", "label": "메뉴" } ],',
    '      "actions": [ { "id": "menu.list", "name": "list", "label": "목록 보기", "args": "", "result": "", "note": "", "admin": false } ],',
    '      "links": [ { "to": "account", "kind": "requires", "label": "계정" } ],',
    '      "files": [ { "kind": "screen", "path": "src/app/menu/page.tsx" } ] } ],',
    '  "screens": [ { "id": "home", "label": "홈", "feature": "menu", "image": "", "open": "?tab=home",',
    '      "parts": [ { "id": "home.list", "label": "목록", "path": "src/app/page.tsx", "actions": ["menu.list"] } ] } ]',
    "}",
    "",
    "규칙:",
    "- features: 사용자가 쓰는 기능 묶음 4~15개. id는 영문 소문자로 시작(a-z, 숫자, -). label·summary는 한국어로 짧게.",
    "- actions: 그 기능의 서버 API·동작(라우트·함수). id는 \"기능id.동작\", admin은 관리자만 쓰는 동작이면 true.",
    "- links.kind: requires(이 기능이 그 기능을 써야 함) 또는 shared(함께 쓰는 공용 기능: 계정·알림·결제 등). to는 다른 기능 id.",
    "- files.kind: screen · api · rules · store · test 중 하나, path는 저장소 안 실제 경로.",
    "- screens: 앱의 화면(탭·페이지) 3~20개. feature는 그 화면의 기능 id(없으면 null). image는 \"\".",
    "- open: 배포 주소 뒤에 붙여 그 화면을 바로 여는 쿼리(\"?tab=home\"처럼 ?로 시작, 이름=값만). 코드에서 쿼리로 화면을 고르는 경우에만 쓰고, 경로로만 갈 수 있으면 \"\".",
    "- parts: 화면 안 구역(목록·입력 칸·버튼 묶음) 2~8개, actions는 그 구역이 부르는 동작 id.",
    "- 코드에 없는 기능을 지어내지 않는다.",
    "",
    "파일 목록(일부):",
    input.tree.slice(0, 400).join("\n"),
    "",
    "파일 내용:",
    input.files,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** AI 답에서 JSON 덩어리 꺼내기(```json 감싸기·앞뒤 글이 있어도). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
}

// ── 바뀐 만큼만 고치기(push·병합 뒤) ──

export type StructureData = { features: StructureFeatureView[]; screens: StructureScreenView[] };
export type IdDiff = { added: string[]; changed: string[]; removed: string[] };
export type StructureDiff = { features: IdDiff; screens: IdDiff };

/** 두 구조도의 차이(기능·화면 id 기준, 이름으로 돌려줌). */
export function structureDiff(before: StructureData, after: StructureData): StructureDiff {
  const diff = <T extends { id: string; label: string }>(a: T[], b: T[]): IdDiff => {
    const old = new Map(a.map((x) => [x.id, JSON.stringify(x)]));
    const now = new Set(b.map((x) => x.id));
    return {
      added: b.filter((x) => !old.has(x.id)).map((x) => x.label),
      changed: b.filter((x) => old.has(x.id) && old.get(x.id) !== JSON.stringify(x)).map((x) => x.label),
      removed: a.filter((x) => !now.has(x.id)).map((x) => x.label),
    };
  };
  return { features: diff(before.features, after.features), screens: diff(before.screens, after.screens) };
}

/** 차이 한 줄 요약 — "화면 +1 · 기능 바뀜 2 · 기능 −1". 바뀐 것이 없으면 "". */
export function diffSummary(diff: StructureDiff): string {
  const parts: string[] = [];
  for (const [name, d] of [["화면", diff.screens], ["기능", diff.features]] as const) {
    if (d.added.length) parts.push(`${name} +${d.added.length}`);
    if (d.changed.length) parts.push(`${name} 바뀜 ${d.changed.length}`);
    if (d.removed.length) parts.push(`${name} −${d.removed.length}`);
  }
  return parts.join(" · ");
}

/** 비교 API의 파일 줄 → 바뀐(추가·수정·이름 바꿈) 경로와 지운 경로. */
export function changedPaths(files: { filename?: string; status?: string; previous_filename?: string }[]): { changed: string[]; removed: string[] } {
  const changed: string[] = [];
  const removed: string[] = [];
  for (const f of files) {
    if (!f.filename) continue;
    if (f.status === "removed") removed.push(f.filename);
    else changed.push(f.filename);
    if (f.status === "renamed" && f.previous_filename) removed.push(f.previous_filename);
  }
  return { changed, removed };
}

/**
 * 지금 구조도 + 바뀐 파일 → AI에게 "바뀐 부분만" 묻는 글.
 * 답: { features: [고치거나 새로 생긴 기능 전체], screens: [...], removeFeatures: [id], removeScreens: [id] }
 */
export function patchPrompt(input: { repo: string; current: StructureData; files: string; removed: string[] }): string {
  return [
    `GitHub 저장소 ${input.repo}의 구조도(JSON)가 있다. 방금 코드가 바뀌었다. 바뀐 파일을 보고 구조도에서 달라져야 하는 부분만 알려 줘.`,
    "",
    "답 형식(다른 글 없이 JSON만):",
    '{ "features": [ 새로 생기거나 바뀐 기능 — 지금 구조도와 같은 모양의 기능 객체 전체 ],',
    '  "screens": [ 새로 생기거나 바뀐 화면 — 같은 모양의 화면 객체 전체 ],',
    '  "removeFeatures": [ 없어진 기능 id ], "removeScreens": [ 없어진 화면 id ] }',
    "",
    "규칙:",
    "- 바뀌지 않은 기능·화면은 넣지 않는다. 바뀐 것이 없으면 네 칸 모두 빈 배열.",
    "- 있던 것을 고칠 때는 같은 id를 쓴다. 새 페이지·탭은 새 화면, 새 API·기능 묶음은 새 기능(또는 있던 기능의 actions에 추가).",
    "- id는 영문 소문자로 시작(a-z, 숫자, -, .), label·summary는 한국어로 짧게. 화면 image는 \"\".",
    "- open: 배포 주소 뒤에 붙여 그 화면을 바로 여는 쿼리(\"?tab=home\"처럼). 쿼리로 화면을 고르지 않으면 \"\".",
    "- 코드에 없는 것을 지어내지 않는다. 바뀐 파일이 화면·기능과 상관없으면(설정·스타일·시험 등) 빈 답.",
    "",
    "지금 구조도:",
    JSON.stringify({ features: input.current.features, screens: input.current.screens.map((s) => ({ ...s, image: "" })) }),
    "",
    input.removed.length ? `지운 파일:\n${input.removed.join("\n")}\n` : "",
    "바뀐 파일(지금 내용):",
    input.files,
  ].join("\n");
}

/**
 * AI가 준 바뀐 부분을 지금 구조도에 덮어씀 — 같은 id는 그 자리에서 바꾸고, 새 것은 뒤에, 지울 것은 뺌.
 * 화면 캡처(image)는 AI가 모르니 있던 것을 둔다. 답 모양이 틀리면 null.
 */
export function applyStructurePatch(current: StructureData, patch: unknown): StructureData | null {
  const p = patch as { features?: unknown; screens?: unknown; removeFeatures?: unknown; removeScreens?: unknown } | null;
  if (!p || typeof p !== "object") return null;
  const features = cleanStructure({ features: Array.isArray(p.features) ? p.features : [] }) ?? [];
  const screens = cleanScreens({ screens: Array.isArray(p.screens) ? p.screens : [] });
  const ids = (v: unknown) => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const dropF = ids(p.removeFeatures);
  const dropS = ids(p.removeScreens);
  const merge = <T extends { id: string }>(base: T[], next: T[], drop: Set<string>, keep: (old: T, n: T) => T = (_o, n) => n): T[] => {
    const byId = new Map(next.map((x) => [x.id, x]));
    const out = base.filter((x) => !drop.has(x.id)).map((x) => (byId.has(x.id) ? keep(x, byId.get(x.id)!) : x));
    for (const x of next) if (!base.some((b) => b.id === x.id) && !drop.has(x.id)) out.push(x);
    return out;
  };
  return {
    features: merge(current.features, features, dropF).slice(0, 60),
    screens: merge(current.screens, screens, dropS, (old, n) => ({ ...n, image: n.image || old.image })).slice(0, 20),
  };
}
