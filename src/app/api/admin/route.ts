import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { findAccountId } from "@community/core/server/accountStore.ts";
import { liftTenantBan, setTenantBan } from "@community/core/server/banStore.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { listTenantMembers, readTenant, setTenantIcon, updateTenant } from "@community/core/server/tenantStore.ts";
import { billingConfigured, cancelBilling, publicBilling, readBilling, registerCard } from "@community/core/server/billing.ts";
import { readUsage } from "@community/core/server/usageStore.ts";
import { BROADCAST_PER_DAY, logBroadcast, notifyAccounts, pushReady, readBroadcasts, takeBroadcastSlot } from "@community/core/server/pushStore.ts";
import { DEFAULT_TENANT } from "@community/core/server/tenant.ts";
import { isStaffRole, readStaff, removeStaff, setStaff, tenantRole } from "@community/core/server/staffStore.ts";
import { can, type Area } from "@/lib/roles";
import { appPath, iconPath } from "@/lib/install";
import { MODULES } from "@/lib/modules";
import { personRows, reportViews, untilFrom } from "@/lib/server/manage";
import { publicConfigOf } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";
// 알림 직접 보내기(push.send)는 회원이 많으면 오래 걸린다.
export const maxDuration = 60;

/**
 * 가게 관리자 화면 — 로그인 + 그 가게 관리자(owners) 또는 직원(매니저·강사·코치). 화면은 /admin?t=<가게>.
 * 동작마다 역할로 거른다(src/lib/roles.ts, 안 되면 403 NOT_ALLOWED). 기본 가게(main)는 관리자가 없다(운영자 화면에서만).
 *
 *   me                          → { tenant, config, modules, role }   config = 화면에 입혀지는 값, modules = 모듈 이름표, role = 내 역할
 *   staff                       → { staff }                       직원(이름·아이디·역할) — 관리자만
 *   staff.set { target, role }  → { staff }                       아이디·이메일로 매니저(manager)·강사·코치(staff) 정하기/바꾸기 — 관리자만
 *   staff.remove { target }     → { staff }
 *   brand { brand }             → { tenant }                      이름·설명·첫 화면 문구·상단 막대 색·색 토큰
 *   icon { icon | null }        → { tenant }                      홈 화면 아이콘(png·jpeg·webp data URL, 화면에서 512px로 줄임). null이면 지움 → 기본 아이콘
 *   members                     → { members }                     이 가게를 쓴 사람(최근 순), 정지 여부
 *   reports                     → { reports }                     이 가게 신고(새것부터)
 *   suspend { target, days | "forever", note } / unsuspend { target }   이 가게에서만 정지
 *
 *   usage                       → { usage }                       최근 3달 사용량·활동 회원
 *   billing                     → { billing, ready }              월 요금·상태·카드·다음 결제일·최근 결제
 *   card { billingKey }         → { billing }                     카드 등록·바꾸기(포트원 빌링키). 처음·밀린 상태면 바로 결제
 *   cancel                      → { billing }                     해지(다음 결제부터 안 함)
 *
 *   push                        → { ready, perDay, log }          알림 보내기 준비(서버 키)·하루 횟수·최근 보낸 것
 *   push.send { title?, body }  → { report, log }                 이 가게를 쓴 사람(최근 2,000명) 중 알림을 켠 기기에 보냄. 하루 20번
 *
 * 모듈 켜기·끄기와 월 요금은 운영자만 한다(/api/ops).
 */
const AREA_OF: Record<string, Area> = {
  brand: "brand",
  icon: "brand",
  staff: "staff",
  "staff.set": "staff",
  "staff.remove": "staff",
  members: "members",
  suspend: "suspend",
  unsuspend: "suspend",
  reports: "reports",
  usage: "usage",
  billing: "billing",
  card: "billing",
  cancel: "billing",
  push: "push",
  "push.send": "push",
};

async function staffView() {
  const rows = await readStaff();
  const people = await personRows(rows.map((row) => row.id));
  return rows.map((row, i) => ({ id: row.id, role: row.role, at: row.at, nickname: people[i].nickname, username: people[i].username }));
}

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const id = currentTenant();
  const tenant = await readTenant(id);
  const role = await tenantRole(tenant, auth.accountId);
  if (!tenant || !role) return bad(request, "NOT_OWNER", 403);
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "me") {
    return jsonWithCors(request, { tenant, config: publicConfigOf(id, tenant), modules: MODULES, role });
  }

  const area = AREA_OF[action];
  if (!area) return bad(request, "UNKNOWN_ACTION");
  if (!can(role, area)) return bad(request, "NOT_ALLOWED", 403);

  if (action === "staff") return jsonWithCors(request, { staff: await staffView() });
  if (action === "staff.set" || action === "staff.remove") {
    const target = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!target) return bad(request, "NOT_FOUND", 404);
    if (tenant.owners.includes(target)) return bad(request, "IS_OWNER", 409);
    if (action === "staff.remove") await removeStaff(target);
    else if (isStaffRole(body.role)) await setStaff(target, body.role, auth.accountId);
    else return bad(request, "BAD_ROLE");
    return jsonWithCors(request, { staff: await staffView() });
  }

  if (action === "brand") {
    const next = await updateTenant(id, { brand: body.brand });
    return next ? jsonWithCors(request, { tenant: next }) : bad(request, "NOT_FOUND", 404);
  }

  if (action === "icon") {
    const result = await setTenantIcon(id, body.icon === null ? null : typeof body.icon === "string" ? body.icon : "");
    if (result.ok) return jsonWithCors(request, { tenant: result.tenant });
    return bad(request, result.error, result.error === "NOT_FOUND" ? 404 : 400);
  }

  if (action === "members") {
    const members = await listTenantMembers(id);
    const people = await personRows(members.map((m) => m.id));
    return jsonWithCors(request, { members: people.map((person, i) => ({ ...person, lastSeen: members[i].lastSeen })) });
  }

  if (action === "reports") return jsonWithCors(request, { reports: await reportViews() });

  if (action === "usage") return jsonWithCors(request, { usage: await readUsage(id) });

  if (action === "billing") return jsonWithCors(request, { billing: publicBilling(await readBilling(id)), ready: billingConfigured() });

  if (action === "card") {
    if (typeof body.billingKey !== "string") return bad(request, "BAD_BILLING_KEY");
    const result = await registerCard(id, body.billingKey);
    return result.ok ? jsonWithCors(request, { billing: publicBilling(result.billing) }) : bad(request, result.error, result.error === "BILLING_DISABLED" ? 503 : 400);
  }

  if (action === "cancel") return jsonWithCors(request, { billing: publicBilling(await cancelBilling(id)) });

  if (action === "push") {
    return jsonWithCors(request, { ready: pushReady(), perDay: BROADCAST_PER_DAY, log: await readBroadcasts() });
  }

  if (action === "push.send") {
    if (!pushReady()) return bad(request, "PUSH_NOT_READY", 503);
    const text = typeof body.body === "string" ? body.body.trim().slice(0, 200) : "";
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 60) : "";
    if (!text) return bad(request, "NO_TEXT");
    if (!(await takeBroadcastSlot())) return bad(request, "TOO_MANY_TODAY", 429);
    const config = publicConfigOf(id, tenant);
    const shown = id === DEFAULT_TENANT ? null : id;
    const members = await listTenantMembers(id, 2000);
    const report = await notifyAccounts(
      members.map((m) => m.id),
      { title: title || config.name, body: text, url: appPath(shown), icon: iconPath(shown, config.iconAt, 192), tag: `admin-${Date.now()}` },
    );
    await logBroadcast({ at: Date.now(), by: auth.accountId, title: title || config.name, body: text, sent: report.sent, accounts: report.accounts });
    return jsonWithCors(request, { report, log: await readBroadcasts() });
  }

  if (action === "suspend" || action === "unsuspend") {
    const target = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!target) return bad(request, "NOT_FOUND", 404);
    if (tenant.owners.includes(target)) return bad(request, "IS_OWNER", 409);
    if (action === "unsuspend") {
      await liftTenantBan(target);
      return jsonWithCors(request, { ok: true });
    }
    const until = untilFrom(body.days);
    if (until === undefined) return bad(request, "BAD_DAYS");
    return jsonWithCors(request, { ban: await setTenantBan(target, until, typeof body.note === "string" ? body.note : "") });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
