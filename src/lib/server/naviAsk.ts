import { readCredits, refundCredits, spendCredits } from "@community/core/server/creditStore.ts";
import type { Place } from "../navi/places.ts";
import type { NaviActionInfo, NaviArgs } from "../navi/actions.ts";
import { NAVI_AI_COST, NAVI_AI_MODEL, NAVI_FREE_MONTHLY } from "../navi/credits.ts";
import { askText, ideasAiReady } from "./ideasAi.ts";

/**
 * 이동식 에이전트 채팅 — 낱말로 못 찾은 물음을 AI(Haiku)에게. 지도(그 사람이 열 수 있는 곳만)를 주고 자리 id를 고르게 한다.
 * 크레딧을 먼저 깎고, AI가 실패하면 그대로 돌려준다. 모자라면 부르지 않는다.
 * 시키는 말이면(비서) 화면이 보낸 동작 목록(lib/navi/actions.ts — id·설명·값 이름)에서 하나를 { id, args }로 고르게 한다. 실행은 화면이 한다.
 * 묻는 말은 저장하지 않는다(사용량 숫자만 usage:v1에).
 */

export type NaviPick = { id: string; args: NaviArgs };
export type NaviAnswer = { answer: string; places: string[]; action?: NaviPick };

/** 화면이 알린 "여기"(lib/navi/context.ts) 중 AI에게 보내는 것. */
export type SubjectInfo = { kind: string; label: string; section: string | null; targets: string[] };

const MAX_PLACES = 160;

export function naviPrompt(
  question: string,
  places: Place[],
  here: string | null,
  hints: Record<string, string[]>,
  extra: { actions?: NaviActionInfo[]; subject?: SubjectInfo | null; today?: string } = {},
): string {
  const lines = places.slice(0, MAX_PLACES).map((p) => {
    const extra = [...p.words, ...(hints[p.id] ?? [])].slice(0, 12).join(", ");
    return `${p.id} | ${p.path.join(" > ")}${extra ? ` | ${extra}` : ""}`;
  });
  const actions = extra.actions ?? [];
  const subject = extra.subject ?? null;
  const actionLines = actions.map((a) => {
    const params = Object.entries(a.params).map(([k, v]) => `${k}: ${v}`).join("; ");
    return `${a.id} | ${a.label} | ${a.describe}${a.needs ? ` (대상: ${a.needs})` : ""}${params ? ` | 값 — ${params}` : ""}`;
  });
  return [
    "너는 앱 안의 비서다. 사용자가 찾는 기능·입력칸이 어느 자리에 있는지 지도에서 골라 주고, 시키는 일이면 동작 목록에서 하나를 고른다.",
    "지도 한 줄 = 자리 id | 경로 | 찾는 말. 지도에 없는 자리는 만들지 않는다. 맞는 곳이 없으면 places를 비운다.",
    actions.length ? "동작 한 줄 = 동작 id | 이름 | 하는 일 | 값. 목록에 없는 동작은 만들지 않는다. 시키는 일이 아니거나 맞는 동작이 없으면 action을 뺀다. 값은 물음에 있는 것만 채운다(지어내지 않음)." : "",
    actions.length
      ? "답은 JSON 하나만: {\"answer\": \"한국어 한 문장\", \"places\": [\"자리 id\", 최대 3개], \"action\": {\"id\": \"동작 id\", \"args\": {값 이름: 값}}}"
      : "답은 JSON 하나만: {\"answer\": \"한국어 한두 문장(어디에 있는지, 열면 무엇을 하면 되는지)\", \"places\": [\"자리 id\", 최대 3개, 가장 맞는 것 먼저]}",
    here ? `사용자가 지금 보는 화면: ${here}` : "",
    subject ? `지금 대상(여기): ${subject.kind} "${subject.label.slice(0, 60)}"${subject.section ? `, 칸 ${subject.section}` : ""}${subject.targets.length ? `, 열 수 있는 칸 ${subject.targets.join(", ")}` : ""}` : "",
    extra.today ? `오늘: ${extra.today}` : "",
    "",
    "[지도]",
    ...lines,
    ...(actions.length ? ["", "[동작]", ...actionLines] : []),
    "",
    "[물음]",
    question.slice(0, 300),
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
}

/** AI가 채운 값 — 글·수·참거짓·글 목록만, 짧게. */
function cleanArgs(value: unknown): NaviArgs {
  const out: NaviArgs = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 12)) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(key)) continue;
    if (typeof v === "string") out[key] = v.slice(0, 200);
    else if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
    else if (typeof v === "boolean") out[key] = v;
    else if (Array.isArray(v)) out[key] = v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 60)).slice(0, 12);
  }
  return out;
}

/** 모델 답 → { answer, places, action? }. 지도·동작 목록에 없는 id는 버린다. JSON이 아니면 글을 그대로 answer로. */
export function parseAnswer(text: string, allowed: Set<string>, allowedActions: Set<string> = new Set()): NaviAnswer {
  const raw = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    const body = JSON.parse(raw) as { answer?: unknown; places?: unknown; action?: unknown };
    const ids = Array.isArray(body.places) ? body.places.filter((id): id is string => typeof id === "string" && allowed.has(id)) : [];
    const answer: NaviAnswer = { answer: typeof body.answer === "string" ? body.answer.slice(0, 400) : "", places: [...new Set(ids)].slice(0, 3) };
    const pick = body.action as { id?: unknown; args?: unknown } | undefined;
    if (pick && typeof pick.id === "string" && allowedActions.has(pick.id)) answer.action = { id: pick.id, args: cleanArgs(pick.args) };
    return answer;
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
  extra: { actions?: NaviActionInfo[]; subject?: SubjectInfo | null; today?: string } = {},
): Promise<({ ok: true; left: number } & NaviAnswer) | { ok: false; error: "NAVI_AI_OFF" | "NAVI_AI_FAILED" | "CREDITS_SHORT"; left: number }> {
  if (!naviAiReady()) return { ok: false, error: "NAVI_AI_OFF", left: await naviCredits(wallet) };
  const spent = await spendCredits(wallet, NAVI_AI_COST, NAVI_FREE_MONTHLY, Date.now(), "navi");
  if (!spent.ok) return { ok: false, error: spent.error === "CREDITS_SHORT" ? "CREDITS_SHORT" : "NAVI_AI_FAILED", left: spent.balance.total };
  const reply = await askText(naviPrompt(question, places, here, hints, extra), 500, NAVI_AI_MODEL);
  if (!reply.ok) {
    await refundCredits(spent.take);
    return { ok: false, error: reply.error === "AI_NOT_SET" ? "NAVI_AI_OFF" : "NAVI_AI_FAILED", left: await naviCredits(wallet) };
  }
  return { ok: true, left: spent.balance.total, ...parseAnswer(reply.text, new Set(places.map((p) => p.id)), new Set((extra.actions ?? []).map((a) => a.id))) };
}
