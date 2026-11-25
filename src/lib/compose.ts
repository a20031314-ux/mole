import type { KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import { keysFor, modulesByKey } from "./keys/registry.ts";

/**
 * 모듈 조합 계산 — 조합 화면(/build)이 쓴다. 화면 코드 없이 시험할 수 있게 여기에.
 *
 * - withRequires: 고른 모듈 + 그 모듈이 필요로 하는 모듈(사슬까지).
 * - servicesFor:  고른 조합에 필요한 외부 서비스별 키 묶음. 모든 앱 공통(기본) / 고른 모듈 때문에 필요한 것을 나눈다.
 */

export function withRequires(picked: Record<string, boolean>, modules: readonly ModuleDef[]): Record<string, boolean> {
  const on: Record<string, boolean> = {};
  for (const mod of modules) if (picked[mod.id]) on[mod.id] = true;
  let changed = true;
  while (changed) {
    changed = false;
    for (const mod of modules) {
      if (!on[mod.id]) continue;
      for (const need of mod.requires ?? []) {
        if (!on[need] && modules.some((m) => m.id === need)) {
          on[need] = true;
          changed = true;
        }
      }
    }
  }
  return on;
}

/** 이 키를 꼭 넣어야 하나(직접 발급·연결이고 선택이 아님). 설정값·자동 생성·로컬 확인 전용은 계정이 필요 없다. */
const needsAccount = (key: KeySpec) => (key.kind === "secret" || key.kind === "public" || key.kind === "linked") && key.need !== "optional";

export type ServiceNeed = {
  service: string;
  keys: KeySpec[];
  /** 하나라도 꼭 넣어야 하는 키가 있으면 true, 다 선택이면 false(예: 회원 결제의 Stripe — 포트원 대신 쓸 때만). */
  required: boolean;
  /** 이 서비스가 필요해진 모듈. */
  modules: string[];
  /** 모듈과 상관없이 모든 앱이 쓰는 키가 있나(예: 포트원 — 본인인증은 기본, 회원 결제는 pay 모듈). */
  base: boolean;
};

export function servicesFor(on: Record<string, boolean>, modules: readonly ModuleDef[], keys: readonly KeySpec[]): ServiceNeed[] {
  const owners = modulesByKey(modules);
  const out = new Map<string, ServiceNeed>();
  for (const key of keysFor(on, modules, keys)) {
    if (!key.service || key.kind === "dev") continue;
    const row = out.get(key.service) ?? { service: key.service, keys: [], required: false, modules: [], base: false };
    row.keys.push(key);
    row.required ||= needsAccount(key);
    const mods = owners.get(key.name) ?? [];
    if (!mods.length) row.base = true;
    for (const id of mods) if (on[id] && !row.modules.includes(id)) row.modules.push(id);
    out.set(key.service, row);
  }
  // 꼭 필요한 것 먼저, 그다음 모듈 때문에 생긴 것, 이름순.
  return [...out.values()].sort((a, b) => Number(b.required) - Number(a.required) || Number(b.base) - Number(a.base) || a.service.localeCompare(b.service));
}

/** 서비스 상태 — 키 시트 상태(어디서 왔나)를 서비스 단위로. 꼭 넣을 키가 다 있으면 연결됨. */
export function serviceState(need: ServiceNeed, sources: Record<string, "env" | "vault" | "missing">): { connected: number; missing: string[]; ready: boolean } {
  const required = need.keys.filter(needsAccount);
  const has = (key: KeySpec) => (sources[key.name] ?? "missing") !== "missing" || (key.alt ? (sources[key.alt] ?? "missing") !== "missing" : false);
  const missing = required.filter((key) => !has(key)).map((key) => key.name);
  return { connected: need.keys.filter(has).length, missing, ready: missing.length === 0 };
}
