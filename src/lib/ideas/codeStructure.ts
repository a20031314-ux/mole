/**
 * 코드에서 구조도 뽑기(`ideas` 모듈) — AI 없이, 앱이 이미 가진 층위(경로·라우터·탭·컴포넌트·API)를 그대로 읽는다.
 *
 * 파일 하나씩 parseFile → FileFacts(가져오는 파일·부르는 /api 주소·HTTP 메서드·머리 주석·제목·탭 전환·라우터 설정·한글 문구).
 * 모은 사실로 buildStructure → structure.json과 같은 { features, screens }.
 *
 *   화면(위에서부터, 겹치면 앞의 것):
 *     ① 탭 화면 — 한 컴포넌트가 상태 값으로 화면을 바꾸는 앱(`tab === "chat" ? <ChatWindow/>`).
 *        주소 쿼리로 탭을 고르면(`params.get("screen")`) open = "?screen=chat". 이름은 탭 목록의 label(문구 파일에서 한글)
 *     ② 라우터 설정 — React Router(`<Route path element>`, `{ path, element|component }`), Vue Router(`{ path, component }`)
 *     ③ 파일 경로 — Next.js app/·pages/, Nuxt pages/, SvelteKit routes/+page, Expo Router app/, Remix app/routes
 *     ④ Android(웹 화면이 없을 때만) — AndroidManifest activity, navigation XML fragment, Compose composable("경로")
 *   화면 안 구역 트리 = 그 화면 파일이 가져오는 컴포넌트(8개) → 그 안에서 가져오는 컴포넌트(4개씩, parent로 이음), 구역의 요소 = 그 컴포넌트(와 아래)가 부르는 API
 *   기능 = API 경로 첫 마디(app/api/<기능>/…), 동작 = 그 아래 라우트. 화면의 기능 = 가장 많이 부르는 기능,
 *     다른 기능을 부르면 links(계정·알림·결제 같은 공용은 shared). API가 없는 앱은 화면마다 기능 하나
 *
 * 읽을 파일은 seedFiles(경로만 보고) → 읽은 파일의 import를 따라 3단계(nextFiles). 서버(roomAuto)가 GitHub에서 읽고,
 * 파일마다 blob sha로 FileFacts를 저장해 다음 push 때는 바뀐 파일만 다시 읽는다.
 */

import { resolveImport } from "./autoStructure.ts";
import type { StructureFeatureView, StructureScreenView } from "./room.ts";

export type TabFacts = { variable: string; param: string; cases: { value: string; comp: string }[]; labels: Record<string, string> };
export type FileFacts = {
  /** 가져오는 저장소 안 파일. */
  imports: string[];
  /** 가져온 컴포넌트 이름 → 파일. */
  names: Record<string, string>;
  /** 부르는 /api 주소(쿼리·${} 앞까지). */
  api: string[];
  /** API 라우트 파일이 내보내는 HTTP 메서드. */
  methods: string[];
  /** 첫 주석의 첫 줄. */
  doc: string;
  /** 화면 제목(<h1>글</h1>, metadata title). */
  title: string;
  tabs: TabFacts | null;
  /** 라우터 설정: comp는 컴포넌트 이름 또는 "file:<경로>". */
  routes: { path: string; comp: string; name?: string }[];
  /** 한글 문구(key: "글") — 탭 이름 찾기용. */
  strings: Record<string, string>;
  /** Android: activity 이름·navigation fragment·composable 경로. */
  android: { id: string; label: string }[];
};

const CODE = /\.(tsx?|jsx?|mjs|vue|svelte)$/;
const SKIP = /(^|\/)(node_modules|\.git|\.next|dist|build|out|coverage|vendor|\.github|\.vscode|public|static|__tests__|\.claude|ios)(\/|$)|\.(test|spec|stories)\.|\.d\.ts$/;
const SHARED = new Set(["account", "accounts", "auth", "login", "user", "users", "me", "profile", "notifications", "notification", "push", "billing", "pay", "payment", "payments", "entitlement", "report", "upload", "media", "config", "settings"]);
const HIDDEN_ROUTE = /^\/(dev|debug|test|tests|playground|preview|sandbox|_)(\/|$)/;

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\[\[?\.{0,3}([^\]]+)\]\]?/g, "$1")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^(\d)/, "p$1") || "home";

// ── 경로만 보고 ──

/** API 라우트 파일 → "/api/…" 주소. 아니면 "". */
export function apiRouteOf(path: string): string {
  const strip = (s: string) => s.replace(/\/\([^)]*\)/g, "").replace(/\/index$/, "");
  let m = path.match(/(?:^|\/)app\/api\/(.+)\/route\.(ts|js|mjs)$/) ?? path.match(/(?:^|\/)app\/api\/()route\.(ts|js)$/);
  if (m) return strip(`/api/${m[1]}`).replace(/\/$/, "");
  m = path.match(/(?:^|\/)pages\/api\/(.+)\.(ts|js)$/);
  if (m) return strip(`/api/${m[1]}`);
  m = path.match(/(?:^|\/)(?:src\/)?routes\/api\/(.+)\/\+server\.(ts|js)$/);
  if (m) return strip(`/api/${m[1]}`);
  m = path.match(/(?:^|\/)server\/api\/(.+)\.(ts|js)$/); // Nuxt
  if (m) return strip(`/api/${m[1].replace(/\.(get|post|put|patch|delete)$/, "")}`);
  return "";
}

/** 파일 경로가 곧 화면 주소인 프레임워크 → 화면 주소. 아니면 "". */
export function pageRouteOf(path: string, pkg: string): string {
  const clean = (r: string) => {
    const out = ("/" + r)
      .replace(/\/\([^)]*\)/g, "")
      .replace(/\/@[^/]+/g, "")
      .replace(/\/index$/, "")
      .replace(/\/+/g, "/");
    return out.length > 1 ? out.replace(/\/$/, "") : "/";
  };
  if (SKIP.test(path) || /(^|\/)_[^/]*\//.test(path.replace(/(^|\/)(app|pages)\//, "$1"))) return "";
  let m = path.match(/^(?:src\/)?app\/(.*?)\/?page\.(tsx|jsx|ts|js|mdx)$/);
  if (m && !/(^|\/)api\//.test(m[1])) return clean(m[1]);
  m = path.match(/^(?:src\/)?pages\/(.+)\.(tsx|jsx|ts|js|vue)$/);
  if (m && !/^api\//.test(m[1]) && !/(^|\/)_(app|document|error|layout)$/.test(m[1]) && !/^(404|500)$/.test(m[1])) return clean(m[1]);
  m = path.match(/^(?:src\/)?routes\/(.*?)\/?\+page\.svelte$/);
  if (m) return clean(m[1]);
  if (/expo-router/.test(pkg)) {
    m = path.match(/^(?:src\/)?app\/(.+)\.(tsx|jsx|ts|js)$/);
    if (m && !/(^|\/)(_layout|\+[^/]*)$/.test(m[1])) return clean(m[1]);
  }
  if (/@remix-run|react-router-dev|"@react-router\//.test(pkg)) {
    m = path.match(/^app\/routes\/(.+)\.(tsx|jsx)$/);
    if (m) return clean(m[1].replace(/\._index$|^_index$/, "").replace(/\./g, "/").replace(/\$(\w+)/g, "[$1]"));
  }
  return "";
}

/** 경로만 보고 먼저 읽을 파일: package.json, 화면·API 파일, 입구, 라우터, Android 화면 정의. */
export function seedFiles(paths: string[], pkg = ""): string[] {
  const out = new Set<string>();
  for (const p of paths) {
    if (p === "package.json") out.add(p);
    if (SKIP.test(p)) continue;
    if (apiRouteOf(p) || pageRouteOf(p, pkg)) out.add(p);
    else if (/^(src\/)?(app\/page|app\/layout|pages\/(index|_app)|App|main|index|router|routes)\.(tsx|jsx|ts|js|vue)$/.test(p)) out.add(p);
    else if (/(^|\/)(router|routes?|navigation)(\/index)?\.(tsx|jsx|ts|js)$/i.test(p)) out.add(p);
    else if (/(^|\/)AndroidManifest\.xml$/.test(p) && !/(^|\/)(build|android)\//.test(p)) out.add(p);
    else if (/\/res\/navigation\/[^/]+\.xml$/.test(p) && !/^android\//.test(p)) out.add(p);
    else if (/\/res\/values\/strings\.xml$/.test(p) && !/^android\//.test(p)) out.add(p);
    else if (/\/\w*(App|Nav|Navigation|NavHost|NavGraph|Activity|Screens?)\.kt$/.test(p) && !/^android\//.test(p)) out.add(p);
  }
  return [...out];
}

// ── 파일 하나 읽기 ──

/** 파일 하나의 사실. all = 저장소 파일 전부(import 경로 찾기). */
export function parseFile(path: string, text: string, all: Set<string>): FileFacts {
  const facts: FileFacts = { imports: [], names: {}, api: [], methods: [], doc: "", title: "", tabs: null, routes: [], strings: {}, android: [] };
  if (/\.xml$/.test(path)) return parseXml(path, text, facts);
  if (/\.kt$/.test(path)) {
    for (const m of text.matchAll(/composable\(\s*(?:route\s*=\s*)?(?:"([\w/{}-]+)"|([\w.]+?)(?:\.route)?\s*[,)])/g)) {
      const raw = m[1] ?? (m[2] ?? "").split(".").pop() ?? "";
      const id = raw.split("/")[0].replace(/[{}]/g, "");
      if (id && !facts.android.some((a) => a.id === id)) facts.android.push({ id, label: id });
    }
    return facts;
  }
  if (path === "package.json") return facts;

  // import — 이름까지
  for (const m of text.matchAll(/import\s+(?:type\s+)?([\w$]+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g)) {
    const file = resolveImport(path, m[3], all);
    if (!file) continue;
    if (!facts.imports.includes(file)) facts.imports.push(file);
    // 컴포넌트 이름(대문자로 시작)만 — 탭·라우터가 그리는 것을 파일로 찾을 때
    if (m[1] && /^[A-Z]/.test(m[1])) facts.names[m[1]] = file;
    for (const part of (m[2] ?? "").split(",")) {
      const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/).pop()?.trim();
      if (name && /^[A-Z][\w$]*$/.test(name) && !/^type\s/.test(part.trim())) facts.names[name] = file;
    }
  }
  for (const m of text.matchAll(/(?:const|let)\s+([\w$]+)\s*=\s*(?:dynamic|lazy|React\.lazy|defineAsyncComponent)\(\s*(?:async\s*)?\(\)\s*=>\s*import\(\s*["']([^"']+)["']/g)) {
    const file = resolveImport(path, m[2], all);
    if (!file) continue;
    if (!facts.imports.includes(file)) facts.imports.push(file);
    facts.names[m[1]] = file;
  }
  for (const m of text.matchAll(/export\s+(?:\*|\{[^}]*\})\s+from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    const file = resolveImport(path, m[1] ?? m[2], all);
    if (file && !facts.imports.includes(file)) facts.imports.push(file);
  }

  // 부르는 API
  for (const m of text.matchAll(/["'`](\/api\/[a-z0-9][\w\-/.]*)/gi)) {
    const url = m[1].replace(/\/$/, "").replace(/\.\w+$/, "");
    if (!facts.api.includes(url) && facts.api.length < 60) facts.api.push(url);
  }

  // API 라우트의 메서드
  for (const m of text.matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b|export\s+const\s+\{([^}]*)\}/g)) {
    const names = m[1] ? [m[1]] : (m[2] ?? "").split(",").map((s) => s.trim().split(/\s*:\s*/)[0]);
    for (const n of names) if (/^(GET|POST|PUT|PATCH|DELETE)$/.test(n) && !facts.methods.includes(n)) facts.methods.push(n);
  }

  // 첫 주석 첫 줄(API 라우트만 — 기능·동작 이름)
  const comment = text.match(/\/\*\*?\s*\n?\s*\*?\s*([^\n*][^\n]*)/) ?? text.match(/^\s*\/\/\s*([^\n]+)/m);
  if (comment && apiRouteOf(path)) facts.doc = clip(comment[1].replace(/\*\/\s*$/, "").trim(), 200);

  // 제목
  const title = text.match(/<h1[^>]*>\s*([^<{}\n]{1,40}?)\s*<\/h1>/) ?? text.match(/\btitle:\s*["']([^"'\n]{1,40})["']/);
  if (title) facts.title = title[1].split(/\s+[|·–—-]\s+/)[0].trim();

  // 문구(key: "글") — 문구 사전 파일만(이름이 copy·i18n·locale… 이거나 문구가 40개 넘는 파일). 같은 key는 한글 것을 앞세움
  const dictionary = /(copy|i18n|locale|lang|messages|strings|texts?|labels?|dict)/i.test(path.split("/").pop() ?? "");
  for (const m of text.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*["'`]([^"'`\n$]{1,40})["'`]/g)) {
    const had = facts.strings[m[1]];
    const hangul = /[가-힣]/.test(m[2]);
    if (had === undefined ? Object.keys(facts.strings).length < 1500 : hangul && !/[가-힣]/.test(had)) facts.strings[m[1]] = m[2];
  }
  if (!dictionary && Object.keys(facts.strings).length < 40) facts.strings = {};

  facts.tabs = parseTabs(text);
  facts.routes = parseRoutes(path, text, all);
  return facts;
}

function parseXml(path: string, text: string, facts: FileFacts): FileFacts {
  if (/AndroidManifest\.xml$/.test(path)) {
    for (const m of text.matchAll(/<activity\b([^>]*)>/g)) {
      const name = m[1].match(/android:name="([^"]+)"/)?.[1] ?? "";
      if (!name) continue;
      const short = name.split(".").pop() ?? name;
      facts.android.push({ id: short, label: m[1].match(/android:label="([^"@][^"]*)"/)?.[1] ?? short.replace(/Activity$/, "") });
    }
  } else if (/\/navigation\//.test(path)) {
    for (const m of text.matchAll(/<(fragment|dialog|activity|composable)\b([^>]*)>/g)) {
      const id = m[2].match(/android:id="@\+id\/([\w]+)"/)?.[1] ?? "";
      if (id) facts.android.push({ id, label: m[2].match(/android:label="([^"@][^"]*)"/)?.[1] ?? id.replace(/Fragment$/, "") });
    }
  } else if (/strings\.xml$/.test(path)) {
    for (const m of text.matchAll(/<string name="([\w]+)">([^<]{1,60})<\/string>/g)) if (Object.keys(facts.strings).length < 800) facts.strings[m[1]] = m[2];
  }
  return facts;
}

/**
 * 한 상태 값으로 화면을 바꾸는 곳: `v === "chat" ? <ChatWindow/>`, `v === "map" && <Map/>`, `<Rooms visible={v === "rooms"}/>`.
 * 값이 둘 이상 컴포넌트와 이어진 변수 하나(가장 많은 것). 주소 쿼리 이름과 탭 목록의 label도.
 */
export function parseTabs(text: string): TabFacts | null {
  const byVar = new Map<string, Map<string, Map<string, number>>>();
  for (const m of text.matchAll(/\b([a-zA-Z_$][\w$]*)\s*===\s*["']([a-z][\w-]{0,30})["']/g)) {
    const at = m.index ?? 0;
    const comp = tagAround(text, at) || tagAfter(text, at + m[0].length);
    if (!comp) continue;
    const values = byVar.get(m[1]) ?? new Map<string, Map<string, number>>();
    const comps = values.get(m[2]) ?? new Map<string, number>();
    comps.set(comp, (comps.get(comp) ?? 0) + 1);
    values.set(m[2], comps);
    byVar.set(m[1], values);
  }
  let best: [string, Map<string, Map<string, number>>] | null = null;
  for (const entry of byVar) if (entry[1].size >= 2 && (!best || entry[1].size > best[1].size)) best = entry;
  if (!best) return null;
  const cases = [...best[1]].map(([value, comps]) => ({ value, comp: [...comps].sort((a, b) => b[1] - a[1])[0][0] }));
  // 같은 컴포넌트를 여러 값이 쓰면(공용 틀) 탭이 아님
  if (new Set(cases.map((c) => c.comp)).size < 2) return null;
  const param = text.match(/\.get\(\s*["'](tab|screen|view|page|section|mode|menu)["']\s*\)/)?.[1] ?? "";
  const labels: Record<string, string> = {};
  for (const m of text.matchAll(/id:\s*["']([a-z][\w-]*)["'](?:\s+as\s+const)?\s*,\s*(?:label|title|name):\s*([^,}\n]+)/g)) {
    if (!(m[1] in labels)) labels[m[1]] = m[2].trim();
  }
  return { variable: best[0], param, cases, labels };
}

/** 그 위치가 어떤 JSX 태그의 속성 안이면 그 태그 이름. */
function tagAround(text: string, at: number): string {
  const before = text.slice(Math.max(0, at - 600), at);
  const open = before.lastIndexOf("<");
  if (open < 0) return "";
  const piece = before.slice(open);
  const m = piece.match(/^<([A-Z][\w.]*)[\s\n]/);
  if (!m) return "";
  if (/\/>|<\/|>\s*\n/.test(piece.slice(m[0].length).replace(/=>/g, "").replace(/\{[^{}]*\}/g, ""))) return "";
  return m[1];
}

/** 그 위치 바로 뒤(400자 안) 처음 그리는 컴포넌트 — 다른 비교가 나오기 전까지. */
function tagAfter(text: string, at: number): string {
  const after = text.slice(at, at + 400);
  const stop = after.search(/===|!==|\bcase\b/);
  const piece = stop >= 0 ? after.slice(0, stop) : after;
  const m = piece.match(/(?:^|[^\w$.])<([A-Z][\w.]*)[\s/>]/);
  return m ? m[1] : "";
}

/** React Router·Vue Router 설정. */
export function parseRoutes(path: string, text: string, all: Set<string>): { path: string; comp: string; name?: string }[] {
  if (!/react-router|vue-router|createBrowserRouter|createRouter|<Route\b|RouterProvider/.test(text)) return [];
  const out: { path: string; comp: string; name?: string }[] = [];
  const add = (p: string, comp: string, name = "") => {
    if (comp && !out.some((r) => r.path === p)) out.push({ path: p, comp, ...(name ? { name } : {}) });
  };
  for (const m of text.matchAll(/<Route\b([^>]*?)\/?>/g)) {
    const attrs = m[1];
    const p = attrs.match(/\bpath=["']([^"']*)["']/)?.[1] ?? (/\bindex\b/.test(attrs) ? "/" : "");
    const comp = attrs.match(/element=\{\s*<([A-Z][\w.]*)/)?.[1] ?? attrs.match(/(?:component|Component)=\{\s*([A-Z][\w.]*)/)?.[1] ?? "";
    if (p !== "" || comp) add(p || "/", comp);
  }
  for (const m of text.matchAll(/\bpath:\s*["'`]([^"'`]*)["'`]/g)) {
    const at = m.index ?? 0;
    const start = text.lastIndexOf("{", at);
    const nextPath = text.slice(at + m[0].length).search(/\bpath:/);
    const end = nextPath >= 0 ? Math.min(at + m[0].length + nextPath, at + 400) : at + 400;
    const body = text.slice(start < 0 ? at : start, end);
    let comp = body.match(/element:\s*<([A-Z][\w.]*)/)?.[1] ?? body.match(/(?:component|Component):\s*([A-Z][\w.]*)/)?.[1] ?? "";
    const lazy = body.match(/(?:component|lazy|Component):\s*(?:async\s*)?\(\)\s*=>\s*import\(\s*["']([^"']+)["']/)?.[1];
    if (lazy) {
      const file = resolveImport(path, lazy, all);
      if (file) comp = `file:${file}`;
    }
    add(m[1] || "/", comp, body.match(/\bname:\s*["'`]([^"'`]{1,40})["'`]/)?.[1] ?? "");
  }
  return out.slice(0, 40);
}

/** 읽은 파일에서 더 읽을 파일(import, 코드만). */
export function nextFiles(facts: FileFacts): string[] {
  return facts.imports.filter((p) => CODE.test(p) && !SKIP.test(p) && !apiRouteOf(p));
}

// ── 읽기 순서 ──

export type FactsCache = Record<string, { sha: string; facts: FileFacts }>;
export type CollectLimits = { files: number; depth: number };

/**
 * 읽을 파일을 정하고 읽어 사실을 모은다: 화면·입구 → 가져오는 파일(depth 단계, 가까운 것부터) → API 라우트.
 * read = 파일 원문 읽기(서버는 GitHub). sha가 cache와 같으면 다시 읽지 않는다(바뀐 파일만 다시 파싱).
 * 돌려주는 cache는 이번에 쓴 파일만.
 */
export async function collectFacts(
  blobs: { path: string; sha?: string }[],
  read: (paths: string[]) => Promise<Map<string, string>>,
  cache: FactsCache = {},
  limits: CollectLimits = { files: 700, depth: 5 },
): Promise<{ facts: Map<string, FileFacts>; cache: FactsCache; pkg: string; read: number }> {
  const paths = blobs.map((b) => b.path);
  const all = new Set(paths);
  const shaOf = new Map(blobs.map((b) => [b.path, b.sha ?? ""]));
  const facts = new Map<string, FileFacts>();
  const next: FactsCache = {};
  let readCount = 0;
  const pkgText = all.has("package.json") ? ((await read(["package.json"])).get("package.json") ?? "") : "";
  if (pkgText) readCount++;
  const load = async (list: string[]) => {
    const fresh: string[] = [];
    for (const p of list) {
      if (facts.has(p) || facts.size + fresh.length >= limits.files) continue;
      const sha = shaOf.get(p) ?? "";
      const hit = cache[p];
      if (sha && hit && hit.sha === sha) {
        facts.set(p, hit.facts);
        next[p] = hit;
      } else fresh.push(p);
    }
    const texts = fresh.length ? await read(fresh) : new Map<string, string>();
    readCount += fresh.length;
    for (const p of fresh) {
      const ff = parseFile(p, texts.get(p) ?? "", all);
      facts.set(p, ff);
      next[p] = { sha: shaOf.get(p) ?? "", facts: ff };
    }
  };
  const seeds = seedFiles(paths, pkgText).filter((p) => p !== "package.json");
  let layer = seeds.filter((p) => !apiRouteOf(p));
  for (let depth = 0; depth <= limits.depth && layer.length > 0; depth++) {
    await load(layer);
    if (depth === limits.depth) break;
    layer = [...new Set(layer.flatMap((p) => (facts.get(p) ? nextFiles(facts.get(p)!) : [])))].filter((p) => !facts.has(p));
  }
  await load(seeds.filter((p) => apiRouteOf(p)));
  return { facts, cache: next, pkg: pkgText, read: readCount };
}

// ── 모아서 구조도 ──

type Screen = StructureScreenView;
type Feature = StructureFeatureView;

/** 사실을 모아 구조도. 화면·기능을 하나도 못 찾으면 null(→ AI). */
export function buildStructure(paths: string[], facts: Map<string, FileFacts>, pkg = ""): { features: Feature[]; screens: Screen[] } | null {
  const f = (p: string) => facts.get(p);

  // API 라우트 → 기능·동작
  const routes = paths.map((p) => ({ path: p, url: apiRouteOf(p) })).filter((r) => r.url && !SKIP.test(r.path));
  const routeIds = new Map<string, string>(); // url → 동작 id
  const featureOfAction = new Map<string, string>();
  const featureMap = new Map<string, Feature>();
  for (const r of routes.sort((a, b) => a.url.localeCompare(b.url))) {
    const segs = r.url.replace(/^\/api\/?/, "").split("/").filter(Boolean);
    const fid = slug(segs[0] ?? "api");
    const rest = segs.slice(1).map((s) => slug(s));
    const id = clip([fid, ...rest].join(".") || fid, 80);
    routeIds.set(r.url, id);
    featureOfAction.set(id, fid);
    const doc = f(r.path)?.doc ?? "";
    const feature = featureMap.get(fid) ?? { id: fid, label: fid, summary: "", description: "", tabs: [], actions: [], links: [], files: [] };
    if (segs.length <= 1 && doc) {
      feature.label = shortLabel(doc) || fid;
      feature.summary = clip(doc, 300);
    }
    feature.actions.push({ id, name: (f(r.path)?.methods ?? []).join(",") || "", label: shortLabel(doc) || rest.join("/") || fid, args: "", result: "", note: clip(doc, 200), admin: /(^|\/)(ops|admin|internal|cron)(\/|$)/.test(r.url) });
    feature.files.push({ kind: "api", path: r.path });
    featureMap.set(fid, feature);
  }
  const actionOf = (url: string): string => {
    let u = url;
    while (u.startsWith("/api")) {
      const hit = routeIds.get(u);
      if (hit) return hit;
      const cut = u.lastIndexOf("/");
      if (cut <= 0) break;
      u = u.slice(0, cut);
    }
    return "";
  };
  const callsOf = (file: string, depth: number, seen = new Set<string>()): string[] => {
    if (seen.has(file)) return [];
    seen.add(file);
    const ff = f(file);
    if (!ff) return [];
    const own = ff.api.map(actionOf).filter(Boolean);
    const deeper = depth > 0 ? ff.imports.filter((p) => !apiRouteOf(p)).flatMap((p) => callsOf(p, depth - 1, seen)) : [];
    return [...new Set([...own, ...deeper])];
  };

  // 화면 후보
  const screens: (Screen & { file: string })[] = [];
  const pushScreen = (s: { id: string; label: string; open: string; file: string }) => {
    let id = slug(s.id);
    if (screens.some((x) => x.id === id)) {
      let n = 2;
      while (screens.some((x) => x.id === `${id}-${n}`)) n++;
      id = `${id}-${n}`;
    }
    screens.push({ id: clip(id, 40), label: clip(s.label || id, 40), feature: null, image: "", open: s.open, parts: [], file: s.file });
  };

  // ① 탭 화면 — 가장 큰 탭 묶음 하나
  // 입구(첫 화면 파일)에서 가까운 것 — 깊은 곳의 문제 종류 전환 같은 것을 탭으로 잡지 않게. 같으면 값이 많은 것.
  const dist = new Map<string, number>();
  let wave = paths.filter((p) => pageRouteOf(p, pkg) === "/" || /^(src\/)?(App|main|index)\.(tsx|jsx|vue|ts|js)$/.test(p));
  for (let d = 0; wave.length && d < 8; d++) {
    for (const p of wave) if (!dist.has(p)) dist.set(p, d);
    wave = wave.flatMap((p) => f(p)?.imports ?? []).filter((p) => !dist.has(p));
  }
  let tabFile = "";
  const tabScore = (p: string) => [dist.get(p) ?? 99, -(f(p)?.tabs?.cases.length ?? 0)] as const;
  for (const [p, ff] of facts) {
    if (!ff.tabs || (dist.get(p) ?? 99) > 3) continue;
    const [d, n] = tabScore(p);
    const best = tabFile ? tabScore(tabFile) : null;
    if (!best || d < best[0] || (d === best[0] && n < best[1])) tabFile = p;
  }
  const strings = (key: string): string => {
    let found = "";
    for (const ff of facts.values()) {
      const v = ff.strings[key];
      if (v && /[가-힣]/.test(v)) return v;
      if (v && !found) found = v;
    }
    return found;
  };
  if (tabFile) {
    const tabs = f(tabFile)!.tabs!;
    for (const c of tabs.cases) {
      const raw = tabs.labels[c.value] ?? "";
      const literal = raw.match(/^["'`]([^"'`]+)["'`]$/)?.[1];
      const key = raw.match(/\.([\w$]+)$/)?.[1];
      const label = literal ?? (key ? strings(key) : "") ?? "";
      pushScreen({ id: c.value, label: label || c.value, open: tabs.param ? `?${tabs.param}=${c.value}` : "", file: f(tabFile)!.names[c.comp.split(".")[0]] ?? "" });
    }
  }

  // ② 라우터 설정 — 안에 또 라우터를 둔 컴포넌트(겉 틀)는 빼고, 같은 주소는 처음 것만
  const seenRoutes = new Set<string>();
  for (const [p, ff] of facts) {
    for (const r of ff.routes) {
      const file = r.comp.startsWith("file:") ? r.comp.slice(5) : (ff.names[r.comp.split(".")[0]] ?? "");
      const route = r.path.startsWith("/") ? r.path : `/${r.path}`;
      if (HIDDEN_ROUTE.test(route) || route.includes("*") || seenRoutes.has(route)) continue;
      if (file && (f(file)?.routes.length ?? 0) > 0) continue;
      seenRoutes.add(route);
      const name = r.comp.startsWith("file:") ? (r.comp.split("/").pop() ?? "").replace(/\.\w+$/, "") : r.comp;
      const label = (file && f(file)?.title) || (r.name && !/^[a-z-]+$/.test(r.name) ? r.name : "") || (route === "/" ? name || "홈" : route);
      pushScreen({ id: route === "/" ? "home" : r.name && /^[a-z][\w-]*$/.test(r.name) ? r.name : route, label, open: openFor(route), file: file || p });
    }
  }

  // ③ 파일 경로 — 탭 화면이 있으면 그 탭을 그리는 첫 화면("/")은 뺌
  for (const p of paths) {
    const route = pageRouteOf(p, pkg);
    if (!route || HIDDEN_ROUTE.test(route)) continue;
    if (route === "/" && tabFile) continue;
    pushScreen({ id: route === "/" ? "home" : route, label: f(p)?.title || (route === "/" ? "홈" : route), open: openFor(route), file: p });
  }

  // ④ Android — 웹 화면이 없을 때만
  if (screens.length === 0) {
    const androidRows = [...facts].sort((a, b) => Number(/AndroidManifest/.test(a[0])) - Number(/AndroidManifest/.test(b[0])));
    const navFound = androidRows.some(([p, ff]) => !/AndroidManifest/.test(p) && ff.android.length > 0);
    for (const [p, ff] of androidRows) for (const a of navFound && /AndroidManifest/.test(p) ? [] : ff.android) pushScreen({ id: a.id.replace(/(Activity|Fragment|Screen)$/, "") || a.id, label: a.label, open: "", file: "" });
  }

  if (screens.length === 0 && featureMap.size === 0) return null;

  // 화면 안 구역·화면의 기능 — 여러 화면이 함께 쓰는 컴포넌트(아이콘·광고·계정 카드 같은 공통 UI)는 구역에서 뺌
  const childrenOf = (s: { file: string }) =>
    (s.file ? (f(s.file)?.imports ?? []) : []).filter((p) => /\.(tsx|jsx|vue|svelte)$/.test(p) && /\/[A-Z][\w]*\.\w+$|\/[\w-]+\.(vue|svelte)$/.test(p) && f(p));
  const used = new Map<string, number>();
  for (const s of screens) for (const p of new Set(childrenOf(s))) used.set(p, (used.get(p) ?? 0) + 1);
  const common = (p: string) => (used.get(p) ?? 0) >= Math.max(3, Math.ceil(screens.length / 3));
  for (const s of screens) {
    const ff = s.file ? f(s.file) : undefined;
    // 구역 트리: 화면이 가져오는 컴포넌트(8개) → 그 컴포넌트가 가져오는 컴포넌트(구역마다 4개, 한 단계 더) — parent로 이음
    const children = childrenOf(s).filter((p) => !common(p)).slice(0, 8);
    const taken = new Set<string>([s.file, ...children]);
    type Part = StructureScreenView["parts"][number];
    const partOf = (p: string, parent: string | null): Part => {
      const name = (p.split("/").pop() ?? p).replace(/\.\w+$/, "");
      return { id: clip(`${s.id}.${slug(name)}`, 80), label: clip(f(p)?.title || name, 40), path: p, actions: callsOf(p, parent ? 1 : 2).slice(0, 40), parent, kind: "part" };
    };
    const parts: Part[] = [];
    for (const c of children) {
      const top = partOf(c, null);
      if (parts.some((x) => x.id === top.id)) continue;
      parts.push(top);
      const grand = childrenOf({ file: c }).filter((p) => !common(p) && !taken.has(p)).slice(0, 4);
      for (const g of grand) {
        taken.add(g);
        const kid = partOf(g, top.id);
        if (!parts.some((x) => x.id === kid.id)) parts.push(kid);
      }
    }
    // 하위 구역이 부르는 것은 하위 구역에만(부모에 겹쳐 적지 않음)
    for (const top of parts) {
      const below = new Set(parts.filter((x) => x.parent === top.id).flatMap((x) => x.actions));
      if (below.size) top.actions = top.actions.filter((a) => !below.has(a));
    }
    const own = s.file ? (ff?.api ?? []).map(actionOf).filter(Boolean) : [];
    if (own.length || parts.length === 0) parts.unshift({ id: clip(`${s.id}.main`, 80), label: s.label, path: s.file, actions: [...new Set(own)].slice(0, 40), parent: null, kind: "part" });
    s.parts = parts;
    const counts = new Map<string, number>();
    for (const a of parts.flatMap((x) => x.actions)) {
      const fid = featureOfAction.get(a);
      if (fid) counts.set(fid, (counts.get(fid) ?? 0) + 1);
    }
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    const main = ranked.find(([fid]) => !SHARED.has(fid))?.[0] ?? ranked[0]?.[0] ?? null;
    s.feature = main;
    if (main) {
      const feature = featureMap.get(main)!;
      feature.tabs.push({ id: s.id, label: s.label });
      if (s.file && !feature.files.some((x) => x.path === s.file)) feature.files.unshift({ kind: "screen", path: s.file });
      for (const [other] of ranked.slice(0, 8)) {
        if (other === main || feature.links.some((l) => l.to === other)) continue;
        feature.links.push({ to: other, kind: SHARED.has(other) ? "shared" : "requires", label: featureMap.get(other)?.label ?? other });
      }
    }
  }

  // API가 없는 앱: 화면마다 기능 하나
  if (featureMap.size === 0) {
    for (const s of screens) {
      featureMap.set(s.id, { id: s.id.replace(/\./g, "-"), label: s.label, summary: "", description: "", tabs: [{ id: s.id, label: s.label }], actions: [], links: [], files: s.file ? [{ kind: "screen", path: s.file }] : [] });
      s.feature = s.id.replace(/\./g, "-");
    }
  }

  const features = [...featureMap.values()]
    .map((x) => ({ ...x, actions: x.actions.slice(0, 80), links: x.links.slice(0, 20), files: x.files.slice(0, 30), tabs: x.tabs.slice(0, 10) }))
    .sort((a, b) => b.tabs.length - a.tabs.length || b.actions.length - a.actions.length || a.id.localeCompare(b.id))
    .slice(0, 60);
  return { features, screens: screens.slice(0, 20).map((s) => ({ id: s.id, label: s.label, feature: s.feature, image: s.image, open: s.open, parts: s.parts })) };
}

/** 머리 주석 → 짧은 이름(첫 마디, 24자까지). */
function shortLabel(doc: string): string {
  const head = doc
    .replace(/^[A-Z]+(,\s*[A-Z]+)*\s+\/api\/\S+\s*[—:-]?\s*/, "")
    .split(/\s[—–-]\s|[.(:—]|\s\//)[0]
    .trim();
  return head.length > 0 && head.length <= 16 && /[가-힣]/.test(head) ? head : "";
}

/** 바로 열 수 있는 화면 주소(동적 경로면 ""). */
function openFor(route: string): string {
  return /[[\]:$*]/.test(route) ? "" : route;
}
