/**
 * 키 명세로 .env.example · docs/KEYS.md 다시 만들기.
 *   npm run keys            파일을 고쳐 씀
 *   npm run keys -- --list  코드가 읽는데 명세에 없는 키를 보여 줌(새 키를 더할 때)
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { SYSTEM_ENV } from "@community/core/keys.ts";
import { MODULES } from "../src/lib/modules.ts";
import { ALL_KEYS } from "../src/lib/keys/registry.ts";
import { renderEnvExample, renderKeysDoc } from "../src/lib/keys/render.ts";
import { envReads } from "../src/lib/keys/scan.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const declared = new Set(ALL_KEYS.map((key) => key.name));
const reads = envReads(root);
const missing = [...reads].filter(([name]) => !declared.has(name) && !SYSTEM_ENV.includes(name));

if (process.argv.includes("--list")) {
  for (const [name, files] of missing) console.log(`${name}\t${files.join(", ")}`);
  if (!missing.length) console.log("명세에 없는 키 없음");
} else {
  writeFileSync(`${root}.env.example`, renderEnvExample(ALL_KEYS, MODULES));
  writeFileSync(`${root}docs/KEYS.md`, renderKeysDoc(ALL_KEYS, MODULES));
  console.log(`.env.example · docs/KEYS.md — 키 ${ALL_KEYS.length}개`);
  if (missing.length) console.log(`명세에 없는 키 ${missing.length}개: ${missing.map(([name]) => name).join(", ")} (npm test가 실패함)`);
}
