import { readAccounts } from "@community/core/server/accountStore.ts";
import { readBan, readTenantBan, type Ban } from "@community/core/server/banStore.ts";
import { readReportRows, type Report } from "@community/core/server/socialStore.ts";

/**
 * 운영자 화면(/api/ops)·가게 관리자 화면(/api/admin)이 같이 쓰는 읽기.
 * 가게에 묶인 값(신고·가게 정지)은 부른 곳의 가게(withTenant 또는 runWithTenant) 기준.
 */

export type PersonRow = {
  id: string;
  nickname: string;
  username: string | null;
  /** 서비스 전체 정지(운영자). */
  ban: Ban | null;
  /** 이 가게에서만 정지(가게 관리자). */
  tenantBan: Ban | null;
};

export async function personRows(ids: string[]): Promise<PersonRow[]> {
  const accounts = await readAccounts(ids);
  return Promise.all(
    ids.map(async (id, index) => {
      const account = accounts[index];
      const [ban, tenantBan] = await Promise.all([readBan(id), readTenantBan(id)]);
      return {
        id,
        nickname: account?.profile.nickname ?? "",
        username: account?.username ?? null,
        ban,
        tenantBan,
      };
    }),
  );
}

export type ReportView = Report & { reporterName: string; targetName: string };

/** 최근 신고(새것부터). */
export async function reportViews(limit = 200): Promise<ReportView[]> {
  const rows = (await readReportRows(limit))
    .map((raw) => {
      try {
        return JSON.parse(raw) as Report;
      } catch {
        return null;
      }
    })
    .filter((row): row is Report => row !== null)
    .reverse();
  const ids = [...new Set(rows.flatMap((row) => [row.reporter, row.target]))];
  const accounts = await readAccounts(ids);
  const name = new Map(ids.map((id, index) => [id, accounts[index]?.profile.nickname || accounts[index]?.username || id]));
  return rows.map((row) => ({ ...row, reporterName: name.get(row.reporter) ?? row.reporter, targetName: name.get(row.target) ?? row.target }));
}

/** "7"(일) · "forever" · 그 밖 → 정지 끝 시각(ms) 또는 null(풀 때까지). 모양이 틀리면 undefined. */
export function untilFrom(value: unknown, now = Date.now()): number | null | undefined {
  if (value === "forever" || value === null) return null;
  const days = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(days) || days < 1 || days > 3650) return undefined;
  return now + Math.round(days) * 24 * 60 * 60 * 1000;
}
