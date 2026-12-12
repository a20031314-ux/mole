import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * 에이전트 채팅에 넣은 사람별 키(Claude 키·내 GitHub 토큰)를 저장소에 암호화해 두는 열쇠.
 * AGENT_KEYS_SECRET(32자 이상)으로 AES-256-GCM. 열쇠가 없으면 키를 받지 않는다(연결 버튼이 오류를 보임).
 * 값은 서버 안에서만 풀어 작업 공간 명령의 환경 변수로만 넘긴다 — 화면·로그·저장소 파일에는 안 나간다.
 */

function cipherKey(env: Record<string, string | undefined> = process.env): Buffer | null {
  const raw = env.AGENT_KEYS_SECRET?.trim() ?? "";
  return raw.length >= 32 ? createHash("sha256").update(raw).digest() : null;
}

export function agentSecretsReady(env: Record<string, string | undefined> = process.env): boolean {
  return cipherKey(env) !== null;
}

export function sealSecret(value: string, env: Record<string, string | undefined> = process.env): string | null {
  const key = cipherKey(env);
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64url")}.${body.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

export function openSecret(sealed: string, env: Record<string, string | undefined> = process.env): string | null {
  const key = cipherKey(env);
  const parts = sealed.split(".");
  if (!key || parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
    decipher.setAuthTag(Buffer.from(parts[3], "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(parts[2], "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** 사람·카드를 이름에 쓰지 않으려고 쓰는 짧은 해시. */
export function hashOf(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}
