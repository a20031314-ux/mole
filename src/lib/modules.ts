import type { ModuleDef } from "@community/core/modules.ts";
import { brand } from "../../brand.config.ts";

/**
 * 이 앱의 모듈. 가게마다 켜고 끈다(운영자·가게 관리자 화면). 기본값은 brand.config.ts의 features.
 *
 * - dating: 추천·받은 좋아요·매칭·1:1 대화(매칭된 사람끼리). 끄면 그 탭과 API 동작이 막힌다.
 * - meet:   지역 모임(모집글·신청·승인·단체방).
 * - club:   동호회(가입·승인, 공지, 게시판, 회원 목록). 가게 하나 = 동호회 하나.
 * - book:   예약·이용권·출석(헬스장·PT·필라테스·클래스) — 이용권 종류·발급, 주간 시간표·정원·대기, 매장 QR 출석.
 * - pay:    회원 결제 — 가게 명의 PG로 회비·이용권·수강료 청구, 이용권 직접 구매(결제되면 자동 발급), 환불. PG 키는 운영자가(/ops).
 * - iap:    앱 안 결제 — 스토어 빌드에서 디지털 상품(구독·포인트·잠금 해제)을 Google Play·App Store 결제로(RevenueCat). 서버가 RevenueCat에서 직접 확인, 한 번 산 것은 거래마다 한 번 지급. 웹은 pay(PG).
 * - learn:  학습(학원) — 단원·개념 문제은행, 반·학생 명단. 진단·자동 출제·힌트 단계가 여기에 붙는다.
 * - record: 기록(측정) — 종목 × 회차 기록, 추이, 목표 기준표 점수, 학부모 링크(체대입시·유소년 스포츠·태권도). 명단은 학습과 같은 것.
 * - comp:   대회 운영 — 참가자(직접 적기·명단에서), 조 편성, 토너먼트·리그·조별+본선 대진, 결과 입력, 순위표, 공개 링크.
 * - ideas:  아이디어·사람 찾기 — 아이디어 글·사람 찾기 글(기술 태그가 겹치는 사람에게 바로 알림), 반응·댓글·가능해요 응답, 신고·차단, 글에서 프로젝트 카드(역할 자리·합류) 시작.
 * - venture: 공동창업 프로젝트 — 목표·마감, 선구매(회원 결제 청구서로 가게 계좌에 바로), 출자·지분 기록, 달마다 실적, 배당 기록, 내 결제·지분 가치·수익률. 회원 결제(pay)가 필요. 웹에서만(webOnly — 앱 빌드에서는 탭이 없다).
 *
 * - navi:   이동식 에이전트 채팅 — 끌어 옮기는 말풍선, "API 키 입력창 어디야?" → 그 화면·칸을 열어 줌. 시리처럼 ⌘K·길게 눌러 말하기, 지금 화면(context.ts)을 대상으로 모듈 동작(actions.ts)을 실행(되돌리기 어려운 것은 확인 뒤). 지도 = 구조도(public/structure.json)·도움말(public/help)·관리자/운영자 화면(lib/navi/places.ts), 권한 안에서만. 낱말로 못 찾으면 AI(Haiku, 크레딧).
 *
 * keys: 그 모듈이 쓰는 환경 변수(키 명세 core/keys.ts·keys/appKeys.ts). 모듈에 안 묶인 키는 모든 앱의 기본.
 *
 * 프로필(성별·지역·사진)은 모듈이 아니다 — 모임도 성별로 자리를 세서 늘 쓴다.
 */
export const MODULES: readonly ModuleDef[] = [
  {
    id: "dating",
    label: "데이팅(추천·좋아요·매칭·대화)",
    summary: "서로 좋아요하면 대화가 열리는 추천·매칭",
    billing: "monthly",
    keys: ["ADULT_VERIFY_REQUIRED"],
  },
  {
    id: "meet",
    label: "지역 모임",
    summary: "지역 모임 모집·신청·승인, 참가자 단체방",
    billing: "monthly",
  },
  {
    id: "club",
    label: "동호회(가입·공지·게시판)",
    summary: "가입 승인, 공지·게시판, 회원 목록",
    billing: "monthly",
  },
  {
    id: "learn",
    label: "학습(문제은행·반·학생)",
    summary: "문제은행·반·학생, 사진으로 묻고 단계별 힌트",
    billing: "monthly",
    keys: ["ANTHROPIC_API_KEY", "LEARN_AI_MODEL", "ANTHROPIC_API_BASE"],
  },
  {
    id: "record",
    label: "기록(종목·회차·목표 점수)",
    summary: "종목별 회차 기록, 추이·목표 점수, 학부모 링크",
    billing: "monthly",
  },
  {
    id: "book",
    label: "예약·이용권·출석",
    summary: "주간 시간표·정원·대기, 이용권, QR 출석",
    billing: "monthly",
  },
  {
    id: "pay",
    label: "회원 결제(청구·이용권 구매)",
    summary: "회비·이용권 청구, 결제되면 이용권 자동 발급, 환불",
    billing: "monthly",
    keys: [
      "PAY_KEYS_SECRET",
      "PAY_PORTONE_API_SECRET",
      "NEXT_PUBLIC_PAY_PORTONE_STORE_ID",
      "NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY",
      "PAY_ENV_ALL_TENANTS",
      "PAY_STRIPE_SECRET_KEY",
      "PAY_STRIPE_WEBHOOK_SECRET",
      "PAY_STRIPE_CURRENCY",
      "PAY_PORTONE_API_BASE",
      "PAY_STRIPE_API_BASE",
    ],
  },
  {
    id: "iap",
    label: "앱 안 결제(스토어 구독·상품)",
    summary: "앱 안 디지털 상품을 Google Play·App Store 결제로, 서버가 권한 확인",
    billing: "monthly",
    keys: [
      "IAP_REVENUECAT_SECRET_KEY",
      "IAP_REVENUECAT_WEBHOOK_AUTH",
      "NEXT_PUBLIC_IAP_REVENUECAT_ANDROID_KEY",
      "NEXT_PUBLIC_IAP_REVENUECAT_IOS_KEY",
      "IAP_REVENUECAT_API_BASE",
    ],
  },
  {
    id: "comp",
    label: "대회(대진표·순위표)",
    summary: "토너먼트·리그 대진, 결과 입력, 공개 순위표",
    billing: "monthly",
  },
  {
    id: "ideas",
    label: "아이디어·사람 찾기",
    summary: "아이디어 글·사람 찾기(태그 맞는 사람에게 바로 알림), 역할 자리로 팀 모으기",
    billing: "monthly",
    keys: ["ANTHROPIC_API_KEY", "IDEAS_AI_MODEL", "IDEAS_STRUCT_MODEL", "GITHUB_TOKEN", "ANTHROPIC_API_BASE", "AGENT_KEYS_SECRET", "GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_ORG", "VERCEL", "VERCEL_OIDC_TOKEN"],
  },
  {
    id: "venture",
    label: "공동창업 프로젝트(선구매·지분·실적)",
    summary: "목표·마감, 선구매 결제, 출자·실적·배당 기록, 내 지분 가치·수익률",
    requires: ["pay"],
    billing: "monthly",
    // 자금 조달은 웹에서 — 앱은 사람을 잇는 데 집중(스토어 심사 3.2.1(viii)·결제 규칙).
    webOnly: true,
  },
  {
    id: "agents",
    label: "데모 AI 사용자",
    summary: "데모 앱에 AI 사용자 N명 — 사람의 글·댓글에 반응·댓글(이름 뒤 (AI)). 데모 가게에서만 돈다",
    billing: "monthly",
    keys: ["ANTHROPIC_API_KEY", "IDEAS_AI_MODEL", "ANTHROPIC_API_BASE"],
  },
  {
    id: "navi",
    label: "이동식 에이전트 채팅",
    summary: "어느 화면에나 떠 있는 말풍선 — 찾는 곳을 물으면 그 화면·칸을 열어 줌(구조도·도움말이 지도, AI는 크레딧)",
    billing: "monthly",
    keys: ["ANTHROPIC_API_KEY", "ANTHROPIC_API_BASE"],
  },
] as const;

export type ModuleId =
  "dating" | "meet" | "club" | "learn" | "record" | "book" | "pay" | "iap" | "comp" | "venture" | "ideas" | "agents" | "navi";

/**
 * 성별·나이·지역·사진 프로필이 필요한 가게인가 — 데이팅(추천·매칭)·지역 모임(성별 자리)만.
 * 나머지(학원·체대입시·헬스장·동호회만 켠 가게)는 이름만 받는다(NameEditor).
 */
export function needsDatingProfile(modules: Record<string, boolean>): boolean {
  return Boolean(modules.dating || modules.meet);
}

/** 기본 가게(main)는 brand.config 그대로, 동호회·학습·기록·예약은 새 가게에서만 켠다. */
const OFF_BY_DEFAULT: Record<string, boolean> = {
  club: false,
  learn: false,
  record: false,
  book: false,
  pay: false,
  iap: false,
  comp: false,
  venture: false,
  ideas: false,
  agents: false,
  navi: false,
};
// 따로 둔 까닭: 앱 저장소(예: mole)가 brand.features에 같은 모듈을 켜도 객체 리터럴 키 중복 오류가 나지 않게.
export const MODULE_DEFAULTS: Record<string, boolean> = { ...OFF_BY_DEFAULT, ...brand.features };
