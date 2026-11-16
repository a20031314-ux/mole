/**
 * 학습 모듈의 사진 읽기(AI). Anthropic Messages API를 fetch로 직접 부른다(의존성 없음).
 *
 * 환경 변수(사용자가 Vercel에 직접 — 키 값은 코드·채팅에 넣지 않는다):
 *   ANTHROPIC_API_KEY    없으면 사진 질문·사진으로 문제 넣기가 꺼진다(화면에서 버튼이 숨음)
 *   LEARN_AI_MODEL       기본 claude-sonnet-5-5
 *   ANTHROPIC_API_BASE   로컬 확인용 가짜 서버(scripts/fake-anthropic.py). 운영에서는 비운다
 * 사용료는 구매자 몫(구매자 키). 한 장에 입력(사진+지시) 약 2~3천 토큰, 출력 수백 토큰.
 */
import { parseSnapReply, snapPrompt, type SnapRead } from "../learn/snap.ts";

const DEFAULT_MODEL = "claude-sonnet-5-5";

export function aiReady(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export type AiResult = { ok: true; value: SnapRead } | { ok: false; error: "AI_NOT_SET" | "AI_FAILED" | "UNREADABLE" };

/** 사진 한 장 → 문제 읽기. 실패는 이유만 돌려준다(학생 화면엔 "다시 찍기"). */
export async function readProblemPhoto(image: { media: string; data: string }, concepts: string[]): Promise<AiResult> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "AI_NOT_SET" };
  const base = (process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com").replace(/\/$/, "");
  let text = "";
  try {
    const res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.LEARN_AI_MODEL || DEFAULT_MODEL,
        max_tokens: 1500,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: image.media, data: image.data } },
              { type: "text", text: snapPrompt(concepts) },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      console.error("[learnAi]", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: "AI_FAILED" };
    }
    const body = (await res.json()) as { content?: { type: string; text?: string }[] };
    text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  } catch (error) {
    console.error("[learnAi]", error);
    return { ok: false, error: "AI_FAILED" };
  }
  const read = parseSnapReply(text, concepts);
  if (!read) return { ok: false, error: "AI_FAILED" };
  if (!read.readable) return { ok: false, error: "UNREADABLE" };
  return { ok: true, value: read };
}
