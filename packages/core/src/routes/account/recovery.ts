import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest, authDisabled, loginResponse, readJsonBody } from "../../server/accountRequest.ts";
import { createRecoveryCode, toPublic, redeemRecoveryCode } from "../../server/accountStore.ts";
import { kvIncrBy } from "../../server/kv.ts";
import { clientIp } from "../../server/clientIp.ts";
import { formatRecoveryCode, normalizeRecoveryCode } from "../../account/shared.ts";

/**
 * 복구 코드 — 패스키를 둔 기기를 모두 잃었을 때 들어오는 예비 열쇠(12자, 한 번 쓰면 사라짐).
 *
 *   { action: "create" }(로그인)   → { account, code: "K7QM 2XRP 94DA" } — 원문은 이때 한 번만. 예전 코드는 못 씀
 *   { action: "login", code }      → { token, account, created:false } | RECOVERY_WRONG · TOO_MANY_TRIES
 * 로그인에 쓰면 코드가 사라지니 화면이 새 코드를 만들게 이끈다.
 * 한 IP에서 한 시간 10번까지(12자 60비트라 맞혀 보기는 사실상 안 되지만 저장소를 두드리지 못하게).
 */
const TRIES_PER_HOUR = 10;

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function POST(request: NextRequest) {
  const disabled = authDisabled(request);
  if (disabled) return disabled;
  const body = await readJsonBody<{ action?: unknown; code?: unknown }>(request, 1_000);

  if (body?.action === "login") {
    const ip = createHash("sha256").update(clientIp(request)).digest("hex").slice(0, 16);
    const tries = await kvIncrBy(`account:v1:rtry:${ip}:${Math.floor(Date.now() / 3_600_000)}`, 1, 2 * 60 * 60);
    if (tries > TRIES_PER_HOUR) return jsonWithCors(request, { error: "TOO_MANY_TRIES" }, { status: 429 });
    const code = normalizeRecoveryCode(body.code);
    const account = code ? await redeemRecoveryCode(code) : null;
    if (!account) return jsonWithCors(request, { error: "RECOVERY_WRONG" }, { status: 401 });
    return loginResponse(request, account, false);
  }

  const found = await accountFromRequest(request);
  if ("response" in found) return found.response;
  if (body?.action === "create") {
    const { account, code } = await createRecoveryCode(found.account);
    return jsonWithCors(request, { account: await toPublic(account), code: formatRecoveryCode(code) });
  }
  return jsonWithCors(request, { error: "BAD_ACTION" }, { status: 400 });
}
