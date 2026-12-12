import { resolveModules } from "@community/core/modules.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { readTenant, type TenantRecord } from "@community/core/server/tenantStore.ts";
import { brand } from "../../../brand.config.ts";
import { MODULE_DEFAULTS, MODULES } from "../modules.ts";
import { industryOf, type IndustryId } from "../industry.ts";
import { guestLoginOn } from "./guest.ts";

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
  /** 업종(lib/industry.ts) — 앱 탭 순서·말·관리자 탭. 저장 안 된 예전 가게는 모듈로 짐작. */
  kind: IndustryId;
  /** 데모 가게(운영자가 켬) — 앱 위에 "데모 · 가상 데이터" 띠, 아이디어 모듈의 가상 사용자가 움직인다. */
  demo: boolean;
  /** 아이디어 모듈: 프로젝트 분류(앱·웹/가게·공간/물건/행사/기타) 칩을 보일지 — 기본 끔(프로젝트가 많아지면 운영자가 켬). */
  ideasCategories: boolean;
  /** 로그인 끔(손님 모드) — 앱이 로그인 화면 대신 손님 계정을 만든다(lib/server/guest.ts). */
  guest: boolean;
};

export function publicConfigOf(id: string, record: TenantRecord | null): PublicTenantConfig {
  const custom = record?.brand ?? {};
  const modules = resolveModules(MODULES, MODULE_DEFAULTS, record?.modules);
  return {
    id,
    name: custom.name ?? brand.name,
    description: custom.description ?? brand.description,
    headline: custom.headline ?? [...brand.headline],
    themeColor: custom.themeColor ?? brand.themeColor,
    colors: { ...(custom.colors ?? {}) },
    modules,
    iconAt: record?.iconAt ?? null,
    kind: id === "main" && !record?.settings?.app?.kind ? "default" : industryOf(record?.settings?.app?.kind, modules).id,
    demo: record?.settings?.app?.demo === true,
    ideasCategories: record?.settings?.ideas?.categories === true,
    guest: guestLoginOn(),
  };
}

/** 지금 요청의 가게 설정(withTenant 안에서). */
export async function currentTenantConfig(): Promise<PublicTenantConfig> {
  const id = currentTenant();
  return publicConfigOf(id, await readTenant(id));
}
