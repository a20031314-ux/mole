/**
 * 이동식 에이전트 채팅의 AI 크레딧 — 부르기 전에 버튼에 보여 준 값 = 실제로 깎는 값.
 * 지갑은 사람 하나(`user-<계정>`), 운영자 화면에서 계정 없이 부르면 `ops`. 잔액·깎기는 코어 creditStore(credit:v1:*, 가게별).
 * 원가: Haiku 5.5, 입력 지도 수천 토큰·출력 300 토큰 안 → 1회 약 ₩1~2. 1크레딧 = ₩10.
 */
export const NAVI_AI_COST = 1;
/** 사람 하나가 달마다 받는 무료 크레딧. */
export const NAVI_FREE_MONTHLY = 30;
/** 모델(작고 빠른 것으로 충분 — 자리 고르기만). */
export const NAVI_AI_MODEL = "claude-haiku-5-5";

export const walletOfAccount = (accountId: string) => `user-${accountId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 58)}`;

export type NaviAi = { ready: boolean; cost: number; left: number };
