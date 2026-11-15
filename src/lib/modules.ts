import type { ModuleDef } from "@community/core/modules.ts";
import { brand } from "../../brand.config.ts";

/**
 * 이 앱의 모듈. 가게마다 켜고 끈다(운영자·가게 관리자 화면). 기본값은 brand.config.ts의 features.
 *
 * - dating: 추천·받은 좋아요·매칭·1:1 대화(매칭된 사람끼리). 끄면 그 탭과 API 동작이 막힌다.
 * - meet:   지역 모임(모집글·신청·승인·단체방).
 * - club:   동호회(가입·승인, 공지, 게시판, 회원 목록). 가게 하나 = 동호회 하나.
 * - learn:  학습(학원) — 단원·개념 문제은행, 반·학생 명단. 진단·자동 출제·힌트 단계가 여기에 붙는다.
 * - record: 기록(측정) — 종목 × 회차 기록, 추이, 목표 기준표 점수, 학부모 링크(체대입시·유소년 스포츠·태권도). 명단은 학습과 같은 것.
 *
 * 프로필(성별·지역·사진)은 모듈이 아니다 — 모임도 성별로 자리를 세서 늘 쓴다.
 */
export const MODULES: readonly ModuleDef[] = [
  { id: "dating", label: "데이팅(추천·좋아요·매칭·대화)", billing: "monthly" },
  { id: "meet", label: "지역 모임", billing: "monthly" },
  { id: "club", label: "동호회(가입·공지·게시판)", billing: "monthly" },
  { id: "learn", label: "학습(문제은행·반·학생)", billing: "monthly" },
  { id: "record", label: "기록(종목·회차·목표 점수)", billing: "monthly" },
] as const;

export type ModuleId = "dating" | "meet" | "club" | "learn" | "record";

/** 기본 가게(main)는 brand.config 그대로, 동호회·학습·기록은 새 가게에서만 켠다. */
export const MODULE_DEFAULTS: Record<string, boolean> = { club: false, learn: false, record: false, ...brand.features };
