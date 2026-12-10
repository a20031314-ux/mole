import { readCredits, refundCredits, spendCredits } from "@community/core/server/creditStore.ts";
import { AI_CREDITS, FREE_MONTHLY_CREDITS, walletOfCard, type AiFeature, type CreditsView } from "../ideas/credits.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";

/**
 * 크레딧을 깎고 AI를 부른다. AI가 실패하면 깎은 크레딧을 그대로 돌려준다.
 * 모자라면 AI를 부르지 않고 CREDITS_SHORT.
 */
export async function askWithCredits(
  cardId: string,
  feature: AiFeature,
  prompt: string,
  maxTokens?: number,
): Promise<{ ok: true; text: string } | { ok: false; error: "IDEAS_AI_OFF" | "IDEAS_AI_FAILED" | "CREDITS_SHORT" }> {
  if (!ideasAiReady()) return { ok: false, error: "IDEAS_AI_OFF" };
  const spent = await spendCredits(walletOfCard(cardId), AI_CREDITS[feature], FREE_MONTHLY_CREDITS);
  if (!spent.ok) return { ok: false, error: spent.error === "CREDITS_SHORT" ? "CREDITS_SHORT" : "IDEAS_AI_FAILED" };
  const reply = await askText(prompt, maxTokens);
  if (reply.ok) return reply;
  await refundCredits(spent.take);
  return { ok: false, error: reply.error === "AI_NOT_SET" ? "IDEAS_AI_OFF" : "IDEAS_AI_FAILED" };
}

export async function creditsView(cardId: string): Promise<CreditsView> {
  const balance = await readCredits(walletOfCard(cardId), FREE_MONTHLY_CREDITS);
  return { left: balance.total, prices: { ...AI_CREDITS } };
}
