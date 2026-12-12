import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { currentTenant, DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCards, readSkill } from "@/lib/server/ideasStore";
import { labelAgents } from "@/lib/server/agents";
import { notifyLater } from "@/lib/server/notify";
import { appPath } from "@/lib/install";
import { cleanContact, cleanSettings } from "@/lib/ideas/portfolio";
import { holderCards, molesOf, readReputation } from "@/lib/server/moleStore";
import { contributionScore } from "@/lib/ideas/mole";
import { accountOfHandle, handleOf, noteVisit, readContacts, readRecord, readSettings, readVisits, sendContact, writeSettings } from "@/lib/server/portfolioStore";

/**
 * 포트폴리오 API — POST /api/ideas/profile { action, … }. 가게 회원(로그인). 규칙 lib/ideas/portfolio.ts, 저장 lib/server/portfolioStore.ts.
 *
 *   resolve { handle }            → { account }  @아이디 → 계정(앱 ?profile=@아이디, 옛 주소 이름도)
 *   view { account }              → { head{ name, skills, own, handle, web, contact }, record{ rows, totals }, moles{ score, total, projects, others[{ id, title }](멤버가 아닌데 mole이 있는 카드), cards{ <카드>: { units, lastWon, lastMonth, paidWon, unitCredits } } } }
 *                                   moles = mole(기여 지분)을 켠 프로젝트만. 수·1 mole 값(unitCredits, 프로젝트끼리 비교)·기여 점수(score, 돈과 무관한 서비스 전체 점수)는 누구에게나, 내 금액(lastWon·paidWon)은 주인에게만(남에게는 0·"").
 *                                   남의 프로필이면 방문으로 남기고(하루 한 번) 주인에게 알림
 *   mine                          → { settings, visits[{ id, name, at }], web7, contacts[{ id, from, name, text, reach, at }] }
 *   settings { web?, contact? }   → { settings }  공개 주소는 계정의 @아이디 — @아이디가 없으면 웹 공개는 꺼진 채
 *   contact { account, text, reach } 연락하기 — 주인만 보는 글, 알림(하루 3번)
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const statusOf = (error: string) => (error === "NOT_FOUND" ? 404 : error === "HANDLE_TAKEN" ? 409 : error === "CONTACT_LIMIT" ? 429 : error === "CONTACT_OFF" ? 403 : 400);

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i] ? rows[i]!.profile.nickname || rows[i]!.username || "알 수 없음" : ""])));
}

/** 알림을 누르면 앱에서 그 프로필이 열리는 주소. */
function profileUrl(account: string): string {
  const tenant = currentTenant();
  const base = appPath(tenant === DEFAULT_TENANT ? null : tenant);
  return `${base}${base.includes("?") ? "&" : "?"}profile=${encodeURIComponent(account)}`;
}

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

  if (action === "resolve") {
    const account = await accountOfHandle(str(body.handle).trim().toLowerCase().replace(/^@/, ""));
    return account ? jsonWithCors(request, { account }) : fail("NOT_FOUND");
  }

  if (action === "view") {
    const account = str(body.account);
    const names = await namesOf([account, me]);
    const name = names.get(account);
    if (!name) return fail("NOT_FOUND");
    const own = account === me;
    const [skill, settings, record, handle] = await Promise.all([readSkill(account), readSettings(account), readRecord(account, now), handleOf(account)]);
    if (!own && (await noteVisit(account, me, now))) {
      notifyLater([account], { body: `${names.get(me) || "누군가"}님이 내 프로필을 봤어요`, tag: `profile-visit-${account}`, url: profileUrl(account) });
    }
    // 멤버인 카드 + 멤버에서 빠졌어도 mole을 받은 카드(떠나도 남음).
    const inRows = new Set(record.rows.map((r) => r.id));
    const [holder, rep] = await Promise.all([holderCards(account), readReputation(account)]);
    const outside = holder.filter((id) => !inRows.has(id));
    const held = await molesOf(account, [...inRows, ...outside]);
    const titles = new Map((await readCards(outside)).filter((c): c is NonNullable<typeof c> => Boolean(c)).map((c) => [c.id, c.title]));
    const cards = Object.fromEntries([...held].map(([card, m]) => [card, own ? m : { ...m, lastWon: 0, lastMonth: "", paidWon: 0 }]));
    const others = outside.filter((id) => held.get(id) && titles.has(id)).map((id) => ({ id, title: titles.get(id)! }));
    const moles = { others, score: contributionScore(record.totals) + rep.done * 2, total: [...held.values()].reduce((n, m) => n + m.units, 0), projects: [...held.values()].filter((m) => m.units > 0).length, cards };
    return jsonWithCors(request, {
      head: { name, skills: skill?.tags ?? [], own, handle, web: settings.web && !!handle, contact: settings.contact },
      record,
      moles,
    });
  }

  if (action === "mine") {
    const [settings, { visits, web7 }, contacts] = await Promise.all([readSettings(me), readVisits(me, now), readContacts(me)]);
    const names = await namesOf([...visits.map((v) => v.who), ...contacts.map((c) => c.from)]);
    return jsonWithCors(request, {
      settings,
      visits: visits.map((v) => ({ id: v.who, name: names.get(v.who) || "알 수 없음", at: v.at })),
      web7,
      contacts: contacts.map((c) => ({ ...c, name: names.get(c.from) || "알 수 없음" })),
    });
  }

  if (action === "settings") {
    const [current, handle] = await Promise.all([readSettings(me), handleOf(me)]);
    const settings = await writeSettings(me, cleanSettings(body, current, !!handle));
    return jsonWithCors(request, { settings: { ...settings, handle } });
  }

  if (action === "contact") {
    const account = str(body.account);
    if (!(await namesOf([account])).get(account)) return fail("NOT_FOUND");
    const input = cleanContact(body);
    if (!input.ok) return fail(input.error);
    const sent = await sendContact(account, me, input.value, now);
    if (!sent.ok) return fail(sent.error);
    const from = (await namesOf([me])).get(me) || "누군가";
    notifyLater([account], { body: `${from}님의 연락 · ${input.value.text.slice(0, 60)}`, tag: `profile-contact-${sent.value.id}`, url: profileUrl(account) });
    return jsonWithCors(request, { ok: true });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
