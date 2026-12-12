import { daysUntilEmpty, readCreditDays, readCredits, refundCredits, spendCredits } from "@community/core/server/creditStore.ts";
import { cancelDeposit, createDeposit, readDeposit, walletDeposits, type DepositRequest } from "@community/core/server/depositStore.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { AI_CREDITS, CREDIT_PACKS, FREE_MONTHLY_CREDITS, USAGE_DAYS, walletOfCard, type AiFeature, type CreditsUsage, type CreditsView, type TopUp, type TopUpView } from "../ideas/credits.ts";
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
  const spent = await spendCredits(walletOfCard(cardId), AI_CREDITS[feature], FREE_MONTHLY_CREDITS, Date.now(), feature);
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

/** 크레딧 추이: 최근 30일 날마다 기능별 사용, 지금 속도로 남은 날. */
export async function creditsUsage(cardId: string, now = Date.now()): Promise<CreditsUsage> {
  const wallet = walletOfCard(cardId);
  const [balance, history] = await Promise.all([readCredits(wallet, FREE_MONTHLY_CREDITS, now), readCreditDays(wallet, USAGE_DAYS, now)]);
  const features = Object.keys(AI_CREDITS) as AiFeature[];
  return {
    left: balance.total,
    free: balance.free,
    paid: balance.paid,
    monthlyFree: FREE_MONTHLY_CREDITS,
    prices: { ...AI_CREDITS },
    days: history.map((d) => ({ day: d.day, byFeature: Object.fromEntries(features.map((f) => [f, d.byLabel[f] ?? 0])) as Record<AiFeature, number> })),
    daysLeft: daysUntilEmpty(balance.total, history),
    topup: await topUpView(cardId, now),
  };
}

const depositAccount = () => process.env.DEPOSIT_ACCOUNT?.trim() ?? "";

const topUpOf = (r: DepositRequest): TopUp => ({ id: r.id, credits: r.credits, amount: r.amount, code: r.code, expiresAt: r.expiresAt, status: r.status });

/** 카드 지갑의 무통장입금 충전: 받을 통장·상품·최근 신청(열린 것과 7일 안에 충전된 것). 통장이 없으면 null. */
async function topUpView(cardId: string, now: number): Promise<TopUpView | null> {
  const account = depositAccount();
  if (!account) return null;
  const rows = await walletDeposits(currentTenant(), walletOfCard(cardId), now);
  const recent = rows.filter((r) => r.status === "open" || (r.status === "paid" && now - (r.doneAt ?? 0) < 7 * 24 * 60 * 60 * 1000));
  return { account, packs: CREDIT_PACKS.map((p) => ({ ...p })), requests: recent.map(topUpOf) };
}

/** 충전 신청(카드 멤버). pack = CREDIT_PACKS 번호. */
export async function requestTopUp(cardId: string, pack: number, by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!depositAccount()) return { ok: false, error: "DEPOSIT_OFF" };
  const picked = CREDIT_PACKS[pack];
  if (!Number.isInteger(pack) || !picked) return { ok: false, error: "BAD_PACK" };
  const made = await createDeposit({ tenant: currentTenant(), wallet: walletOfCard(cardId), credits: picked.credits, price: picked.price, by });
  return made.ok ? { ok: true } : { ok: false, error: made.error };
}

/** 이 카드 지갑의 열린 신청 취소(카드 멤버). */
export async function cancelTopUp(cardId: string, depositId: string): Promise<boolean> {
  const found = await readDeposit(depositId);
  if (!found || found.tenant !== currentTenant() || found.wallet !== walletOfCard(cardId)) return false;
  return (await cancelDeposit(found.id)) !== null;
}
