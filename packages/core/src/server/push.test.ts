import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { b64url, encryptPayload, fromB64url, generateVapidKeys, isPushEndpoint, sendWebPush, vapidAuthorization, vapidFromEnv, type VapidKeys } from "./webPush.ts";
import { clearSubscriptions, cleanSubscription, notifyAccounts, readBroadcasts, readSubscriptions, removeSubscription, saveSubscription, takeBroadcastSlot, logBroadcast, BROADCAST_PER_DAY } from "./pushStore.ts";
import { runWithTenant } from "./tenant.ts";

// KV 접속 정보 없이 메모리로(kv.ts).
delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const hmac = (key: Uint8Array, data: Uint8Array) => createHmac("sha256", key).update(data).digest();
const hkdf = (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number) =>
  hmac(hmac(salt, ikm), Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

/** 받는 기기 흉내: 키 한 쌍 + auth, 그리고 RFC 8291대로 풀기. */
function fakeDevice(endpoint = "https://fcm.googleapis.com/fcm/send/abc") {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  const subscription = { endpoint, keys: { p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) } };
  function decrypt(message: Buffer): string {
    const salt = message.subarray(0, 16);
    const idlen = message[20];
    const asPublic = message.subarray(21, 21 + idlen);
    const cipher = message.subarray(21 + idlen);
    const shared = ecdh.computeSecret(asPublic);
    const ikm = hkdf(auth, shared, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic]), 32);
    const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
    const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(cipher.subarray(cipher.length - 16));
    const plain = Buffer.concat([decipher.update(cipher.subarray(0, cipher.length - 16)), decipher.final()]);
    assert.equal(plain[plain.length - 1], 2, "마지막 기록 표시");
    return plain.subarray(0, -1).toString();
  }
  return { subscription, decrypt };
}

function keys(): VapidKeys {
  return { ...generateVapidKeys(), subject: "mailto:ops@example.com" };
}

test("암호화한 내용을 받는 기기가 풀 수 있다(RFC 8291)", () => {
  const device = fakeDevice();
  const message = encryptPayload(device.subscription.keys, Buffer.from('{"title":"공지"}'));
  assert.equal(message.readUInt32BE(16), 4096);
  assert.equal(device.decrypt(message), '{"title":"공지"}');
});

test("VAPID 서명은 공개 키로 확인되고 aud는 푸시 주소의 origin", () => {
  const vapid = keys();
  const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", vapid, 1_700_000_000_000);
  const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  assert.ok(match);
  const [, h, c, s, k] = match;
  assert.equal(k, vapid.publicKey);
  const claims = JSON.parse(fromB64url(c).toString());
  assert.equal(claims.aud, "https://fcm.googleapis.com");
  assert.equal(claims.sub, "mailto:ops@example.com");
  assert.equal(claims.exp, 1_700_000_000 + 12 * 3600);
  const pub = fromB64url(vapid.publicKey);
  const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33)) }, format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${h}.${c}`), { key, dsaEncoding: "ieee-p1363" }, fromB64url(s)));
});

test("환경 변수 키: 모양이 틀리거나 연락처가 없으면 꺼짐", () => {
  const vapid = keys();
  assert.ok(vapidFromEnv({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: "mailto:a@b.c" }));
  assert.equal(vapidFromEnv({ VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }), null);
  assert.equal(vapidFromEnv({ VAPID_PUBLIC_KEY: "abc", VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: "mailto:a@b.c" }), null);
});

test("푸시 주소는 브라우저 회사 서버만", () => {
  assert.ok(isPushEndpoint("https://fcm.googleapis.com/fcm/send/x"));
  assert.ok(isPushEndpoint("https://web.push.apple.com/abc"));
  assert.ok(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x"));
  assert.ok(!isPushEndpoint("http://fcm.googleapis.com/x"));
  assert.ok(!isPushEndpoint("https://evil.example.com/fcm.googleapis.com"));
  assert.ok(!isPushEndpoint("https://169.254.169.254/latest"));
  assert.equal(cleanSubscription({ endpoint: "https://evil.example.com/x", keys: fakeDevice().subscription.keys }), null);
  assert.ok(cleanSubscription(fakeDevice().subscription));
});

test("보내기: 머리말·본문, 410이면 gone", async () => {
  const device = fakeDevice();
  const vapid = keys();
  let seen: { headers: Record<string, string>; body: Buffer } | null = null;
  const fetcher = (async (_url: string | URL, init?: RequestInit) => {
    seen = { headers: init!.headers as Record<string, string>, body: Buffer.from(init!.body as Uint8Array) };
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const sub = { endpoint: device.subscription.endpoint, ...device.subscription.keys };
  assert.equal(await sendWebPush(sub, { title: "안녕" }, vapid, { fetcher, topic: "notice" }), "sent");
  assert.ok(seen);
  const got = seen as { headers: Record<string, string>; body: Buffer };
  assert.equal(got.headers["Content-Encoding"], "aes128gcm");
  assert.equal(got.headers.Topic, "notice");
  assert.deepEqual(JSON.parse(device.decrypt(got.body)), { title: "안녕" });
  const goneFetcher = (async () => new Response(null, { status: 410 })) as unknown as typeof fetch;
  assert.equal(await sendWebPush(sub, { title: "x" }, vapid, { fetcher: goneFetcher }), "gone");
});

test("구독 저장은 가게마다, 기기 5대까지, 끊긴 구독은 보내면서 지움", async () => {
  const vapid = keys();
  const devices = Array.from({ length: 6 }, (_, i) => fakeDevice(`https://fcm.googleapis.com/fcm/send/d${i}`));
  await runWithTenant("shop-a", async () => {
    for (const [i, device] of devices.entries()) await saveSubscription("acct:u1", cleanSubscription(device.subscription)!, 1000 + i);
    const rows = await readSubscriptions("acct:u1");
    assert.equal(rows.length, 5);
    assert.equal(rows[0].endpoint, devices[5].subscription.endpoint, "새 기기가 앞");
    // 같은 기기를 다시 등록해도 하나
    await saveSubscription("acct:u1", cleanSubscription(devices[5].subscription)!, 2000);
    assert.equal((await readSubscriptions("acct:u1")).length, 5);
  });
  await runWithTenant("shop-b", async () => {
    assert.equal((await readSubscriptions("acct:u1")).length, 0, "다른 가게에는 없음");
  });
  await runWithTenant("shop-a", async () => {
    const fetcher = (async (url: string | URL) => new Response(null, { status: String(url).endsWith("d5") ? 410 : 201 })) as typeof fetch;
    const report = await notifyAccounts(["acct:u1", "acct:u1", "acct:none"], { title: "공지", body: "내일 정모", url: "/?t=shop-a" }, { keys: vapid, fetcher });
    assert.deepEqual(report, { accounts: 1, devices: 5, sent: 4, failed: 0, removed: 1 });
    assert.equal((await readSubscriptions("acct:u1")).length, 4);
    await removeSubscription("acct:u1", devices[4].subscription.endpoint);
    assert.equal((await readSubscriptions("acct:u1")).length, 3);
    await clearSubscriptions("acct:u1");
    assert.equal((await readSubscriptions("acct:u1")).length, 0);
  });
});

test("키가 없으면 아무것도 보내지 않음", async () => {
  const report = await notifyAccounts(["acct:u1"], { title: "a", body: "b" }, { keys: null });
  assert.equal(report.devices, 0);
});

test("관리자 직접 보내기: 하루 횟수 제한, 기록은 새것부터", async () => {
  await runWithTenant("shop-c", async () => {
    const now = Date.UTC(2026, 10, 15, 3);
    for (let i = 0; i < BROADCAST_PER_DAY; i += 1) assert.ok(await takeBroadcastSlot(now));
    assert.equal(await takeBroadcastSlot(now), false);
    assert.ok(await takeBroadcastSlot(now + 24 * 3600_000), "다음 날은 다시");
    await logBroadcast({ at: 1, by: "acct:o", title: "첫", body: "", sent: 1, accounts: 1 });
    await logBroadcast({ at: 2, by: "acct:o", title: "둘", body: "", sent: 1, accounts: 1 });
    assert.deepEqual((await readBroadcasts()).map((row) => row.title), ["둘", "첫"]);
  });
});
