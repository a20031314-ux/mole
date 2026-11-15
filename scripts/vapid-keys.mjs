// 알림(웹 푸시) 키 한 쌍 만들기 — 내 컴퓨터에서 돌리고, 나온 값을 Vercel 환경 변수에 직접 넣는다.
//   node scripts/vapid-keys.mjs
// 비밀 키(VAPID_PRIVATE_KEY)는 채팅·코드·저장소에 넣지 않는다. 키를 바꾸면 기존 구독은 모두 다시 켜야 한다.
import { createECDH } from "node:crypto";

const ecdh = createECDH("prime256v1");
ecdh.generateKeys();
console.log(`VAPID_PUBLIC_KEY=${ecdh.getPublicKey().toString("base64url")}`);
const secret = ecdh.getPrivateKey();
const padded = Buffer.concat([Buffer.alloc(32 - secret.length), secret]);
console.log(`VAPID_PRIVATE_KEY=${padded.toString("base64url")}`);
console.log("VAPID_SUBJECT=mailto:<연락받을 이메일>");
