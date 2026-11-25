import { CORE_KEYS, type KeyKind, type KeyNeed, type KeySpec } from "@community/core/keys.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import { APP_KEYS } from "./appKeys.ts";

/** 이 앱의 키 명세 전체(코어 + 앱). 키 시트·.env.example·docs/KEYS.md가 이것을 읽는다. */
export const ALL_KEYS: readonly KeySpec[] = [...CORE_KEYS, ...APP_KEYS];

export const KIND_LABEL: Record<KeyKind, string> = {
  secret: "직접 발급(비밀)",
  public: "직접 발급(공개)",
  linked: "연결 버튼",
  generated: "자동 생성",
  setting: "설정값",
  dev: "로컬 확인 전용",
};

export const NEED_LABEL: Record<KeyNeed, string> = { core: "핵심", feature: "기능", optional: "선택" };

/** 키 이름 → 그 키를 쓰는 모듈 id들(없으면 모든 앱의 기본). */
export function modulesByKey(modules: readonly ModuleDef[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const mod of modules) {
    for (const key of mod.keys ?? []) out.set(key, [...(out.get(key) ?? []), mod.id]);
  }
  return out;
}

/**
 * 켠 모듈 조합에 필요한 키만 — 키 시트가 보여 줄 목록.
 * 모듈에 안 묶인 키(기본)는 늘 들어가고, 묶인 키는 그 모듈 중 하나라도 켜져 있을 때만.
 */
export function keysFor(on: Record<string, boolean>, modules: readonly ModuleDef[], keys: readonly KeySpec[] = ALL_KEYS): KeySpec[] {
  const owners = modulesByKey(modules);
  return keys.filter((key) => {
    const mods = owners.get(key.name);
    return !mods || mods.some((id) => on[id]);
  });
}
