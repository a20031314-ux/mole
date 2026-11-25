import type { KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import type { KeyCheckResult, KeySource, KeyState } from "@community/core/server/keyVault.ts";
import { modulesByKey } from "./registry.ts";

/**
 * 키 시트 한 줄 — 운영자 화면(/ops "키")이 받는 모양. 값은 절대 싣지 않는다(어디서 왔나·확인 결과만).
 *
 * - active: 켠 모듈 조합에 필요한 키인가(모듈에 안 묶인 키는 늘 true).
 * - todo:   지금 넣어야 하나 — 필요(핵심·기능)한데 비어 있거나, 확인에서 떨어진 키. 화면 맨 위로.
 * - canEnter: 키 시트에서 바로 넣을 수 있나(금고 키 + KEYS_SECRET이 있음). 아니면 Vercel 환경 변수로.
 */
export type KeyRow = Omit<KeySpec, "example"> & {
  modules: string[];
  active: boolean;
  source: KeySource;
  savedAt?: number;
  /** 마지막 확인 결과(check는 명세의 확인 방법 이름). */
  lastCheck?: KeyCheckResult;
  todo: boolean;
  canEnter: boolean;
};

export function sheetRows(
  keys: readonly KeySpec[],
  modules: readonly ModuleDef[],
  on: Record<string, boolean>,
  states: Record<string, KeyState>,
  vaultReady: boolean,
): KeyRow[] {
  const owners = modulesByKey(modules);
  const rows = keys
    .filter((key) => key.kind !== "dev")
    .map((key): KeyRow => {
      const mods = owners.get(key.name) ?? [];
      const state = states[key.name] ?? { source: "missing" as const };
      const active = mods.length === 0 || mods.some((id) => on[id]);
      const failed = state.check?.ok === false && state.source !== "missing";
      const empty = state.source === "missing" && key.need !== "optional";
      // 대신 쓰는 이름(alt)이 채워져 있으면 비어 있어도 할 일이 아니다.
      const altFilled = key.alt ? states[key.alt]?.source !== undefined && states[key.alt]?.source !== "missing" : false;
      const rest: Omit<KeySpec, "example"> & { example?: string } = { ...key };
      delete rest.example;
      return {
        ...rest,
        modules: mods,
        active,
        source: state.source,
        savedAt: state.savedAt,
        lastCheck: state.check,
        todo: active && (failed || (empty && !altFilled)),
        canEnter: key.storeIn === "vault" && vaultReady,
      };
    });
  const order = (row: KeyRow) => (row.todo ? 0 : row.source === "missing" ? 2 : 1);
  return rows.sort((a, b) => order(a) - order(b));
}

/** 켜져 있는 모듈 — 기본 가게 설정 + 어느 가게든 켠 모듈(하나라도 켰으면 그 키가 필요). */
export function modulesInUse(defaults: Record<string, boolean>, tenants: readonly Record<string, boolean>[]): Record<string, boolean> {
  const on: Record<string, boolean> = { ...defaults };
  for (const flags of tenants) for (const [id, value] of Object.entries(flags)) if (value) on[id] = true;
  return on;
}
