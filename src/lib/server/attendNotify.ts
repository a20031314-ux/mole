import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { attendMessage, seoulDay } from "../record/attend.ts";
import { notifyLater } from "./notify.ts";
import { shareFor } from "./learnPlay.ts";
import { parentPushId, recordShareFor, type AttendChange } from "./recordStore.ts";

/**
 * 출석이 바뀐 학생의 보호자 기기로 알림(오늘 것만, 사유는 안 보냄).
 * 학부모 리포트 링크(기록 또는 학습)에서 알림을 켠 기기(rparent:<학생>)로 가고, 누르면 그 리포트가 열린다. 링크가 없으면 보낼 곳이 없다.
 */
export async function notifyAttendance(changes: AttendChange[], day: string, now = Date.now()): Promise<void> {
  if (day !== seoulDay(now)) return;
  const tenantId = currentTenant();
  const t = tenantId === DEFAULT_TENANT ? "" : `&t=${encodeURIComponent(tenantId)}`;
  for (const change of changes) {
    const text = attendMessage(change.name, change.status, now);
    if (!text) continue;
    const record = await recordShareFor(change.student);
    const learn = record ? null : await shareFor(change.student);
    const url = record ? `/record/report?k=${record.key}${t}` : learn ? `/learn/report?k=${learn.key}${t}` : null;
    if (!url) continue;
    notifyLater([parentPushId(change.student)], { body: text, url, tag: `attend-${change.student}` });
  }
}
