import type { ModuleDef } from "@community/core/modules.ts";
import { brand } from "../../brand.config.ts";

/**
 * 이 앱의 모듈. 가게마다 켜고 끈다(운영자·가게 관리자 화면). 기본값은 brand.config.ts의 features.
 *
 * - dating: 추천·받은 좋아요·매칭·1:1 대화(매칭된 사람끼리). 끄면 그 탭과 API 동작이 막힌다.
 * - meet:   지역 모임(모집글·신청·승인·단체방).
 *
 * 프로필(성별·지역·사진)은 모듈이 아니다 — 모임도 성별로 자리를 세서 늘 쓴다.
 */
export const MODULES: readonly ModuleDef[] = [
  { id: "dating", label: "데이팅(추천·좋아요·매칭·대화)", billing: "monthly" },
  { id: "meet", label: "지역 모임", billing: "monthly" },
] as const;

export type ModuleId = "dating" | "meet";

export const MODULE_DEFAULTS: Record<string, boolean> = { ...brand.features };
