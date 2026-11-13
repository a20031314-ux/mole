import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** 코어는 앱 코드를 가져오지 않는다(docs/CORE.md). 앱 경로 "@/…"나 코어 밖 상대 경로가 섞이면 실패. */
const ROOT = fileURLToPath(new URL(".", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
  });
}

test("코어는 앱 코드를 가져오지 않는다", () => {
  const bad: string[] = [];
  for (const file of files(ROOT)) {
    const source = readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(/from\s+["']([^"']+)["']/g)) {
      const outside = spec.startsWith("@/") || (spec.startsWith(".") && relative(ROOT, join(file, "..", spec)).startsWith(".."));
      if (outside) bad.push(`${relative(ROOT, file)} → ${spec}`);
    }
  }
  assert.deepEqual(bad, []);
});
