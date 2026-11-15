import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

/**
 * 웹 푸시 보내기 — 의존성 없이 node:crypto로.
 *
 * - 내용 암호화: RFC 8291(Message Encryption for Web Push), 인코딩 aes128gcm(RFC 8188), 기록 하나.
 * - 보낸 사람 확인: RFC 8292(VAPID), ES256 JWT.
 *
 * 키는 환경 변수(웹 푸시 표준 모양, base64url):
 *   VAPID_PUBLIC_KEY   P-256 공개 키(압축 안 한 65바이트)
 *   VAPID_PRIVATE_KEY  P-256 비밀 키(32바이트)
 *   VAPID_SUBJECT      연락처 `mailto:…` 또는 `https://…` (푸시 회사가 문제 있을 때 연락)
 * 만들기: `node scripts/vapid-keys.mjs` — 값은 Vercel에 직접 넣는다(채팅·코드에 넣지 않음).
 */

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

export function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

export function fromB64url(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

/** 환경 변수의 VAPID 키. 하나라도 없거나 모양이 틀리면 null(푸시 꺼짐). */
export function vapidFromEnv(env: Record<string, string | undefined> = process.env): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
  const subject = env.VAPID_SUBJECT?.trim() ?? "";
  if (!publicKey || !privateKey || !/^(mailto:|https:\/\/)/.test(subject)) return null;
  if (fromB64url(publicKey).length !== 65 || fromB64url(privateKey).length !== 32) return null;
  return { publicKey, privateKey, subject };
}

/** 새 VAPID 키 한 쌍(scripts/vapid-keys.mjs·테스트). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const secret = ecdh.getPrivateKey();
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(Buffer.concat([Buffer.alloc(32 - secret.length), secret])) };
}

function hmac(key: Uint8Array, data: Uint8Array): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

/** HKDF 한 블록(32바이트 이하만 씀). */
function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Buffer {
  const prk = hmac(salt, ikm);
  return hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);
}

/** 받는 기기(p256dh·auth)만 풀 수 있게 payload를 감싼다. 결과 = 머리(salt·rs·보낸 쪽 공개 키) + 암호문. */
export function encryptPayload(
  subscription: Pick<PushSubscriptionKeys, "p256dh" | "auth">,
  payload: Uint8Array,
  fixed?: { salt: Buffer; senderPrivate: Buffer },
): Buffer {
  const uaPublic = fromB64url(subscription.p256dh);
  const authSecret = fromB64url(subscription.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("BAD_SUBSCRIPTION_KEYS");

  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.senderPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const salt = fixed?.salt ?? randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 마지막 기록 표시(0x02), 채움 없음.
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

/** VAPID 서명(JWT ES256). aud = 푸시 주소의 origin, 12시간. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now = Date.now()): string {
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(Buffer.from(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject })));
  const pub = fromB64url(keys.publicKey);
  const key = createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: keys.privateKey, x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)) },
    format: "jwk",
  });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${keys.publicKey}`;
}

/**
 * 푸시 주소로 받을 수 있는 곳 — 브라우저 회사의 푸시 서버만(아무 주소로나 서버가 요청을 보내지 않게).
 * 크롬·삼성 인터넷·엣지(FCM·WNS), 파이어폭스, 사파리(아이폰 홈 화면 앱 포함).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];

export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

export type PushResult = "sent" | "gone" | "failed";

export type PushOptions = {
  /** 기기가 꺼져 있을 때 푸시 서버가 들고 있을 시간(초). 기본 하루. */
  ttl?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  /** 같은 topic이면 아직 안 받은 앞 알림을 바꿔 씀(32자 이하 영문·숫자). */
  topic?: string;
  fetcher?: typeof fetch;
};

/** 한 기기에 보낸다. 404·410이면 "gone"(구독 끊김 → 지울 것). */
export async function sendWebPush(subscription: PushSubscriptionKeys, payload: unknown, keys: VapidKeys, options: PushOptions = {}): Promise<PushResult> {
  if (!isPushEndpoint(subscription.endpoint)) return "gone";
  const fetcher = options.fetcher ?? fetch;
  let body: Buffer;
  try {
    body = encryptPayload(subscription, Buffer.from(JSON.stringify(payload)));
  } catch {
    return "gone";
  }
  const headers: Record<string, string> = {
    Authorization: vapidAuthorization(subscription.endpoint, keys),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    TTL: String(options.ttl ?? 24 * 3600),
    Urgency: options.urgency ?? "normal",
  };
  if (options.topic && /^[A-Za-z0-9_-]{1,32}$/.test(options.topic)) headers.Topic = options.topic;
  try {
    const response = await fetcher(subscription.endpoint, { method: "POST", headers, body: new Uint8Array(body), signal: AbortSignal.timeout(8000) });
    if (response.status === 404 || response.status === 410) return "gone";
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
