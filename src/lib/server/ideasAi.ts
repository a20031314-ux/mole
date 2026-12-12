/**
 * 아이디어 모듈의 글 정리(AI) — 요청 묶음 제안, 회의 채팅 → 요청 초안, 회의 요약. 코드는 쓰지 않는다.
 * Anthropic Messages API를 fetch로 직접 부른다(학습 AI와 같은 키).
 *
 * 환경 변수(사용자가 Vercel에 직접):
 *   ANTHROPIC_API_KEY   없으면 AI 버튼이 숨는다(묶기·요약은 손으로)
 *   IDEAS_AI_MODEL      기본 claude-haiku-5-5(짧은 글 정리라 작은 모델)
 *   ANTHROPIC_API_BASE  로컬 확인용 가짜 서버(scripts/fake-anthropic.py)
 * 한 번에 입력 수천 토큰·출력 1천 토큰 안. 부르는 사람은 카드 만든 사람·회의 진행자뿐.
 */

import { countUsage } from "@community/core/server/usageStore.ts";

const DEFAULT_MODEL = "claude-haiku-5-5";

/** 부른 횟수·토큰을 가게 사용량(usage:v1)에 센다 — 비용 계산의 실제 값. */
async function meter(usage: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | undefined) {
  await countUsage({ ai: 1, ai_in: usage?.input_tokens ?? 0, ai_out: usage?.output_tokens ?? 0, ai_cache: usage?.cache_read_input_tokens ?? 0 });
}

export function ideasAiReady(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

/** model을 주면 그 모델(다른 모듈이 같은 키로 부를 때 — 예: 이동식 에이전트 채팅), 없으면 IDEAS_AI_MODEL. */
export async function askText(prompt: string, maxTokens = 1000, model?: string): Promise<{ ok: true; text: string } | { ok: false; error: "AI_NOT_SET" | "AI_FAILED" }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "AI_NOT_SET" };
  const base = (process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: model || process.env.IDEAS_AI_MODEL || DEFAULT_MODEL, max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.error("[ideasAi]", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: "AI_FAILED" };
    }
    const body = (await res.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } };
    await meter(body.usage);
    return { ok: true, text: (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("") };
  } catch (error) {
    console.error("[ideasAi]", error);
    return { ok: false, error: "AI_FAILED" };
  }
}

/** 구조도 만들기처럼 긴 답 — 모델(IDEAS_STRUCT_MODEL, 기본 claude-sonnet-5-5)·출력 길이·시간을 넉넉히. */
export async function askLong(prompt: string, maxTokens = 16000, timeoutMs = 240_000): Promise<{ ok: true; text: string } | { ok: false; error: "AI_NOT_SET" | "AI_FAILED" }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { ok: false, error: "AI_NOT_SET" };
  const base = (process.env.ANTHROPIC_API_BASE || "https://api.anthropic.com").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: process.env.IDEAS_STRUCT_MODEL || "claude-sonnet-5-5", max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      console.error("[ideasAi]", res.status, (await res.text()).slice(0, 300));
      return { ok: false, error: "AI_FAILED" };
    }
    const body = (await res.json()) as { content?: { type: string; text?: string }[] };
    return { ok: true, text: (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("") };
  } catch (error) {
    console.error("[ideasAi]", error);
    return { ok: false, error: "AI_FAILED" };
  }
}
