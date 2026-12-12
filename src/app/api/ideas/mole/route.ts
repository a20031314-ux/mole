import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { labelAgents } from "@/lib/server/agents";
import { notifyLater } from "@/lib/server/notify";
import { cardMembers } from "@/lib/ideas/rules";
import { MOLE_TERMS, cleanGrant, cleanMonth, cleanPolicy, moleLabel, wonLabel, type Settlement } from "@/lib/ideas/mole";
import { readCard } from "@/lib/server/ideasStore";
import { addGrant, cashAllowed, moleState, readPolicy, runSettlement, writePolicy } from "@/lib/server/moleStore";

/**
 * mole(기여 지분) API — POST /api/ideas/mole { action, … }. 가게 회원(로그인). 규칙 lib/ideas/mole.ts, 저장 lib/server/moleStore.ts.
 * 사기·팔기·넘기기 동작은 없다(mole은 기여로만 생긴다).
 *
 *   card { card }                → { policy, owner, cashAllowed, terms[], people[{ id, name, units, pending }], settlements[] }
 *                                   멤버만. 정산표의 금액은 만든 사람에게는 모두, 다른 멤버에게는 자기 줄만(남의 won·credits·tax·net은 0).
 *   history { card, account }    → { name, units, events[{ ref, kind, units, text, at }] }  그 사람이 그 프로젝트에서 받은 mole(누구나 — 수만 보임)
 *   policy { card, on?, share?, rates?, payout? } → { policy }  만든 사람만. 현금 지급은 MOLE_CASH_PAYOUT=1일 때만(CASH_OFF)
 *   grant { card, to, units, reason } → { ok }               만든 사람만, 멤버에게, 1~100(받는 사람에게 알림)
 *   settle { card, month, revenue } → { settlement }          만든 사람만, 그달 한 번(ALREADY_SETTLED), 크레딧 지급이면 바로 지갑에(멤버에게 알림)
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const statusOf = (error: string) => (error === "NOT_FOUND" ? 404 : error === "NOT_TEAM_MEMBER" || error === "NOT_CREATOR" || error === "CASH_OFF" ? 403 : error === "ALREADY_SETTLED" ? 409 : 400);

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i] ? rows[i]!.profile.nickname || rows[i]!.username || "알 수 없음" : "알 수 없음"])));
}

/** 만든 사람이 아니면 남의 금액은 0으로. */
const visibleTo = (s: Settlement, me: string, owner: boolean): Settlement =>
  owner ? s : { ...s, rows: s.rows.map((r) => (r.account === me ? r : { ...r, won: 0, credits: 0, tax: 0, net: 0 })) };

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const me = auth.accountId;
  const now = Date.now();
  const action = str(body.action);
  const fail = (error: string) => bad(request, error, statusOf(error));

  const card = await readCard(str(body.card));
  if (!card) return fail("NOT_FOUND");
  const members = cardMembers(card);
  const owner = card.creator === me;

  if (action === "history") {
    const account = str(body.account);
    const state = await moleState(card.id);
    if (!state.policy.on && state.settlements.length === 0) return fail("NOT_FOUND");
    const names = await namesOf([account]);
    const events = state.events.filter((e) => e.account === account).map(({ ref, kind, units, text, at }) => ({ ref, kind, units, text, at }));
    return jsonWithCors(request, { name: names.get(account) ?? "알 수 없음", units: state.holdings[account] ?? 0, events });
  }

  if (!members.includes(me) && !owner) return fail("NOT_TEAM_MEMBER");

  if (action === "card") {
    const state = await moleState(card.id);
    const ids = [...new Set([...members, ...Object.keys(state.holdings)])];
    const names = await namesOf(ids);
    const people = ids
      .map((id) => ({ id, name: names.get(id) ?? "알 수 없음", units: state.holdings[id] ?? 0, pending: state.pending[id] ?? 0 }))
      .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
    return jsonWithCors(request, {
      policy: state.policy,
      owner,
      cashAllowed: cashAllowed(),
      terms: MOLE_TERMS,
      people,
      settlements: state.settlements.map((s) => visibleTo(s, me, owner)),
    });
  }

  if (!owner) return fail("NOT_CREATOR");

  if (action === "policy") {
    const cleaned = cleanPolicy(body, await readPolicy(card.id), cashAllowed(), now);
    if (!cleaned.ok) return fail(cleaned.error);
    await writePolicy(card.id, cleaned.value);
    return jsonWithCors(request, { policy: cleaned.value });
  }

  if (action === "grant") {
    if (!(await readPolicy(card.id)).on) return fail("MOLE_OFF");
    const input = cleanGrant(body, members);
    if (!input.ok) return fail(input.error);
    await addGrant(card.id, { ...input.value, by: me, at: now });
    if (input.value.to !== me) notifyLater([input.value.to], { body: `${card.title} · ${moleLabel(input.value.units)} · ${input.value.reason}`, tag: `mole-grant-${card.id}` });
    return jsonWithCors(request, { ok: true });
  }

  if (action === "settle") {
    const month = cleanMonth(body.month);
    if (!month) return fail("BAD_MONTH");
    const revenue = typeof body.revenue === "number" ? body.revenue : Number(str(body.revenue).replace(/[,\s원]/g, ""));
    const made = await runSettlement(card.id, month, revenue, me, now);
    if (!made.ok) return fail(made.error);
    for (const row of made.value.rows) {
      if (row.account === me || row.won === 0) continue;
      notifyLater([row.account], { body: `${card.title} · ${month} 정산 · ${wonLabel(row.won)}`, tag: `mole-settle-${card.id}-${month}` });
    }
    return jsonWithCors(request, { settlement: made.value });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
