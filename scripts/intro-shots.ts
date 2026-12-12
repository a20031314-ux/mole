/**
 * 서비스 소개 사용샷을 이 PC에서 찍어 올리기 — 저장소 워크플로(mole-shots.yml)와 같은 스크립트(intro.ts SHOT_SCRIPT).
 * 배포 전 데모(로컬 서버)로 확인하거나, Actions를 못 쓰는 저장소에서 손으로 올릴 때.
 *
 *   MOLE_URL="https://<서버>/api/ideas/shot?t=<가게>&card=<카드>" MOLE_SECRET=<방 웹훅 비밀 값> \
 *   DEMO_URL=http://localhost:3001 npm run intro-shots
 *
 * DEMO_URL을 비우면 방의 데모 주소. SHOT_ONLY=화면,화면 이면 그 화면만. playwright가 필요(npx playwright install chromium).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { SHOT_SCRIPT } from "../src/lib/ideas/intro.ts";

const require = createRequire(import.meta.url);
let playwright = "playwright";
try {
  playwright = pathToFileURL(require.resolve("playwright")).href;
} catch {
  /* 전역에만 있으면 아래에서 실패 메시지 */
}
mkdirSync("tmp", { recursive: true });
writeFileSync("tmp/intro-shots.mjs", SHOT_SCRIPT.replace(' from "playwright"', ` from ${JSON.stringify(playwright)}`));
const run = spawnSync(process.execPath, ["tmp/intro-shots.mjs"], { stdio: "inherit", env: process.env });
process.exit(run.status ?? 1);
