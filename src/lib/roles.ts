import type { TenantRole } from "@community/core/server/staffStore.ts";

/**
 * 역할별로 가게 관리자 화면(/admin)에서 할 수 있는 일. 서버(라우트)와 화면(탭 숨기기)이 같이 쓴다.
 *
 * - owner(관리자): 전부.
 * - manager(매니저): 직원 정하기·결제(월 요금)·가게 꾸미기 빼고 전부(회원 정지·신고·사용량·알림·학습·기록·예약·회원 청구·환불·공동창업 프로젝트).
 * - staff(강사·코치): 수업에 필요한 것만 — 학습·기록(채점·시험지·명단), 예약은 명단 보기·출석·출석 QR 보기.
 *   이용권 발급·시간표·이용권 종류·설정, 회원 정지, 알림 보내기는 못 함.
 *
 * 지점(branch)은 아직 없음 — 가게 하나 = 지점 하나. 다지점은 가게를 지점마다 만든다.
 */
export type Area =
  | "brand" // 가게 꾸미기·홈 화면 아이콘
  | "staff" // 직원 역할 정하기
  | "billing" // 월 요금·카드
  | "members" // 회원 목록 보기
  | "suspend" // 가게 안 정지
  | "reports" // 신고 보기
  | "usage" // 사용량
  | "push" // 알림 직접 보내기
  | "learn" // 학습 모듈 전체
  | "record" // 기록 모듈 전체
  | "comp" // 대회 모듈 전체(만들기·참가자·편성·결과·공개 링크)
  | "book.desk" // 예약: 오늘 명단·출석 표시·출석 기록·QR 보기·회원 이용권 보기
  | "book.manage" // 예약: 이용권 발급·고치기, 시간표, 이용권 종류, 설정, 관리자 취소, QR 바꾸기
  | "pay" // 회원 결제: 청구 만들기·목록·다시 알림·취소·환불
  | "ideas" // 아이디어·사람 찾기: 글 숨기기·지우기
  | "agents" // 데모 가상 사용자: 페르소나·대본·시작·멈춤(가게 주인만)
  | "venture"; // 공동창업 프로젝트: 기본 정보·선구매 상품·모집 열기·마감(성사/취소·환불)·출자·실적·배당 기록

const STAFF_AREAS: Area[] = ["members", "learn", "record", "comp", "book.desk"];
const MANAGER_AREAS: Area[] = [...STAFF_AREAS, "suspend", "reports", "usage", "push", "book.manage", "pay", "venture", "ideas"];

export function can(role: TenantRole | null, area: Area): boolean {
  if (role === "owner") return true;
  if (role === "manager") return MANAGER_AREAS.includes(area);
  if (role === "staff") return STAFF_AREAS.includes(area);
  return false;
}

export const ROLE_LABELS: Record<TenantRole, string> = { owner: "관리자", manager: "매니저", staff: "강사·코치" };
