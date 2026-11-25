import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * 코드가 실제로 읽는 환경 변수 찾기 — 테스트(keys.test.ts)와 `npm run keys`만 쓴다(앱 번들에 안 들어감).
 *
 * 보는 곳: src/, packages/<이름>/src/의 .ts·.tsx(테스트 파일 제외) + 루트 설정 파일.
 * 찾는 모양: process.env.X, process.env["X"], env.X(함수 인자로 받은 env 포함).
 * process.env[변수]처럼 이름을 계산해서 읽으면 못 찾는다 — 그렇게 쓰지 않는다.
 */

const ROOT_FILES = ["next.config.ts", "capacitor.config.ts", "brand.config.ts"];
const PATTERN = /(?:process\.env|\benv)\.([A-Z][A-Z0-9_]{2,})\b|process\.env\[\s*["']([A-Z][A-Z0-9_]+)["']\s*\]/g;

function walk(dir: string, out: string[]) {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
}

export function sourceFiles(root: string): string[] {
  const files: string[] = [];
  walk(join(root, "src"), files);
  for (const pkg of readdirSync(join(root, "packages"))) walk(join(root, "packages", pkg, "src"), files);
  for (const name of ROOT_FILES) {
    try {
      if (statSync(join(root, name)).isFile()) files.push(join(root, name));
    } catch {
      /* 없는 설정 파일 */
    }
  }
  return files;
}

/** 환경 변수 이름 → 읽는 파일(저장소 기준 경로). */
export function envReads(root: string): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of sourceFiles(root)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(PATTERN)) {
      const name = match[1] ?? match[2];
      const where = relative(root, file);
      const list = found.get(name) ?? [];
      if (!list.includes(where)) list.push(where);
      found.set(name, list);
    }
  }
  return found;
}
