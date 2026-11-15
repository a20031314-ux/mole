import { resolveModules } from "@community/core/modules.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { readTenant, type TenantRecord } from "@community/core/server/tenantStore.ts";
import { brand } from "../../../brand.config.ts";
import { MODULE_DEFAULTS, MODULES } from "../modules.ts";

/** 화면이 받는 가게 설정 — 앱 기본값(brand.config.ts) 위에 가게 설정을 덮은 것. 관리자 목록 같은 내부 값은 빠진다. */
export type PublicTenantConfig = {
  id: string;
  name: string;
  description: string;
  headline: string[];
  themeColor: string;
  colors: Record<string, string>;
  modules: Record<string, boolean>;
  /** 가게 아이콘 버전(올린 시각). null이면 기본 아이콘(가게 색 + 첫 글자). */
  iconAt: number | null;
};

export function publicConfigOf(id: string, record: TenantRecord | null): PublicTenantConfig {
  const custom = record?.brand ?? {};
  return {
    id,
    name: custom.name ?? brand.name,
    description: custom.description ?? brand.description,
    headline: custom.headline ?? [...brand.headline],
    themeColor: custom.themeColor ?? brand.themeColor,
    colors: { ...(custom.colors ?? {}) },
    modules: resolveModules(MODULES, MODULE_DEFAULTS, record?.modules),
    iconAt: record?.iconAt ?? null,
  };
}

/** 지금 요청의 가게 설정(withTenant 안에서). */
export async function currentTenantConfig(): Promise<PublicTenantConfig> {
  const id = currentTenant();
  return publicConfigOf(id, await readTenant(id));
}
