import { postAction } from "@community/core/api.ts";
import { Capacitor } from "@capacitor/core";

/**
 * 알림 받기(웹 푸시) — 브라우저 쪽. 서비스 워커(public/sw.js)는 가게 설정을 받을 때 등록된다(tenant/client.ts).
 *
 * 상태
 *   unsupported   이 브라우저·앱(Capacitor)에서는 안 됨, 또는 서버에 키가 없음 → 줄을 숨김
 *   install       아이폰·아이패드 Safari: 홈 화면에 추가한 앱에서만 알림이 됨 → 설치 안내
 *   denied        브라우저에서 알림을 막음 → 설정에서 풀어야 함
 *   off / on
 */
export type PushState = "unsupported" | "install" | "denied" | "off" | "on";

/** 기기 구독을 어디에 묶을지 — 기본은 로그인한 계정(/api/push), 학부모 링크는 그 학생 보호자(/api/record/share). */
export type PushTarget = {
  subscribe: (subscription: PushSubscriptionJSON) => Promise<unknown>;
  unsubscribe: (endpoint: string) => Promise<unknown>;
  status: (endpoint: string) => Promise<{ on: boolean }>;
};

const api = {
  key: () => postAction<{ ready: boolean; publicKey: string | null }>("/api/push", { action: "key" }),
  subscribe: (subscription: PushSubscriptionJSON) => postAction<{ on: boolean }>("/api/push", { action: "subscribe", subscription }),
  unsubscribe: (endpoint: string) => postAction<{ on: boolean }>("/api/push", { action: "unsubscribe", endpoint }),
  status: (endpoint: string) => postAction<{ on: boolean }>("/api/push", { action: "status", endpoint }),
};

function isIos(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function browserSupports(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const found = await navigator.serviceWorker.getRegistration("/");
  if (found) return found;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return null;
  }
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

let cachedKey: Promise<string | null> | null = null;
function publicKey(): Promise<string | null> {
  cachedKey ??= api
    .key()
    .then((result) => (result.ready ? result.publicKey : null))
    .catch(() => null);
  return cachedKey;
}

/** 서버에 알림 키가 있는지(앱 안 브라우저처럼 여기서 못 켜도 "바깥 브라우저로" 안내를 할지 정할 때). */
export async function pushServerReady(): Promise<boolean> {
  return (await publicKey()) !== null;
}

export async function readPushState(target: PushTarget = api): Promise<PushState> {
  if (typeof window === "undefined" || Capacitor.isNativePlatform()) return "unsupported";
  if (!(await publicKey())) return "unsupported";
  if (isIos() && !isStandalone()) return "install";
  if (!browserSupports()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return "off";
  // 기기에는 구독이 있어도 이 가게·계정에 안 묶였을 수 있다(다른 가게·다른 계정).
  return (await target.status(sub.endpoint).catch(() => ({ on: false }))).on ? "on" : "off";
}

/** 버튼을 눌렀을 때만 부른다(브라우저가 사용자 동작 없이 묻는 것을 막음). */
export async function turnPushOn(target: PushTarget = api): Promise<PushState> {
  const key = await publicKey();
  if (!key || !browserSupports()) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  if (!reg) return "unsupported";
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // 서버 키가 바뀌었으면 옛 구독은 못 쓴다.
  const current = sub?.options.applicationServerKey;
  if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyBytes(key)))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await target.subscribe(sub.toJSON());
  return "on";
}

/** 이 가게·계정에서만 끊는다 — 기기 구독은 다른 가게가 같이 쓸 수 있어 그대로 둔다. */
export async function turnPushOff(target: PushTarget = api): Promise<PushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await target.unsubscribe(sub.endpoint);
  return "off";
}
