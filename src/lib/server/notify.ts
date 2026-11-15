import { after } from "next/server";
import { notifyAccounts, type PushMessage } from "@community/core/server/pushStore.ts";
import { currentTenant, DEFAULT_TENANT, runWithTenant } from "@community/core/server/tenant.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { appPath, iconPath } from "@/lib/install";
import { publicConfigOf } from "@/lib/server/tenantConfig";

/**
 * 앱 사건 → 알림. 응답을 보낸 뒤(after) 지금 가게 안에서 보낸다 — 알림이 늦거나 실패해도 원래 동작은 그대로.
 * 제목이 비면 가게 이름, 주소가 비면 그 가게 앱 첫 화면, 아이콘은 가게 아이콘.
 */
export function notifyLater(accountIds: string[], message: Partial<PushMessage> & { body: string }, skip?: string): void {
  const ids = accountIds.filter((id) => id !== skip);
  if (ids.length === 0) return;
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        const config = publicConfigOf(tenantId, await readTenant(tenantId));
        const tenant = tenantId === DEFAULT_TENANT ? null : tenantId;
        await notifyAccounts(ids, {
          title: message.title || config.name,
          body: message.body,
          url: message.url ?? appPath(tenant),
          tag: message.tag,
          icon: iconPath(tenant, config.iconAt, 192),
        });
      } catch (error) {
        console.warn("[notify] 보내기 실패", error);
      }
    }),
  );
}
