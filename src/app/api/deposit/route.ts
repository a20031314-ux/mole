import { timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { applyVault } from "@community/core/server/keyVault.ts";
import { matchDeposit, parseDepositText } from "@community/core/server/depositStore.ts";

export const dynamic = "force-dynamic";

/**
 * 입금 알림 웹훅(무통장입금 충전, core/server/depositStore.ts) — 로그인 없음, 열쇠 `DEPOSIT_HOOK_KEY`로 확인.
 * 열쇠는 헤더 `x-deposit-key` 또는 주소 `?key=`(헤더를 못 다는 휴대폰 자동화 앱용).
 * 가게를 가리지 않는다 — 돈은 서비스 주인 통장 하나로 들어오고, 신청에 적힌 가게 지갑에 넣는다.
 *
 * 본문(둘 중 하나)
 *   { amount, name? }   입금 알림 서비스처럼 금액이 따로 오는 것
 *   { text } 또는 글 그대로(text/plain)   은행 문자·푸시 글 — 금액·입금자명을 읽어 낸다
 * 응답: { matched: true, id } 맞춰서 크레딧을 넣음 · { matched: false } 운영자 화면 "안 맞은 입금"에 남김
 * 출금·관계없는 알림은 { ignored: true }.
 */
function keyOk(request: NextRequest): boolean {
  const expected = process.env.DEPOSIT_HOOK_KEY?.trim();
  const given = (request.headers.get("x-deposit-key") ?? request.nextUrl.searchParams.get("key") ?? "").trim();
  if (!expected || !given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  await applyVault();
  if (!process.env.DEPOSIT_HOOK_KEY?.trim()) return Response.json({ error: "DEPOSIT_HOOK_OFF" }, { status: 503 });
  if (!keyOk(request)) return Response.json({ error: "BAD_KEY" }, { status: 401 });

  const raw = (await request.text()).slice(0, 4000);
  let amount: number | null = null;
  let name = "";
  let text = raw;
  try {
    const body = JSON.parse(raw) as Record<string, unknown>;
    if (body && typeof body === "object") {
      if (typeof body.text === "string") text = body.text;
      else if (body.amount !== undefined) {
        const n = Number(String(body.amount).replace(/,/g, ""));
        amount = Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
        name = typeof body.name === "string" ? body.name : "";
        text = "";
      }
    }
  } catch {
    // JSON이 아니면 알림 글 그대로.
  }
  if (text) {
    const parsed = parseDepositText(text);
    if (parsed.amount === null) return Response.json({ ignored: true });
    amount = parsed.amount;
    name = parsed.name;
  }
  if (amount === null) return Response.json({ error: "NO_AMOUNT" }, { status: 400 });
  const result = await matchDeposit({ amount, name, raw: text || `${amount} ${name}` });
  return Response.json(result.matched ? { matched: true, id: result.request.id } : { matched: false });
}
