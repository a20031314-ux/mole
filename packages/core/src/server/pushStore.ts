import { kvDelete, kvGetJson, kvIncrBy, kvListPush, kvListRange, kvListTrim, kvSetJson } from "./kv.ts";
import { isPushEndpoint, sendWebPush, vapidFromEnv, type PushOptions, type PushSubscriptionKeys, type VapidKeys } from "./webPush.ts";

/**
 * 알림(웹 푸시) 저장·발송 — 가게마다 따로(이름공간 `push`, tenant.ts TENANT_SCOPED).
 *
 *   push:v1:subs:<계정>      이 계정의 기기 구독(최근 5대, 같은 주소는 하나). 계정 삭제 정리(accountPurge)가 같이 지움
 *   push:v1:log              관리자가 직접 보낸 알림 기록(최근 30개, 마지막으로 보낸 뒤 400일)
 *   push:v1:day:<YYYYMMDD>   관리자가 직접 보낸 횟수(한국 날짜, 하루 20번)
 *
 * 앱의 사건(공지·승인 등)은 notifyAccounts로 보낸다 — 실패해도 원래 동작은 막지 않는다.
 */

export type StoredSubscription = PushSubscriptionKeys & { at: number };

/** 기기에서 보이는 알림 한 개(public/sw.js가 그대로 띄움). */
export type PushMessage = {
  title: string;
  body: string;
  /** 누르면 열 주소(같은 사이트 안 경로). */
  url?: string;
  /** 같은 tag는 기기에서 하나로 겹침. */
  tag?: string;
  icon?: string;
};

export type NotifyReport = { accounts: number; devices: number; sent: number; failed: number; removed: number };

const MAX_DEVICES = 5;
const subsKey = (accountId: string) => `push:v1:subs:${accountId}`;
const LOG_KEY = "push:v1:log";
export const BROADCAST_PER_DAY = 20;

export function pushReady(): boolean {
  return vapidFromEnv() !== null;
}

export function pushPublicKey(): string | null {
  return vapidFromEnv()?.publicKey ?? null;
}

/** 브라우저 PushSubscription.toJSON() 모양 → 저장할 값. 틀리면 null. */
export function cleanSubscription(input: unknown): PushSubscriptionKeys | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (!isPushEndpoint(raw.endpoint)) return null;
  const p256dh = raw.keys?.p256dh;
  const auth = raw.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string") return null;
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  return { endpoint: raw.endpoint, p256dh, auth };
}

export async function readSubscriptions(accountId: string): Promise<StoredSubscription[]> {
  return (await kvGetJson<StoredSubscription[]>(subsKey(accountId))) ?? [];
}

export async function saveSubscription(accountId: string, subscription: PushSubscriptionKeys, now = Date.now()): Promise<void> {
  const others = (await readSubscriptions(accountId)).filter((row) => row.endpoint !== subscription.endpoint);
  const next = [{ ...subscription, at: now }, ...others].slice(0, MAX_DEVICES);
  await kvSetJson(subsKey(accountId), next);
}

export async function removeSubscription(accountId: string, endpoint: string): Promise<void> {
  const rows = await readSubscriptions(accountId);
  const next = rows.filter((row) => row.endpoint !== endpoint);
  if (next.length !== rows.length) await kvSetJson(subsKey(accountId), next);
}

/** 이 계정의 모든 기기 구독을 지운다(링크가 바뀌어 받을 사람이 달라질 때). */
export async function clearSubscriptions(accountId: string): Promise<void> {
  await kvDelete([subsKey(accountId)]);
}

export async function hasSubscription(accountId: string, endpoint: string): Promise<boolean> {
  return (await readSubscriptions(accountId)).some((row) => row.endpoint === endpoint);
}

function cleanMessage(message: PushMessage): PushMessage {
  const out: PushMessage = { title: message.title.trim().slice(0, 60), body: message.body.trim().slice(0, 200) };
  if (message.url && message.url.startsWith("/") && !message.url.startsWith("//")) out.url = message.url.slice(0, 300);
  if (message.tag) out.tag = message.tag.slice(0, 60);
  if (message.icon && message.icon.startsWith("/")) out.icon = message.icon.slice(0, 300);
  return out;
}

/** 한 번에 이만큼씩 보낸다(푸시 서버·함수 시간 둘 다 생각). */
const BATCH = 10;

/**
 * 계정들의 모든 기기에 보낸다. 끊긴 구독은 지운다. 키가 없으면 아무것도 안 하고 0.
 * 같은 계정이 여러 번 들어 있어도 한 번만.
 */
export async function notifyAccounts(
  accountIds: string[],
  message: PushMessage,
  options: PushOptions & { keys?: VapidKeys | null } = {},
): Promise<NotifyReport> {
  const keys = options.keys === undefined ? vapidFromEnv() : options.keys;
  const report: NotifyReport = { accounts: 0, devices: 0, sent: 0, failed: 0, removed: 0 };
  if (!keys) return report;
  const payload = cleanMessage(message);
  if (!payload.title && !payload.body) return report;
  const ids = [...new Set(accountIds)];
  const jobs: { accountId: string; sub: StoredSubscription }[] = [];
  for (const accountId of ids) {
    const subs = await readSubscriptions(accountId);
    if (subs.length > 0) report.accounts += 1;
    for (const sub of subs) jobs.push({ accountId, sub });
  }
  report.devices = jobs.length;
  const gone = new Map<string, Set<string>>();
  for (let i = 0; i < jobs.length; i += BATCH) {
    const results = await Promise.all(jobs.slice(i, i + BATCH).map((job) => sendWebPush(job.sub, payload, keys, options)));
    results.forEach((result, j) => {
      const job = jobs[i + j];
      if (result === "sent") report.sent += 1;
      else if (result === "failed") report.failed += 1;
      else {
        report.removed += 1;
        if (!gone.has(job.accountId)) gone.set(job.accountId, new Set());
        gone.get(job.accountId)!.add(job.sub.endpoint);
      }
    });
  }
  for (const [accountId, endpoints] of gone) {
    const rows = await readSubscriptions(accountId);
    await kvSetJson(subsKey(accountId), rows.filter((row) => !endpoints.has(row.endpoint)));
  }
  return report;
}

export type BroadcastLog = { at: number; by: string; title: string; body: string; sent: number; accounts: number };

/** 한국 날짜 YYYYMMDD. */
function seoulDay(now: number): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
}

/** 관리자 직접 보내기 하루 횟수를 하나 쓰고, 넘었으면 false. */
export async function takeBroadcastSlot(now = Date.now()): Promise<boolean> {
  const count = await kvIncrBy(`push:v1:day:${seoulDay(now)}`, 1, 2 * 24 * 3600);
  return count <= BROADCAST_PER_DAY;
}

export async function logBroadcast(entry: BroadcastLog): Promise<void> {
  await kvListPush(LOG_KEY, [JSON.stringify(entry)], 400 * 24 * 3600);
  await kvListTrim(LOG_KEY, 30);
}

/** 새것부터. */
export async function readBroadcasts(): Promise<BroadcastLog[]> {
  return (await kvListRange(LOG_KEY)).reverse().flatMap((line) => {
    try {
      return [JSON.parse(line) as BroadcastLog];
    } catch {
      return [];
    }
  });
}
