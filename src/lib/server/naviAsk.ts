import { readCredits, refundCredits, spendCredits } from "@community/core/server/creditStore.ts";
import type { Place } from "../navi/places.ts";
import { NAVI_AI_COST, NAVI_AI_MODEL, NAVI_FREE_MONTHLY } from "../navi/credits.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";

/**
 * 이동식 에이전트 채팅 — 낱말로 못 찾은 물음을 AI(Haiku)에게. 지도(그 사람이 열 수 있는 곳만)를 주고 자리 id를 고르게 한다.
 * 크레딧을 먼저 깎고, AI가 실패하면 그대로 돌려준다. 모자라면 부르지 않는다.
 * 묻는 말은 저장하지 않는다(사용량 숫자만 usage:v1에).
 */

export type NaviAnswer = { answer: string; places: string[] };

const MAX_PLACES = 160;

export function naviPrompt(question: string, places: Place[], here: string | null, hints: Record<string, string[]>): string {
  const lines = places.slice(0, MAX_PLACES).map((p) => {
    const extra = [...p.words, ...(hints[p.id] ?? [])].slice(0, 12).join(", ");
    return `${p.id} | ${p.path.join(" > ")}${extra ? ` | ${extra}` : ""}`;
  });
  return [
    "너는 앱 안내 도우미다. 사용자가 찾는 기능·입력칸이 앱의 어느 자리에 있는지 아래 지도에서 골라 준다.",
    "지도 한 줄 = 자리 id | 경로 | 찾는 말. 지도에 없는 자리는 만들지 않는다. 맞는 곳이 없으면 places를 비운다.",
    "답은 JSON 하나만: {\"answer\": \"한국어 한두 문장(어디에 있는지, 열면 무엇을 하면 되는지)\", \"places\": [\"자리 id\", 최대 3개, 가장 맞는 것 먼저]}",
    here ? `사용자가 지금 보는 화면: ${here}` : "",
    "",
    "[지도]",
    ...lines,
    "",
    "[물음]",
    question.slice(0, 300),
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
}

/** 모델 답 → { answer, places }. 지도에 없는 id는 버린다. JSON이 아니면 글을 그대로 answer로. */
export function parseAnswer(text: string, allowed: Set<string>): NaviAnswer {
  const raw = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    const body = JSON.parse(raw) as { answer?: unknown; places?: unknown };
    const ids = Array.isArray(body.places) ? body.places.filter((id): id is string => typeof id === "string" && allowed.has(id)) : [];
    return { answer: typeof body.answer === "string" ? body.answer.slice(0, 400) : "", places: [...new Set(ids)].slice(0, 3) };
  } catch {
    return { answer: text.trim().slice(0, 400), places: [] };
  }
}

export const naviAiReady = ideasAiReady;

export async function naviCredits(wallet: string): Promise<number> {
  return (await readCredits(wallet, NAVI_FREE_MONTHLY)).total;
}

export async function askNavi(
  wallet: string,
  question: string,
  places: Place[],
  here: string | null,
  hints: Record<string, string[]>,
): Promise<({ ok: true; left: number } & NaviAnswer) | { ok: false; error: "NAVI_AI_OFF" | "NAVI_AI_FAILED" | "CREDITS_SHORT"; left: number }> {
  if (!naviAiReady()) return { ok: false, error: "NAVI_AI_OFF", left: await naviCredits(wallet) };
  const spent = await spendCredits(wallet, NAVI_AI_COST, NAVI_FREE_MONTHLY, Date.now(), "navi");
  if (!spent.ok) return { ok: false, error: spent.error === "CREDITS_SHORT" ? "CREDITS_SHORT" : "NAVI_AI_FAILED", left: spent.balance.total };
  const reply = await askText(naviPrompt(question, places, here, hints), 400, NAVI_AI_MODEL);
  if (!reply.ok) {
    await refundCredits(spent.take);
    return { ok: false, error: reply.error === "AI_NOT_SET" ? "NAVI_AI_OFF" : "NAVI_AI_FAILED", left: await naviCredits(wallet) };
  }
  return { ok: true, left: spent.balance.total, ...parseAnswer(reply.text, new Set(places.map((p) => p.id))) };
}
