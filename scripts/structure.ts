/**
 * 구조도 뽑기 — 엔진 코드에서 "기능 → 하위 기능 → 연결 기능"을 읽어 public/structure.json으로 쓴다.
 *
 *   npm run structure            public/structure.json 쓰기
 *   npm run structure -- --check 지금 코드와 다르면 실패(커밋 전 확인용)
 *
 * 읽는 곳(사람이 손으로 그리지 않는다 — 코드가 바뀌면 다시 돌리면 된다):
 * - 기능: src/lib/modules.ts의 MODULES(id·label·summary·requires) + 머리 주석의 한 줄 설명
 * - 탭:   src/components/App.tsx의 TABS(feature가 그 모듈인 탭)
 * - 하위 기능: src/app/api/<모듈>/route.ts 머리 주석의 동작 목록("  action { 인자 } → 결과  설명")
 * - 연결 기능: requires(필요한 모듈) + 공용 기능(알림 notifyLater·결제 createInvoice·차단 등)을 쓰는지
 * - 파일: 화면·API·규칙·저장·테스트 경로(있는 것만)
 *
 * 화면(앱 지도 → 화면 → 요소 → 동작):
 * - 화면: App.tsx의 탭과 `tab === "id" && <컴포넌트` 대응
 * - 화면 안 구역: 그 컴포넌트가 가져오는 src/components 아래 화면 파일(깊이 5까지), 이름은 함수 머리 주석 첫 마디.
 *   가져온 쪽이 parent가 되어 트리를 이룬다(여러 곳에서 가져오면 먼저 닿은 쪽). 화면을 덮는 겹(`fixed inset-`)이 있으면 하위 화면
 * - 요소 → 동작: 구역 파일이 부르는 xxxApi.메서드 → src/lib/<모듈>/client.ts에서 그 메서드가 보내는 action
 * - 캡처: public/structure/screens/<화면 id>.png가 있으면 image로(scripts/structure-shots.py)
 * - 열 주소: open = 데모 주소에 붙일 쿼리(`?tab=<화면 id>` — App.tsx가 그 탭으로 연다). 구조도에서 화면을 누르면 데모가 그 탭으로 열린다
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string) => existsSync(join(ROOT, path));

export type StructureAction = { id: string; name: string; label: string; args: string; result: string; note: string; admin: boolean };
export type StructureLink = { to: string; kind: "requires" | "shared"; label: string };
export type StructureFeature = {
  id: string;
  label: string;
  summary: string;
  description: string;
  tabs: { id: string; label: string }[];
  actions: StructureAction[];
  links: StructureLink[];
  files: { kind: "screen" | "api" | "rules" | "store" | "test"; path: string }[];
};
/**
 * 화면 안 구역. parent = 이 구역을 품은 구역 id(null = 화면 맨 위) — 구역들이 화면 아래 트리를 이룬다.
 * kind = "screen"이면 화면을 덮고 따로 열리는 하위 화면(방·회의처럼 `fixed inset-` 겹), "part"면 화면 안 칸.
 */
export type StructurePart = { id: string; label: string; path: string; actions: string[]; parent: string | null; kind: "screen" | "part" };
export type StructureScreen = { id: string; label: string; feature: string | null; image: string; open: string; parts: StructurePart[] };
export type Structure = { version: 1; features: StructureFeature[]; screens: StructureScreen[] };

/** MODULES 배열의 { id, label, summary, requires } 묶음을 읽는다. */
export function parseModules(source: string): { id: string; label: string; summary: string; requires: string[] }[] {
  const start = source.indexOf("export const MODULES");
  const body = source.slice(start);
  const out: { id: string; label: string; summary: string; requires: string[] }[] = [];
  const re = /\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*summary:\s*"([^"]*)"([\s\S]*?)\n\s{2}\}/g;
  for (const m of body.matchAll(re)) {
    const requires = /requires:\s*\[([^\]]*)\]/.exec(m[4])?.[1].match(/"([^"]+)"/g)?.map((s) => s.slice(1, -1)) ?? [];
    out.push({ id: m[1], label: m[2], summary: m[3], requires });
  }
  return out;
}

/** modules.ts 머리 주석의 " * - id: 설명" 줄. */
export function parseModuleNotes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/^ \* - (\w+):\s+(.+)$/gm)) out[m[1]] = m[2].trim();
  return out;
}

/** App.tsx TABS의 { id, label, feature } 줄. */
export function parseTabs(source: string): { id: string; label: string; feature: string | null }[] {
  const out: { id: string; label: string; feature: string | null }[] = [];
  for (const m of source.matchAll(/^\s*\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)",\s*icon:.*$/gm)) out.push({ id: m[1], label: m[2], feature: /feature:\s*"([^"]+)"/.exec(m[0])?.[1] ?? null });
  return out;
}

/** text[i]가 "{"일 때 짝이 맞는 "}"까지(중첩 괄호 포함). 없으면 null. */
function balanced(text: string, i: number): { body: string; end: number } | null {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === "{") depth++;
    else if (text[j] === "}" && --depth === 0) return { body: text.slice(i, j + 1), end: j + 1 };
  }
  return null;
}

const VERB: Record<string, string> = {
  home: "첫 화면",
  public: "공개 페이지",
  list: "목록",
  get: "보기",
  save: "저장",
  remove: "지우기",
  add: "더하기",
  update: "고치기",
  start: "시작",
  join: "합류",
  leave: "빠지기",
  messages: "새 메시지",
  say: "보내기",
  owner: "블록 맡기",
  cards: "카드 목록",
  thread: "글과 댓글",
  members: "회원 목록",
  cancel: "취소",
  confirm: "결제 확인",
  admin: "관리 화면",
  post: "글쓰기",
  approve: "승인",
  reject: "거절",
  kick: "내보내기",
  mode: "가입 방식",
  buy: "구매",
  book: "예약하기",
  checkin: "출석",
  visits: "방문 기록",
  create: "만들기",
  apply: "신청",
  close: "마감",
  chat: "대화",
  send: "보내기",
  like: "좋아요",
  pass: "넘기기",
  matches: "매칭 목록",
  discover: "추천",
  order: "주문",
  open: "모집 열기",
  dividend: "배당",
  result: "결과 입력",
  draw: "대진 만들기",
  reset: "다시 하기",
};

/**
 * 동작의 읽는 이름. 설명 첫 마디(16자까지). "합류·빠지기"처럼 여러 동작이 한 줄이면 순서대로 나눠 갖는다.
 * 설명이 없거나 길면 자주 쓰는 영어 동사 사전, 그것도 없으면 코드 이름.
 */
const MID: Record<string, string> = { task: "할 일", link: "링크", structure: "구조도", reward: "리워드", hold: "출자", perf: "실적", slot: "시간표", product: "이용권" };

export function readableName(name: string, note: string, index = 0, count = 1, parenthetical = false): string {
  if (parenthetical) {
    const segs = name.split(".");
    return VERB[segs[segs.length - 1]] ?? name;
  }
  const slashParts = note.split(/\s\/\s/);
  const source = count > 1 && slashParts.length >= count ? slashParts[index] : slashParts[0];
  const first = (source.split(/[.(,—]/)[0] ?? "").trim();
  const parts = first.split("·").map((s) => s.trim()).filter(Boolean);
  const korean = (t: string) => /[가-힣]/.test(t) && !/^[A-Za-z]/.test(t);
  if (count > 1 && slashParts.length < count && parts.length >= count && korean(parts[index]) && parts[index].length <= 16) return parts[index];
  if (first && korean(first) && first.length <= 16) return first;
  if (parts[0] && korean(parts[0]) && parts[0].length <= 16) return parts[0];
  const segs = name.split(".");
  const verb = VERB[segs[segs.length - 1]];
  if (verb && segs.length >= 3 && MID[segs[segs.length - 2]]) return `${MID[segs[segs.length - 2]]} ${verb}`;
  return verb ?? name;
}

/**
 * 라우트 머리 주석의 동작 목록. 한 줄 = "  이름 [{ 인자 }] [/ 이름 [{ 인자 }]]… [→ 결과] [설명]".
 * "관리자·매니저" 머리글 아래에 있는 동작은 admin. 들여쓴 이어지는 줄은 앞 동작의 설명에 붙인다.
 */
export function parseActions(source: string, moduleId: string): StructureAction[] {
  const head = /\/\*\*([\s\S]*?)\*\//.exec(source)?.[1] ?? "";
  const out: StructureAction[] = [];
  let admin = false;
  for (const raw of head.split("\n")) {
    const line = raw.replace(/^\s*\*/, "");
    if (!/^\s{2,}[a-z]/.test(line)) {
      if (/관리자|매니저/.test(line)) admin = true;
      if (/^\s*(공개|프로젝트 방)/.test(line)) admin = false;
      continue;
    }
    let rest = line.trim();
    const group: StructureAction[] = [];
    while (true) {
      const m = /^([a-z][\w.]*)\s*/.exec(rest);
      if (!m) break;
      let args = "";
      rest = rest.slice(m[0].length);
      if (rest.startsWith("{")) {
        const b = balanced(rest, 0);
        if (!b) break;
        args = b.body.replace(/\s+/g, " ");
        rest = rest.slice(b.end).trimStart();
      }
      group.push({ id: `${moduleId}.${m[1]}`, name: m[1], label: "", args, result: "", note: "", admin });
      const slash = /^\/\s*/.exec(rest);
      if (!slash) break;
      rest = rest.slice(slash[0].length);
    }
    if (group.length === 0) continue;
    let result = "";
    if (rest.startsWith("→")) {
      rest = rest.slice(1).trimStart();
      const b = rest.startsWith("{") ? balanced(rest, 0) : null;
      if (b) {
        result = b.body;
        rest = rest.slice(b.end);
      } else {
        const word = /^[A-Z]\w*/.exec(rest)?.[0] ?? "";
        result = word;
        rest = rest.slice(word.length);
      }
    }
    const trimmed = rest.trim();
    const parenthetical = /^\(.*\)$/.test(trimmed);
    const note = trimmed.replace(/^\((.*)\)$/, "$1").trim();
    const adminLine = /^\(?관리자/.test(note);
    group.forEach((a, i) => out.push({ ...a, admin: a.admin || adminLine, result, note, label: readableName(a.name, note, i, group.length, parenthetical) }));
  }
  return out;
}

const SHARED: { test: RegExp; to: string; label: string }[] = [
  { test: /notifyLater\(/, to: "notify", label: "알림" },
  { test: /createInvoice|refundInvoice/, to: "pay", label: "결제" },
  { test: /setBlock|reportPost|banStore/, to: "safety", label: "신고·차단" },
  { test: /readAccounts\(/, to: "account", label: "계정·프로필" },
];

const cap = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

function filesFor(id: string): StructureFeature["files"] {
  const candidates: StructureFeature["files"] = [
    { kind: "screen", path: `src/components/${cap(id)}.tsx` },
    { kind: "api", path: `src/app/api/${id}/route.ts` },
    { kind: "rules", path: `src/lib/${id}/rules.ts` },
    { kind: "store", path: `src/lib/server/${id}Store.ts` },
    { kind: "test", path: `src/lib/${id}/rules.test.ts` },
    { kind: "test", path: `src/lib/server/${id}Store.test.ts` },
  ];
  const dir = `src/components/${id}`;
  if (exists(dir)) for (const f of readdirSync(join(ROOT, dir))) if (f.endsWith(".tsx")) candidates.push({ kind: "screen", path: `${dir}/${f}` });
  return candidates.filter((f) => exists(f.path));
}

/**
 * client.ts의 `export const xxxApi = { 메서드: (...) => call("action") | postAction("/api/모듈", { action: "…" }) }`.
 * → { "xxxApi.메서드": ["모듈.action", …] }. `action: "a" | "b"`처럼 인자로 고르는 메서드는 그 값들 전부.
 */
export function parseClient(source: string, fallbackModule: string): Record<string, string[]> {
  const helper = /const call = [^\n]*?"\/api\/(\w+)"/.exec(source)?.[1] ?? fallbackModule;
  const out: Record<string, string[]> = {};
  for (const obj of source.matchAll(/export const (\w+Api) = \{/g)) {
    const block = balanced(source, (obj.index ?? 0) + obj[0].length - 1);
    if (!block) continue;
    const entries = [...block.body.matchAll(/\n\s{2}(\w+):\s*(?:async\s*)?\(/g)];
    entries.forEach((e, i) => {
      const body = block.body.slice(e.index, entries[i + 1]?.index ?? block.body.length);
      const actions: string[] = [];
      const viaCall = /\bcall<[^(]*?>\("([^"]+)"|\bcall\("([^"]+)"/.exec(body);
      const direct = /postAction<[\s\S]*?>\("\/api\/(\w+)",\s*\{\s*action:\s*"([^"]+)"/.exec(body);
      if (viaCall) actions.push(`${helper}.${viaCall[1] ?? viaCall[2]}`);
      else if (direct) actions.push(`${direct[1]}.${direct[2]}`);
      else {
        const union = /action:\s*((?:"[^"]+"\s*\|?\s*)+)/.exec(body);
        const mod = /"\/api\/(\w+)"/.exec(body)?.[1] ?? helper;
        if (union) for (const v of union[1].match(/"([^"]+)"/g) ?? []) actions.push(`${mod}.${v.slice(1, -1)}`);
      }
      if (actions.length) out[`${obj[1]}.${e[1]}`] = actions;
    });
  }
  return out;
}

/** App.tsx의 `tab === "id" && <컴포넌트` → { id: 컴포넌트 }. 같은 탭이 둘이면 첫 것. */
export function parseRenders(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/tab === "(\w+)"[^<]*?<(\w+)/g)) out[m[1]] ??= m[2];
  return out;
}

/** 한 화면 파일에서 가져오는 다른 화면 파일(src/components 아래, ui 제외)의 경로. */
export function localImports(source: string, fromPath: string): { names: string[]; path: string }[] {
  const out: { names: string[]; path: string }[] = [];
  const dir = fromPath.slice(0, fromPath.lastIndexOf("/"));
  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const spec = m[2];
    let path = "";
    if (spec.startsWith("@/components/")) path = `src/components/${spec.slice("@/components/".length)}`;
    else if (spec.startsWith(".")) {
      const parts = `${dir}/${spec}`.split("/");
      const stack: string[] = [];
      for (const p of parts) {
        if (p === "..") stack.pop();
        else if (p !== ".") stack.push(p);
      }
      path = stack.join("/");
    }
    if (!path.startsWith("src/components/") || /\/ui$/.test(path)) continue;
    out.push({ names: m[1].split(",").map((n) => n.replace(/^\s*type\s+/, "").trim()).filter(Boolean), path: `${path}.tsx` });
  }
  return out;
}

/** 화면 전체를 덮는 겹(`fixed inset-0` · `fixed inset-y-0`)을 그리는 파일 = 따로 열리는 하위 화면. */
export function isOverlay(source: string): boolean {
  return /className=\{?["`][^"`]*\bfixed inset-(?:0|y-0)\b/.test(source);
}

/** 파일 첫 머리 주석의 첫 마디("프로젝트 방(카드 멤버): …" → "프로젝트 방"). */
export function partLabel(source: string, fallback: string): string {
  const doc = /\/\*\*\s*\*?\s*([^\n]*?)\s*(?:\*\/|\n)/.exec(source)?.[1] ?? "";
  const first = doc.split(/[:(—=]/)[0].replace(/\s*탭$/, "").replace(/`[^`]*`/g, "").trim();
  return first && /[가-힣]/.test(first) && first.length <= 20 ? first : fallback;
}

export function buildScreens(): StructureScreen[] {
  const appSource = read("src/components/App.tsx");
  const tabs = parseTabs(appSource);
  const renders = parseRenders(appSource);
  const imports = localImports(appSource, "src/components/App.tsx");
  const api: Record<string, string[]> = {};
  for (const mod of readdirSync(join(ROOT, "src/lib"))) {
    const path = `src/lib/${mod}/client.ts`;
    if (exists(path)) Object.assign(api, parseClient(read(path), mod));
  }
  return tabs.flatMap((tab): StructureScreen[] => {
    const comp = renders[tab.id];
    const root = imports.find((i) => i.names.includes(comp));
    if (!comp || !root || !exists(root.path)) return [];
    const parts: StructurePart[] = [];
    const seen = new Set<string>();
    // 너비 우선: 여러 곳에서 가져오는 파일은 화면 맨 위에 가장 가까운 쪽 아래에 둔다.
    const queue: { path: string; depth: number; parent: string | null }[] = [{ path: root.path, depth: 0, parent: null }];
    seen.add(root.path);
    while (queue.length) {
      const { path, depth, parent } = queue.shift()!;
      if (!exists(path)) continue;
      const source = read(path);
      const actions = [...new Set([...source.matchAll(/\b(\w+Api)\.(\w+)\(/g)].flatMap((m) => api[`${m[1]}.${m[2]}`] ?? []))];
      const name = path.slice(path.lastIndexOf("/") + 1, -4);
      const id = `${tab.id}.${name.toLowerCase()}`;
      parts.push({ id, label: depth === 0 ? tab.label : partLabel(source, name), path, actions, parent, kind: depth > 0 && isOverlay(source) ? "screen" : "part" });
      if (depth >= 5) continue;
      for (const next of localImports(source, path)) {
        if (seen.has(next.path) || !exists(next.path)) continue;
        seen.add(next.path);
        queue.push({ path: next.path, depth: depth + 1, parent: id });
      }
    }
    const image = `structure/screens/${tab.id}.png`;
    return [{ id: tab.id, label: tab.label, feature: tab.feature, image: exists(`public/${image}`) ? image : "", open: `?tab=${tab.id}`, parts }];
  });
}

export function buildStructure(): Structure {
  const modulesSource = read("src/lib/modules.ts");
  const notes = parseModuleNotes(modulesSource);
  const tabs = parseTabs(read("src/components/App.tsx"));
  const features = parseModules(modulesSource).map((mod): StructureFeature => {
    const route = `src/app/api/${mod.id}/route.ts`;
    const routeSource = exists(route) ? read(route) : "";
    const links: StructureLink[] = mod.requires.map((to) => ({ to, kind: "requires", label: "필요" }));
    for (const s of SHARED) if (s.test.test(routeSource) && !links.some((l) => l.to === s.to)) links.push({ to: s.to, kind: "shared", label: s.label });
    return {
      id: mod.id,
      label: mod.label,
      summary: mod.summary,
      description: notes[mod.id] ?? "",
      tabs: tabs.filter((t) => t.feature === mod.id).map(({ id, label }) => ({ id, label })),
      actions: routeSource ? parseActions(routeSource, mod.id) : [],
      links,
      files: filesFor(mod.id),
    };
  });
  return { version: 1, features, screens: buildScreens() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = `${JSON.stringify(buildStructure(), null, 2)}\n`;
  const target = join(ROOT, "public/structure.json");
  if (process.argv.includes("--check")) {
    const now = existsSync(target) ? readFileSync(target, "utf8") : "";
    if (now !== text) {
      console.error("public/structure.json이 코드와 달라요. npm run structure");
      process.exit(1);
    }
    console.log("structure.json 맞음");
  } else {
    writeFileSync(target, text);
    console.log("public/structure.json 씀");
  }
}
