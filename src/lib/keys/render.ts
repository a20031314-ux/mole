import type { KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import { KIND_LABEL, NEED_LABEL, modulesByKey } from "./registry.ts";

/**
 * 키 명세 → .env.example · docs/KEYS.md. 손으로 고치지 않고 `npm run keys`로 다시 만든다
 * (어긋나면 src/lib/keys/keys.test.ts가 실패).
 */

function groups(keys: readonly KeySpec[]): [string, KeySpec[]][] {
  const out = new Map<string, KeySpec[]>();
  for (const key of keys) out.set(key.group, [...(out.get(key.group) ?? []), key]);
  return [...out];
}

function moduleNote(name: string, owners: Map<string, string[]>): string {
  const mods = owners.get(name);
  return mods ? `모듈 ${mods.join("·")}` : "기본";
}

export function renderEnvExample(keys: readonly KeySpec[], modules: readonly ModuleDef[]): string {
  const owners = modulesByKey(modules);
  const lines: string[] = [
    "# 자동 생성 — 손으로 고치지 마세요. 원본: packages/core/src/keys.ts · src/lib/keys/appKeys.ts → npm run keys",
    "# 각 키의 발급처·형식·없을 때는 docs/KEYS.md. 개발이면 전부 비워 둬도 됩니다(메모리 저장, 아이디·비밀번호 로그인).",
  ];
  for (const [group, list] of groups(keys.filter((key) => key.kind !== "dev"))) {
    lines.push("", `# ── ${group} ──`);
    for (const key of list) {
      lines.push(`# ${key.purpose} [${KIND_LABEL[key.kind]} · ${NEED_LABEL[key.need]} · ${moduleNote(key.name, owners)}${key.storeIn === "vault" ? " · /ops 키 시트로도" : ""}]`);
      lines.push(`${key.name}=${key.example ?? ""}`);
    }
  }
  const dev = keys.filter((key) => key.kind === "dev");
  if (dev.length) {
    lines.push("", "# ── 로컬 확인 전용(운영에서는 비움) ──");
    for (const key of dev) {
      lines.push(`# ${key.purpose}`);
      lines.push(`${key.name}=`);
    }
  }
  return `${lines.join("\n")}\n`;
}

const cell = (text: string | undefined) => (text ?? "").replace(/\|/g, "\\|");

export function renderKeysDoc(keys: readonly KeySpec[], modules: readonly ModuleDef[]): string {
  const owners = modulesByKey(modules);
  const lines: string[] = [
    "# 키 명세",
    "",
    "> 자동 생성 — 손으로 고치지 마세요. 원본은 `packages/core/src/keys.ts`(코어가 읽는 키)와 `src/lib/keys/appKeys.ts`(앱이 읽는 키),",
    "> 모듈과의 연결은 `src/lib/modules.ts`의 `keys`. 고친 뒤 `npm run keys`. 코드가 읽는 환경 변수가 명세에 없으면 `npm test`가 실패합니다.",
    "",
    "넣는 곳: **키 시트** = 운영자 화면(/ops) \"키\"에서 넣으면 저장소에 암호화해 두고 바로 적용(KEYS_SECRET 필요, 환경 변수가 있으면 그것이 이김) · **환경 변수** = Vercel에 넣고 다시 배포.",
    "",
    "종류: **직접 발급(비밀)** 서버에만 · **직접 발급(공개)** 앱에 실려도 됨 · **연결 버튼** Vercel 연동이 자동으로 넣음 · **자동 생성** 무작위로 만들어 넣음 · **설정값** 스위치·주소·이름 · **로컬 확인 전용** 운영에서는 비움.",
    "",
  ];
  for (const [group, list] of groups(keys)) {
    lines.push(`## ${group}`, "", "| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |", "|---|---|---|---|---|---|---|---|");
    for (const key of list) {
      const issue = [key.issue ? (key.issue.url ? `[${cell(key.issue.how)}](${key.issue.url})` : cell(key.issue.how)) : "", key.format ? `\`${cell(key.format)}\`` : ""]
        .concat(key.generateBytes ? [`무작위 ${key.generateBytes}바이트`] : [])
        .concat(key.generateWith ? [`\`${key.generateWith}\`로 만듦`] : [])
        .concat(key.alt ? [`또는 \`${key.alt}\``] : [])
        .concat(key.permission ? [`권한: ${cell(key.permission)}`] : [])
        .concat(key.cost ? [`비용: ${cell(key.cost)}`] : [])
        .concat(key.check ? [`넣을 때 확인(${key.check})`] : [])
        .concat(key.note ? [cell(key.note)] : [])
        .filter(Boolean)
        .join(" · ");
      lines.push(`| \`${key.name}\` | ${KIND_LABEL[key.kind]} | ${NEED_LABEL[key.need]} | ${moduleNote(key.name, owners)} | ${key.storeIn === "vault" ? "키 시트·환경 변수" : "환경 변수"} | ${cell(key.purpose)} | ${cell(key.without)} | ${issue} |`);
    }
    lines.push("");
  }
  return lines.join("\n");
}
