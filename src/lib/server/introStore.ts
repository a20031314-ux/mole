import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { kvDelete, kvGetJson, kvSetJson } from "@community/core/server/kv.ts";
import { applyIntroEdit, emptyIntro, type IntroEdit, type IntroStored } from "../ideas/intro.ts";

/**
 * 서비스 소개 저장소(`ideas` 모듈, 가게마다 따로).
 *
 *   ideas:v1:intro:<카드>                 { src(저장소에서 뽑은 개요), edits(고친 칸), shots(화면 → 사용샷 버전) }
 *   ideas:v1:shot:<카드>:<화면>:<auto|user> 사용샷 data URL(450KB 안). 자동은 배포마다 덮고, 직접 올린 것은 지울 때까지
 *
 * 자동 칸은 저장하지 않는다 — 읽을 때 intro.ts introView가 지금 재료로 계산.
 */

const introKey = (cardId: string) => `ideas:v1:intro:${cardId}`;
const shotKey = (cardId: string, screen: string, kind: "auto" | "user") => `ideas:v1:shot:${cardId}:${screen}:${kind}`;

export async function readIntro(cardId: string): Promise<IntroStored> {
  const stored = await kvGetJson<IntroStored>(introKey(cardId));
  const base = emptyIntro();
  return stored ? { src: { ...base.src, ...stored.src }, edits: stored.edits ?? {}, shots: stored.shots ?? {} } : base;
}

async function change(cardId: string, fn: (intro: IntroStored) => IntroStored): Promise<IntroStored> {
  const next = fn(await readIntro(cardId));
  await kvSetJson(introKey(cardId), next);
  return next;
}

/** 진단 때 저장소에서 다시 읽은 개요 재료. */
export function saveIntroSource(cardId: string, src: { overview: string; from: string; sha: string }, now = Date.now()) {
  return change(cardId, (intro) => ({ ...intro, src: { ...src, at: now } }));
}

export function editIntro(cardId: string, edit: IntroEdit, now = Date.now()) {
  return change(cardId, (intro) => applyIntroEdit(intro, edit, now));
}

/** 사용샷 저장. 버전 = 그림 해시 앞 10자(주소가 바뀌어야 캐시가 새로). */
export async function putShot(cardId: string, screen: string, kind: "auto" | "user", type: string, bytes: Uint8Array, now = Date.now(), sha = ""): Promise<string> {
  const v = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  await kvSetJson(shotKey(cardId, screen, kind), `data:${type};base64,${Buffer.from(bytes).toString("base64")}`);
  await change(cardId, (intro) => ({ ...intro, shots: { ...intro.shots, [screen]: { ...intro.shots[screen], [kind]: { v, at: now, ...(sha ? { sha } : {}) } } } }));
  return v;
}

/** 직접 올린 사용샷 지우기(자동 캡처로 돌아감). */
export async function dropUserShot(cardId: string, screen: string): Promise<void> {
  await kvDelete([shotKey(cardId, screen, "user")]);
  await change(cardId, (intro) => {
    const shots = { ...intro.shots };
    const { user: _drop, ...rest } = shots[screen] ?? {};
    void _drop;
    if (rest.auto) shots[screen] = rest;
    else delete shots[screen];
    return { ...intro, shots };
  });
}

/** 그림 읽기(버전이 맞을 때만 — 옛 주소는 404). */
export async function readShot(cardId: string, screen: string, kind: "auto" | "user", v: string): Promise<string | null> {
  const intro = await readIntro(cardId);
  if (intro.shots[screen]?.[kind]?.v !== v) return null;
  return kvGetJson<string>(shotKey(cardId, screen, kind));
}

/** 캡처 워크플로 서명 확인: x-mole-signature = sha256=HMAC(방 비밀 값, 내용). */
export function shotSignatureOk(secret: string, payload: Uint8Array | string, header: string | null): boolean {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(payload).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return want.length === got.length && timingSafeEqual(want, got);
}
