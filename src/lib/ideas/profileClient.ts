import { postAction } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import type { ProfileSettings, RecordRow, RecordTotals } from "./portfolio";

/** 앱 → /api/ideas/profile. 동작 설명은 app/api/ideas/profile/route.ts 머리 주석. */
const call = <T>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/profile", { action, ...body });

export type PortfolioHead = { name: string; skills: string[]; own: boolean; handle: string; web: boolean; contact: boolean };
export type PortfolioRecord = { rows: RecordRow[]; totals: RecordTotals };
/** mole(기여 지분) — 켠 프로젝트만. 금액은 주인에게만(남에게는 0). */
export type MoleCard = { units: number; lastWon: number; lastMonth: string; paidWon: number; unitCredits: number };
/** score = 돈과 무관한 서비스 전체 기여 점수(lib/ideas/mole.ts contributionScore). */
export type PortfolioMoles = { others?: { id: string; title: string }[]; score: number; total: number; projects: number; cards: Record<string, MoleCard> };
export type VisitView = { id: string; name: string; at: number };
export type ContactView = { id: string; from: string; name: string; text: string; reach: string; at: number };

export const profileApi = {
  resolve: (handle: string) => call<{ account: string }>("resolve", { handle }),
  view: (account: string) => call<{ head: PortfolioHead; record: PortfolioRecord; moles?: PortfolioMoles }>("view", { account }),
  mine: () => call<{ settings: ProfileSettings; visits: VisitView[]; web7: number; contacts: ContactView[] }>("mine"),
  settings: (next: Partial<ProfileSettings>) => call<{ settings: ProfileSettings & { handle: string } }>("settings", next),
  contact: (account: string, text: string, reach: string) => call<{ ok: true }>("contact", { account, text, reach }),
};

/** 공개 주소(`/@아이디`, 가게 쿼리 포함) — 브라우저에서만. */
export function publicProfileUrl(handle: string): string {
  return new URL(withTenantQuery(apiUrl(`/@${handle}`)), window.location.href).toString();
}
