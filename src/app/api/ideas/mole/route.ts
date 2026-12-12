import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { labelAgents } from "@/lib/server/agents";
import { notifyLater } from "@/lib/server/notify";
import { cardMembers } from "@/lib/ideas/rules";
import {
  MOLE_TERMS,
  agreeCounter,
  answerClaim,
  answerOffer,
  bidValue,
  cleanGrant,
  cleanJob,
  cleanMonth,
  cleanPolicy,
  contributionScore,
  finishJob,
  lastClosed,
  makeClaim,
  moleLabel,
  pickBid,
  placeBid,
  wonLabel,
  type MoleJob,
  type Settlement,
} from "@/lib/ideas/mole";
import { readRecord } from "@/lib/server/portfolioStore";
import { listTenants, readTenant, isTenantOwner } from "@community/core/server/tenantStore.ts";
import { linkSource, readRevenue, readSource, recentRevenue, unlinkSource } from "@/lib/server/moleRevenueStore";
import { readCard } from "@/lib/server/ideasStore";
import { markSeen } from "@/lib/server/workbenchStore";
import { addGrant, bumpReputation, cashAllowed, listJobs, moleState, newJobId, noteHolder, readPolicy, readReputation, runSettlement, saveClaim, saveJob, writePolicy } from "@/lib/server/moleStore";

/**
 * mole(기여 지분) API — POST /api/ideas/mole { action, … }. 가게 회원(로그인). 규칙 lib/ideas/mole.ts, 저장 lib/server/moleStore.ts.
 * 사기·팔기·넘기기 동작은 없다(mole은 기여로만 생긴다).
 *
 *   card { card }                → { policy, owner, cashAllowed, terms[], people[{ id, name, units, pending }], settlements[] }
 *                                   멤버만. 정산표의 금액은 만든 사람에게는 모두, 다른 멤버에게는 자기 줄만(남의 won·credits·tax·net은 0).
 *   history { card, account }    → { name, units, closed(마지막 정산이 닫은 시각), events[{ ref, kind, units, text, at, claim? }] }  그 사람이 그 프로젝트에서 받은 mole(누구나 — 수만 보임)
 *
 *   기여 조건(기여자가 정함 — 그 기여를 한 사람, 멤버에서 빠졌어도):
 *   claim { card, ref, ask }      ask 0 = 무상(바로 확정), n = n mole 요청(만든 사람이 답할 때까지 0). 정산으로 닫힌 기여는 CLAIM_CLOSED
 *   claim.agree { card, ref, agree }  역제안 받기/거절
 *   claim.answer { card, ref, account, answer: accept|reject|counter, counter? }  만든 사람
 *
 *   업무 입찰(가게 회원 누구나 지원):
 *   jobs { card }                 → { owner, jobs[{ id, title, due, status, at, pick?{ id, name, units }, rating?, bids: n, mine?{ ask, note }, list? }] }
 *                                   만든 사람에게만 list = 지원자[{ id, name, ask, note, score, picked, done, rating, value }](값 대비 평판 순)
 *   bid { card, job, ask, note }  지원(다시 하면 바꿈, 0 = 무상) · unbid { card, job }
 *   offer.answer { card, job, agree }  고른 사람이 역제안 받기/거절
 *   job.add { card, title, due? } · job.pick { card, job, account, units? } · job.done { card, job, rating 1~5 } · job.close { card, job }  만든 사람
 *   policy { card, on?, share?, rates?, payout? } → { policy }  만든 사람만. 현금 지급은 MOLE_CASH_PAYOUT=1일 때만(CASH_OFF)
 *   grant { card, to, units, reason } → { ok }               만든 사람만, 멤버에게, 1~100(받는 사람에게 알림)
 *   revenue { card }              → { source(이은 결제 가게)|null, months[{ month, won, count, refunds }](이번 달부터 6달), tenants[{ id, name }](내가 관리자인 가게) }
 *   revenue.link { card, tenant } 내가 관리자인 가게를 잇는다 — 그 가게의 회원 결제(포트원·Stripe)·앱 안 결제(RevenueCat) 매출이 달마다 쌓이고 환불은 빠진다
 *                                 (lib/ideas/moleRevenue.ts). 다른 프로젝트에 이어진 가게면 TENANT_LINKED · revenue.unlink { card }
 *   settle { card, month, revenue? } → { settlement }         만든 사람만, 그달 한 번(ALREADY_SETTLED), 크레딧 지급이면 바로 지갑에(멤버에게 알림)
 *                                 revenue를 비우면 그달 자동 매출, 넣으면 그 값(직접 고침)
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const statusOf = (error: string) => (error === "NOT_FOUND" ? 404 : error === "NOT_TEAM_MEMBER" || error === "NOT_CREATOR" || error === "CASH_OFF" ? 403 : error === "ALREADY_SETTLED" || error === "TENANT_LINKED" ? 409 : 400);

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
    const events = state.events.filter((e) => e.account === account).map(({ ref, kind, units, text, at, claim }) => ({ ref, kind, units, text, at, claim }));
    return jsonWithCors(request, { name: names.get(account) ?? "알 수 없음", units: state.holdings[account] ?? 0, events, closed: lastClosed(state.settlements) });
  }

  if (action === "claim" || action === "claim.agree") {
    const state = await moleState(card.id);
    const ref = str(body.ref);
    const event = state.events.find((e) => e.ref === ref && e.account === me);
    if (!event) return fail("NOT_FOUND");
    const current = state.claims.find((c) => c.ref === ref && c.account === me);
    const made =
      action === "claim"
        ? makeClaim({ ref, account: me, ask: body.ask, eventAt: current?.at ? Math.min(event.at, current.at) : event.at, closed: lastClosed(state.settlements), current, now })
        : current
          ? agreeCounter(current, body.agree === true, now)
          : ({ ok: false, error: "NOT_FOUND" } as const);
    if (!made.ok) return fail(made.error);
    await saveClaim(card.id, made.value);
    if (made.value.status === "accepted" && (made.value.final ?? 0) > 0) await noteHolder(me, card.id, now);
    if (made.value.status === "pending" && card.creator !== me) {
      const name = (await namesOf([me])).get(me) ?? "누군가";
      notifyLater([card.creator], { body: `${card.title} · ${name}님이 ${moleLabel(made.value.ask)} 요청 · ${event.text.slice(0, 40)}`, tag: `mole-claim-${card.id}` });
    }
    return jsonWithCors(request, { ok: true });
  }

  if (action === "jobs") {
    const jobs = await listJobs(card.id);
    const ids = [...new Set(jobs.flatMap((j) => [...j.bids.map((b) => b.account), ...(j.pick ? [j.pick.account] : [])]))];
    const names = await namesOf(ids);
    // 만든 사람만 지원자 비교(평판·기여 점수). 지원자 수가 많지 않아(일마다 30명) 그때 센다.
    const bidders = owner ? [...new Set(jobs.filter((j) => j.status === "open" || j.status === "offered").flatMap((j) => j.bids.map((b) => b.account)))] : [];
    const facts = new Map(
      await Promise.all(
        bidders.map(async (id) => {
          const [rep, record] = await Promise.all([readReputation(id), readRecord(id, now)]);
          return [id, { rep, score: contributionScore(record.totals) + rep.done * 2 }] as const;
        }),
      ),
    );
    const view = (j: MoleJob) => {
      const mine = j.bids.find((b) => b.account === me);
      const list = owner
        ? j.bids
            .map((b) => {
              const f = facts.get(b.account);
              const rep = f?.rep ?? { picked: 0, done: 0, ratingSum: 0, rated: 0 };
              return {
                id: b.account,
                name: names.get(b.account) ?? "알 수 없음",
                ask: b.ask,
                note: b.note,
                score: f?.score ?? 0,
                picked: rep.picked,
                done: rep.done,
                rating: rep.rated > 0 ? Math.round((rep.ratingSum / rep.rated) * 10) / 10 : null,
                value: bidValue(b.ask, rep, f?.score ?? 0),
              };
            })
            .sort((a, b) => b.value - a.value)
        : undefined;
      return {
        id: j.id,
        title: j.title,
        due: j.due,
        status: j.status,
        at: j.at,
        pick: j.pick ? { id: j.pick.account, name: names.get(j.pick.account) ?? "알 수 없음", units: j.pick.units } : undefined,
        rating: owner || j.pick?.account === me ? j.rating : undefined,
        bids: j.bids.length,
        mine: mine ? { ask: mine.ask, note: mine.note } : undefined,
        list,
      };
    };
    return jsonWithCors(request, { owner, jobs: jobs.filter((j) => j.status !== "closed" || owner).map(view) });
  }

  const job = action === "bid" || action === "unbid" || action === "offer.answer" || action.startsWith("job.") ? (await listJobs(card.id)).find((j) => j.id === str(body.job)) : undefined;

  if (action === "bid" || action === "unbid" || action === "offer.answer") {
    if (!job) return fail("NOT_FOUND");
    const next =
      action === "bid"
        ? placeBid(job, me, body, now)
        : action === "offer.answer"
          ? answerOffer(job, me, body.agree === true)
          : job.status === "open"
            ? ({ ok: true, value: { ...job, bids: job.bids.filter((b) => b.account !== me) } } as const)
            : ({ ok: false, error: "JOB_CLOSED" } as const);
    if (!next.ok) return fail(next.error);
    await saveJob(card.id, next.value);
    // 구경하던 사람이 입찰에 지원하면 상태창의 "참여"로 센다.
    if (action === "bid" && !members.includes(me)) await markSeen(card.id, me, "helper", true, now);
    if (action === "offer.answer" && next.value.status === "assigned") await bumpReputation(me, { picked: 1 });
    if (action === "bid" && !job.bids.some((b) => b.account === me)) {
      const name = (await namesOf([me])).get(me) ?? "누군가";
      const ask = next.value.bids.find((b) => b.account === me)!.ask;
      notifyLater([card.creator], { body: `${card.title} · ${job.title} · ${name}님 지원 · ${ask ? moleLabel(ask) : "무상"}`, tag: `mole-bid-${job.id}` });
    }
    return jsonWithCors(request, { ok: true });
  }

  if (!members.includes(me) && !owner) return fail("NOT_TEAM_MEMBER");

  if (action === "card") {
    const state = await moleState(card.id);
    const ids = [...new Set([...members, ...Object.keys(state.holdings)])];
    const names = await namesOf(ids);
    const people = ids
      .map((id) => ({ id, name: names.get(id) ?? "알 수 없음", units: state.holdings[id] ?? 0, pending: state.pending[id] ?? 0 }))
      .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name));
    // 조건: 만든 사람은 기다리는 것 전부, 기여자는 자기 것.
    const events = new Map(state.events.map((e) => [`${e.ref}|${e.account}`, e]));
    const claims = state.claims
      .filter((c) => (owner ? c.status === "pending" : c.account === me && (c.status === "pending" || c.status === "countered")))
      .map((c) => ({ ...c, name: names.get(c.account) ?? "알 수 없음", text: events.get(`${c.ref}|${c.account}`)?.text ?? "" }));
    return jsonWithCors(request, {
      policy: state.policy,
      owner,
      claims,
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

  if (action === "claim.answer") {
    const state = await moleState(card.id);
    const target = state.claims.find((c) => c.ref === str(body.ref) && c.account === str(body.account));
    if (!target) return fail("NOT_FOUND");
    const answer = body.answer === "accept" || body.answer === "reject" || body.answer === "counter" ? body.answer : null;
    if (!answer) return fail("BAD_POLICY");
    const made = answerClaim(target, answer, body.counter, now);
    if (!made.ok) return fail(made.error);
    await saveClaim(card.id, made.value);
    if (made.value.status === "accepted") await noteHolder(target.account, card.id, now);
    const word = answer === "accept" ? `${moleLabel(target.ask)} 수락` : answer === "reject" ? "요청 거절" : `${moleLabel(made.value.counter ?? 0)} 역제안`;
    notifyLater([target.account], { body: `${card.title} · ${word}`, tag: `mole-claim-${card.id}` });
    return jsonWithCors(request, { ok: true });
  }

  if (action === "job.add") {
    const input = cleanJob(body);
    if (!input.ok) return fail(input.error);
    const jobs = await listJobs(card.id);
    if (jobs.filter((j) => j.status === "open").length >= 20) return fail("JOBS_FULL");
    await saveJob(card.id, { id: newJobId(), ...input.value, by: me, at: now, status: "open", bids: [] });
    return jsonWithCors(request, { ok: true });
  }

  if (action === "job.pick" || action === "job.done" || action === "job.close") {
    if (!job) return fail("NOT_FOUND");
    const next =
      action === "job.pick"
        ? pickBid(job, str(body.account), body.units)
        : action === "job.done"
          ? finishJob(job, body.rating, now)
          : job.status === "done"
            ? ({ ok: false, error: "JOB_CLOSED" } as const)
            : ({ ok: true, value: { ...job, status: "closed" as const } } as const);
    if (!next.ok) return fail(next.error);
    await saveJob(card.id, next.value);
    const who = next.value.pick?.account;
    if (action === "job.pick" && who) {
      if (next.value.status === "assigned") await bumpReputation(who, { picked: 1 });
      const units = next.value.pick!.units;
      notifyLater([who], { body: `${card.title} · ${job.title} · ${next.value.status === "assigned" ? "맡게 됐어요" : `${units ? moleLabel(units) : "무상"} 역제안`}`, tag: `mole-job-${job.id}` });
    }
    if (action === "job.done" && who) {
      await bumpReputation(who, { done: 1, ratingSum: next.value.rating ?? 0, rated: 1 });
      if (next.value.pick!.units > 0) await noteHolder(who, card.id, now);
      notifyLater([who], { body: `${card.title} · ${job.title} 끝 · ${next.value.pick!.units ? moleLabel(next.value.pick!.units) : "무상"}`, tag: `mole-job-${job.id}` });
    }
    return jsonWithCors(request, { ok: true });
  }

  if (action === "revenue") {
    const owned = (await listTenants(200)).filter((t) => isTenantOwner(t, me)).map((t) => ({ id: t.id, name: t.brand.name || t.id }));
    return jsonWithCors(request, { source: await readSource(card.id), months: await recentRevenue(card.id, now), tenants: owned });
  }
  if (action === "revenue.link") {
    const tenantId = str(body.tenant);
    if (!isTenantOwner(await readTenant(tenantId), me)) return fail("NOT_TENANT_OWNER");
    const linked = await linkSource(card.id, tenantId, me, now);
    if (!linked.ok) return fail(linked.error);
    return jsonWithCors(request, { source: await readSource(card.id) });
  }
  if (action === "revenue.unlink") {
    await unlinkSource(card.id);
    return jsonWithCors(request, { source: null });
  }

  if (action === "settle") {
    const month = cleanMonth(body.month);
    if (!month) return fail("BAD_MONTH");
    const typed = typeof body.revenue === "number" ? String(body.revenue) : str(body.revenue).replace(/[,\s원]/g, "");
    const revenue = typed === "" ? (await readRevenue(card.id, month)).won : Number(typed);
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
