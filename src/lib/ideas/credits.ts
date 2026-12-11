/**
 * 아이디어 모듈 AI 크레딧 — 기능마다 고정 값(부르기 전에 버튼에 보여 준 값 = 실제로 깎는 값).
 * 지갑은 프로젝트 카드 하나(팀). 달마다 무료 크레딧을 받고, 다 쓰면 그 기능의 AI는 멈춘다(손으로는 계속 됨).
 * 원가 근거: 세 기능 모두 Haiku 5.5, 한 번에 입력 수천·출력 1천 토큰 안 → 1회 약 ₩1~2. 1크레딧 = ₩10 기준.
 * 잔액·깎기는 코어 creditStore(credit:v1:*).
 */

export const AI_CREDITS = {
  group: 1, // 요청 묶음 제안
  draft: 1, // 회의 채팅 → 요청 초안
  summary: 1, // 회의 끝낼 때 요약 초안
} as const;

export type AiFeature = keyof typeof AI_CREDITS;

/** 카드(팀) 하나가 달마다 받는 무료 크레딧. */
export const FREE_MONTHLY_CREDITS = 200;

export const walletOfCard = (cardId: string) => `card-${cardId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 58)}`;

/** 앱에 보내는 크레딧 상태: 남은 양과 기능별 값. */
export type CreditsView = { left: number; prices: Record<AiFeature, number> };

/** 추이 화면이 보는 날 수. */
export const USAGE_DAYS = 30;

/** 크레딧 추이(카드 멤버): 남은 양·무료/충전·날마다 기능별 사용·지금 속도로 남은 날(쓴 게 없으면 null). */
export type CreditsUsage = {
  left: number;
  free: number;
  paid: number;
  monthlyFree: number;
  prices: Record<AiFeature, number>;
  days: { day: string; byFeature: Record<AiFeature, number> }[];
  daysLeft: number | null;
  /** 무통장입금 충전(받을 통장 DEPOSIT_ACCOUNT가 있을 때만, 없으면 null). */
  topup: TopUpView | null;
};

/** 충전 상품. 1크레딧 = ₩10 그대로(묶음 할인 없음). */
export const CREDIT_PACKS = [
  { credits: 500, price: 5_000 },
  { credits: 1_000, price: 10_000 },
  { credits: 3_000, price: 30_000 },
] as const;

/** 충전 신청 한 건(앱에 보내는 것). amount = 실제로 이체할 금액(가격에서 끝자리를 뺀 값). */
export type TopUp = { id: string; credits: number; amount: number; code: string; expiresAt: number; status: "open" | "paid" | "cancelled" | "expired" };

export type TopUpView = { account: string; packs: { credits: number; price: number }[]; requests: TopUp[] };

export const AI_FEATURE_NAMES: Record<AiFeature, string> = { group: "요청 묶음", draft: "회의 정리", summary: "회의 요약" };
