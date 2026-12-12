import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "../../server/cors.ts";
import { accountFromRequest, readJsonBody } from "../../server/accountRequest.ts";
import { saveBirth, toPublic } from "../../server/accountStore.ts";
import { cleanBirth } from "../../account/shared.ts";

/**
 * 생일 저장(본인만 보임). 카카오가 준 값이 있으면 이미 채워져 있고, 빈 칸만 사람이 넣는다.
 * POST { year?: number, monthDay?: "MMDD" } → { account } — 둘 다 비면 지움, 모양이 틀린 칸은 BAD_BIRTH
 */
export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function POST(request: NextRequest) {
  const found = await accountFromRequest(request);
  if ("response" in found) return found.response;
  const body = await readJsonBody<{ year?: unknown; monthDay?: unknown }>(request, 500);
  const birth = cleanBirth(body?.year, body?.monthDay);
  const given = (body?.year ?? null) !== null || (body?.monthDay ?? null) !== null;
  if (given && (!birth || (body?.year != null && birth.year === null) || (body?.monthDay != null && birth.monthDay === null))) {
    return jsonWithCors(request, { error: "BAD_BIRTH" }, { status: 400 });
  }
  return jsonWithCors(request, { account: await toPublic(await saveBirth(found.account, birth)) });
}
