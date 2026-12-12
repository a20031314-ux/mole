import { after } from "next/server";
import { notifyAccounts, type PushMessage } from "@community/core/server/pushStore.ts";
import { currentTenant, DEFAULT_TENANT, runWithTenant } from "@community/core/server/tenant.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { appPath, iconPath } from "@/lib/install";
import { publicConfigOf } from "@/lib/server/tenantConfig";
import { holdUntil } from "@/lib/ideas/availability";
import { holdMessage, readAvailabilities, takeDueHeld } from "@/lib/server/availabilityStore";

/**
 * 앱 사건 → 알림. 응답을 보낸 뒤(after) 지금 가게 안에서 보낸다 — 알림이 늦거나 실패해도 원래 동작은 그대로.
 * 제목이 비면 가게 이름, 주소가 비면 그 가게 앱 첫 화면, 아이콘은 가게 아이콘.
 *
 * 가용 시간 타임라인(lib/ideas/availability.ts): 받는 사람이 지금 개인 시간이면 다음 업무 시간까지, 집중이면 집중이 끝날 때까지 미룬다
 * (ideas:v1:held). 미룬 알림은 다음 알림·아이디어 요청 때(flushHeldLater) 또는 예약 작업 /api/ideas/held가 보낸다.
 * hold: false = 미루지 않음(회의 시작 알림처럼 그 시각이 뜻인 것).
 */
export function notifyLater(accountIds: string[], message: Partial<PushMessage> & { body: string }, skip?: string, options: { hold?: boolean } = {}): void {
  const ids = accountIds.filter((id) => id !== skip);
  if (ids.length === 0) return;
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        const config = publicConfigOf(tenantId, await readTenant(tenantId));
        const tenant = tenantId === DEFAULT_TENANT ? null : tenantId;
        const push: PushMessage = {
          title: message.title || config.name,
          body: message.body,
          url: message.url ?? appPath(tenant),
          tag: message.tag,
          icon: iconPath(tenant, config.iconAt, 192),
        };
        const now = Date.now();
        let sendNow = ids;
        if (options.hold !== false) {
          const avails = await readAvailabilities(ids);
          sendNow = [];
          for (const id of ids) {
            const until = holdUntil(avails.get(id) ?? null, now);
            if (until) await holdMessage(id, until, push);
            else sendNow.push(id);
          }
        }
        if (sendNow.length > 0) await notifyAccounts(sendNow, push);
        await sendDueHeld(now);
      } catch (error) {
        console.warn("[notify] 보내기 실패", error);
      }
    }),
  );
}

/** 보낼 때가 된 미룬 알림을 보낸다(지금 가게). */
async function sendDueHeld(now: number): Promise<number> {
  const due = await takeDueHeld(now);
  for (const row of due) await notifyAccounts([row.account], row.message);
  return due.length;
}

/** 응답 뒤 미룬 알림 보내기 — 아이디어 요청마다 부른다(예약 작업이 없어도 사람이 쓰는 동안 나간다). */
let lastFlush = 0;
export function flushHeldLater(): void {
  // 서버 인스턴스마다 1분에 한 번만(요청마다 저장소를 읽지 않게).
  if (Date.now() - lastFlush < 60_000) return;
  lastFlush = Date.now();
  const tenantId = currentTenant();
  after(() =>
    runWithTenant(tenantId, async () => {
      try {
        await sendDueHeld(Date.now());
      } catch (error) {
        console.warn("[notify] 미룬 알림 보내기 실패", error);
      }
    }),
  );
}

/** 예약 작업용: 이 가게의 미룬 알림을 지금 보낸다. */
export async function sendDueHeldNow(): Promise<number> {
  return sendDueHeld(Date.now());
}
