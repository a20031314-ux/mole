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
 * 화면 캡처는 따로(scripts/*-demo-shots.py) — 블록 id(모듈 id, 모듈 id + "." + 동작)로 이어 붙인다.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const exists = (path: string) => existsSync(join(ROOT, path));

export type StructureAction = { id: string; name: string; args: string; result: string; note: string; admin: boolean };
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
export type Structure = { version: 1; features: StructureFeature[] };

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
  for (const m of source.matchAll(/\{\s*id:\s*"([^"]+)",\s*label:\s*"([^"]+)"[^}\n]*?(?:feature:\s*"([^"]+)")?\s*\}/g)) out.push({ id: m[1], label: m[2], feature: m[3] ?? null });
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
      group.push({ id: `${moduleId}.${m[1]}`, name: m[1], args, result: "", note: "", admin });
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
    const note = rest.trim().replace(/^\((.*)\)$/, "$1").trim();
    for (const a of group) out.push({ ...a, result, note });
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
  return { version: 1, features };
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
