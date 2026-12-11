import type { TenantRole } from "@community/core/server/staffStore.ts";
import { can, type Area } from "./roles.ts";
import { INDUSTRIES, orderBy, type IndustryId } from "./industry.ts";

/**
 * 가게 관리자 화면(/admin)의 탭 — 화면(AdminScreen)과 이동식 에이전트 채팅(lib/navi)이 같이 쓴다.
 * 탭은 모듈이 켜져 있고(module) 내 역할이 그 영역을 할 수 있을 때만(lib/roles.ts can) 보인다.
 */
export type AdminTab = "learn" | "record" | "comp" | "book" | "pay" | "venture" | "agents" | "brand" | "people" | "staff" | "push" | "reports" | "usage" | "billing";

export const ADMIN_TABS: { id: AdminTab; label: string; area: Area; module?: string }[] = [
  { id: "learn", label: "학습", area: "learn", module: "learn" },
  { id: "record", label: "기록", area: "record", module: "record" },
  { id: "comp", label: "대회", area: "comp", module: "comp" },
  { id: "book", label: "예약", area: "book.desk", module: "book" },
  { id: "pay", label: "청구", area: "pay", module: "pay" },
  { id: "venture", label: "프로젝트", area: "venture", module: "venture" },
  { id: "agents", label: "AI 사용자", area: "agents", module: "agents" },
  { id: "brand", label: "가게 꾸미기", area: "brand" },
  { id: "people", label: "회원", area: "members" },
  { id: "staff", label: "직원", area: "staff" },
  { id: "push", label: "알림", area: "push" },
  { id: "reports", label: "신고", area: "reports" },
  { id: "usage", label: "사용량", area: "usage" },
  { id: "billing", label: "결제", area: "billing" },
];

export const isAdminTab = (value: unknown): value is AdminTab => ADMIN_TABS.some((t) => t.id === value);

/** 켠 모듈 + 내 역할로 볼 수 있는 탭, 업종 순서·숨김·이름(lib/industry.ts). */
export function adminTabsFor(role: TenantRole | null, modules: Record<string, boolean>, kind: IndustryId): { id: AdminTab; label: string }[] {
  const ui = INDUSTRIES[kind] ?? INDUSTRIES.default;
  const shown = ADMIN_TABS.filter((t) => (!t.module || modules[t.module]) && can(role, t.area) && !ui.adminHidden.includes(t.id));
  return orderBy(shown, (t) => t.id, ui.adminTabs).map(({ id, label }) => ({ id, label: id === "people" ? ui.words.peopleTab : label }));
}
