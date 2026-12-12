import { NextRequest } from "next/server";
import { payKeysStatus, removePayKeys, savePayKeys, saveStripeKeys } from "@community/core/server/memberPay.ts";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { isOpsRequest, opsConfigured } from "@community/core/server/opsAuth.ts";
import { findAccountId } from "@community/core/server/accountStore.ts";
import { liftBan, setBan } from "@community/core/server/banStore.ts";
import { isTenantId, runWithTenant } from "@community/core/server/tenant.ts";
import { createTenant, listTenantMembers, listTenants, readTenant, updateTenant } from "@community/core/server/tenantStore.ts";
import { billingConfigured, publicBilling, readBilling, setMonthlyPrice } from "@community/core/server/billing.ts";
import { readUsage } from "@community/core/server/usageStore.ts";
import { applyVault, keyStates, noteKeyCheck, removeVaultKey, saveVaultKey, vaultReady } from "@community/core/server/keyVault.ts";
import { checkKey, checkRecord } from "@community/core/server/keyCheck.ts";
import { cancelDeposit, confirmDeposit, dismissStray, openDeposits, strayDeposits } from "@community/core/server/depositStore.ts";
import { MODULE_DEFAULTS, MODULES } from "@/lib/modules";
import { ALL_KEYS } from "@/lib/keys/registry";
import { modulesInUse, sheetRows } from "@/lib/keys/sheet";
import { TEMPLATES, findTemplate } from "@/lib/templates";
import { isIndustry } from "@/lib/industry";
import { personRows, reportViews, untilFrom } from "@/lib/server/manage";
import { publicConfigOf } from "@/lib/server/tenantConfig";

export const dynamic = "force-dynamic";

/**
 * 운영자(서비스 주인) — 헤더 `x-ops-key` = 환경 변수 `OPS_KEY`. 화면은 /ops.
 * 가게를 가리지 않는다(withTenant로 감싸지 않음) — 가게는 각 동작의 `tenant`/`id`로 고른다.
 *
 *   modules                                  → { modules: ModuleDef[] }
 *   tenants                                  → { tenants: (TenantRecord & { resolved, members })[] }
 *   templates                                → { templates }   업종 템플릿(lib/templates.ts)
 *   create { id, template?, brand?, modules?, owners? } → { tenant }   템플릿 위에 brand·modules를 덮음. owners: 계정 id·아이디·이메일
 *   update { id, brand?, modules?, owners?, disabled?, kind?, demo?, categories? } → { tenant }   kind = 업종(lib/industry.ts), demo = 데모 가게(가상 데이터 띠·AI 사용자), categories = 아이디어 프로젝트 분류 칩(기본 끔)
 *   reports { tenant }                       → { reports }     그 가게 신고(새것부터)
 *   members { tenant }                       → { members }
 *   find { q }                               → { person | null }
 *   ban { target, days | "forever", note } / unban { target }   서비스 전체 정지
 *   price { id, monthlyPrice }               → { billing }     가게 월 요금(원). 다음 결제부터
 *   payKeys / payKeys.save { id, storeId, channelKey, secret? } / payKeys.saveStripe { id, secret?, webhookSecret?, currency } / payKeys.remove { id }
 *                             회원 결제용 가게 PG 키 — 포트원 또는 Stripe 하나(비밀 키는 있는지만)
 *   usage { tenant }                         → { usage }       최근 3달 칸별 사용량·활동 회원
 *   keys                                     → { keys: KeyRow[], vaultReady }   키 시트(lib/keys/sheet.ts) — 값은 안 실음
 *   keys.save { name, value }                → 형식 검사 → 실제 확인(있으면) → 금고에 암호화 저장(core/server/keyVault.ts)
 *   keys.check { name }                      → 지금 쓰는 값(환경 변수 또는 금고)으로 다시 확인
 *   keys.remove { name }                     → 금고에서 지움(환경 변수는 못 지움)
 *
 *   deposits                                 → { open, stray, account, hook }   무통장입금 충전(core/server/depositStore.ts): 열린 신청·안 맞은 입금·통장 설정·자동 확인 켜짐
 *   deposits.confirm { id }                  → 입금 확인 → 그 가게 지갑에 크레딧(한 번만, 기한 지난 신청도 됨)
 *   deposits.cancel { id }                   → 신청 취소
 *   deposits.dismiss { at, raw }             → 안 맞은 입금 한 줄 지우기
 */
async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400, extra: Record<string, unknown> = {}) =>
  jsonWithCors(request, { error, ...extra }, { status });

/** 관리자로 적힌 값(계정 id·아이디·이메일) → 계정 id. 못 찾은 것은 따로. */
async function ownerIds(input: unknown): Promise<{ ids: string[]; missing: string[] }> {
  const list = Array.isArray(input) ? input.filter((v): v is string => typeof v === "string" && v.trim() !== "").slice(0, 20) : [];
  const ids: string[] = [];
  const missing: string[] = [];
  for (const query of list) {
    const id = await findAccountId(query);
    if (id) ids.push(id);
    else missing.push(query);
  }
  return { ids, missing };
}

function moduleFlags(input: unknown): Record<string, boolean> | undefined {
  if (!input || typeof input !== "object") return undefined;
  const flags: Record<string, boolean> = {};
  for (const def of MODULES) {
    const value = (input as Record<string, unknown>)[def.id];
    if (typeof value === "boolean") flags[def.id] = value;
  }
  return flags;
}

async function POST(request: NextRequest) {
  if (!opsConfigured()) return bad(request, "OPS_DISABLED", 503);
  if (!isOpsRequest(request)) return bad(request, "NOT_OPS", 401);
  await applyVault();
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const action = typeof body.action === "string" ? body.action : "";

  if (action === "modules") return jsonWithCors(request, { modules: MODULES });
  if (action === "templates") return jsonWithCors(request, { templates: TEMPLATES });

  if (action === "tenants") {
    const tenants = await listTenants();
    const rows = await Promise.all(
      tenants.map(async (tenant) => ({
        ...tenant,
        resolved: publicConfigOf(tenant.id, tenant).modules,
        members: (await listTenantMembers(tenant.id, 1000)).length,
        billing: publicBilling(await readBilling(tenant.id)),
      })),
    );
    return jsonWithCors(request, { tenants: rows, billingReady: billingConfigured() });
  }

  if (action === "create") {
    if (typeof body.id !== "string") return bad(request, "BAD_ID");
    const owners = await ownerIds(body.owners);
    if (owners.missing.length) return bad(request, "OWNER_NOT_FOUND", 404, { missing: owners.missing });
    const template = findTemplate(body.template);
    const brandIn = body.brand && typeof body.brand === "object" ? (body.brand as Record<string, unknown>) : {};
    // 비운 칸은 템플릿 값으로(빈 이름이 템플릿 이름을 지우지 않게).
    const brand = { ...(template?.brand ?? {}), ...Object.fromEntries(Object.entries(brandIn).filter(([, v]) => v !== "" && v !== undefined)) };
    const made = await createTenant({
      id: body.id,
      brand,
      modules: { ...(template?.modules ?? {}), ...(moduleFlags(body.modules) ?? {}) },
      // 업종 = 고른 템플릿(앱 탭·말·관리자 탭이 이걸 따른다, lib/industry.ts).
      settings: template ? { ...template.settings, app: { kind: template.id } } : undefined,
      owners: owners.ids,
    });
    if (!made.ok) return bad(request, made.error, made.error === "TAKEN" ? 409 : 400);
    return jsonWithCors(request, { tenant: made.tenant });
  }

  if (action === "update") {
    if (!isTenantId(body.id)) return bad(request, "BAD_ID");
    let owners: string[] | undefined;
    if (body.owners !== undefined) {
      const found = await ownerIds(body.owners);
      if (found.missing.length) return bad(request, "OWNER_NOT_FOUND", 404, { missing: found.missing });
      owners = found.ids;
    }
    if (body.kind !== undefined && !isIndustry(body.kind)) return bad(request, "BAD_KIND");
    const demo = typeof body.demo === "boolean" ? body.demo : undefined;
    const categories = typeof body.categories === "boolean" ? body.categories : undefined;
    const current = body.kind !== undefined || demo !== undefined || categories !== undefined ? await readTenant(body.id) : null;
    const app = { ...(current?.settings.app ?? {}), ...(isIndustry(body.kind) ? { kind: body.kind } : {}), ...(demo !== undefined ? { demo } : {}) };
    const ideas = { ...(current?.settings.ideas ?? {}), ...(categories !== undefined ? { categories } : {}) };
    const tenant = await updateTenant(body.id, {
      ...(isIndustry(body.kind) || demo !== undefined || categories !== undefined ? { settings: { app, ...(categories !== undefined ? { ideas } : {}) } } : {}),
      brand: body.brand,
      modules: moduleFlags(body.modules),
      owners,
      disabled: typeof body.disabled === "boolean" ? body.disabled : undefined,
    });
    return tenant ? jsonWithCors(request, { tenant }) : bad(request, "NOT_FOUND", 404);
  }

  if (action === "reports" || action === "members") {
    const tenant = body.tenant;
    if (!isTenantId(tenant)) return bad(request, "BAD_TENANT");
    if (tenant !== "main" && !(await readTenant(tenant))) return bad(request, "NOT_FOUND", 404);
    if (action === "reports") return jsonWithCors(request, { reports: await runWithTenant(tenant, () => reportViews()) });
    const members = await listTenantMembers(tenant);
    const people = await runWithTenant(tenant, () => personRows(members.map((m) => m.id)));
    return jsonWithCors(request, { members: people.map((person, i) => ({ ...person, lastSeen: members[i].lastSeen })) });
  }

  if (action === "price") {
    if (!isTenantId(body.id) || !(await readTenant(body.id))) return bad(request, "NOT_FOUND", 404);
    const price = Number(body.monthlyPrice);
    if (!Number.isFinite(price) || price < 0 || price > 10_000_000) return bad(request, "BAD_PRICE");
    return jsonWithCors(request, { billing: publicBilling(await setMonthlyPrice(body.id, price)) });
  }

  // 회원 결제용 가게 PG 키(core/server/memberPay.ts). 비밀 키는 암호화해 두고 응답에 안 실음.
  if (action === "payKeys" || action === "payKeys.save" || action === "payKeys.saveStripe" || action === "payKeys.remove") {
    if (!isTenantId(body.id) || !(await readTenant(body.id))) return bad(request, "NOT_FOUND", 404);
    if (action === "payKeys.save") {
      const saved = await savePayKeys(body.id, { storeId: body.storeId, channelKey: body.channelKey, secret: body.secret });
      if (!saved.ok) return bad(request, saved.error, saved.error === "PAY_KEYS_SECRET_MISSING" ? 503 : 400);
    }
    if (action === "payKeys.saveStripe") {
      const saved = await saveStripeKeys(body.id, { secret: body.secret, webhookSecret: body.webhookSecret, currency: body.currency });
      if (!saved.ok) return bad(request, saved.error, saved.error === "PAY_KEYS_SECRET_MISSING" ? 503 : 400);
    }
    if (action === "payKeys.remove") await removePayKeys(body.id);
    return jsonWithCors(request, { keys: await payKeysStatus(body.id) });
  }

  // 무통장입금 충전. 돈은 서비스 주인 통장 하나로 들어오므로 가게를 가리지 않는다.
  if (action.startsWith("deposits")) {
    if (action === "deposits.confirm") {
      const done = await confirmDeposit(String(body.id ?? ""), "ops");
      if (!done.ok) return bad(request, done.error, done.error === "NOT_FOUND" ? 404 : 409);
    } else if (action === "deposits.cancel") {
      if (!(await cancelDeposit(String(body.id ?? "")))) return bad(request, "NOT_FOUND", 404);
    } else if (action === "deposits.dismiss") {
      await dismissStray(Number(body.at), String(body.raw ?? ""));
    } else if (action !== "deposits") return bad(request, "Unknown action");
    const [open, stray] = await Promise.all([openDeposits(), strayDeposits()]);
    return jsonWithCors(request, {
      open,
      stray,
      account: process.env.DEPOSIT_ACCOUNT?.trim() ?? "",
      hook: Boolean(process.env.DEPOSIT_HOOK_KEY?.trim()),
    });
  }

  // 키 시트. 값은 응답·로그에 싣지 않는다.
  if (action === "keys" || action === "keys.save" || action === "keys.check" || action === "keys.remove") {
    if (action !== "keys") {
      const spec = ALL_KEYS.find((key) => key.name === body.name);
      if (!spec) return bad(request, "UNKNOWN_KEY", 404);
      if (action === "keys.save") {
        if (spec.storeIn !== "vault") return bad(request, "ENV_ONLY");
        const value = typeof body.value === "string" ? body.value : "";
        const outcome = await checkKey(spec, value);
        // 형식이 틀리거나 서비스가 키를 거절하면 넣지 않는다. 서비스에 닿지 못한 것은 넣되 "확인 못 함"으로 남긴다.
        if (!outcome.ok && outcome.error === "BAD_FORMAT") return bad(request, "BAD_FORMAT", 400, { format: spec.format });
        if (!outcome.ok && outcome.error === "REJECTED") return bad(request, "KEY_REJECTED");
        const saved = await saveVaultKey(spec.name, value, checkRecord(outcome));
        if (!saved.ok) return bad(request, saved.error, saved.error === "KEYS_SECRET_MISSING" ? 503 : 400);
      }
      if (action === "keys.check") {
        const value = process.env[spec.name] ?? "";
        if (!value.trim()) return bad(request, "KEY_MISSING", 404);
        const record = checkRecord(await checkKey(spec, value));
        if (record) await noteKeyCheck(spec.name, record);
      }
      if (action === "keys.remove") await removeVaultKey(spec.name);
    }
    const tenants = await listTenants();
    const on = modulesInUse(MODULE_DEFAULTS, tenants.map((tenant) => publicConfigOf(tenant.id, tenant).modules));
    const states = await keyStates(ALL_KEYS.map((key) => key.name));
    return jsonWithCors(request, { keys: sheetRows(ALL_KEYS, MODULES, on, states, vaultReady()), vaultReady: vaultReady() });
  }

  if (action === "usage") {
    if (!isTenantId(body.tenant)) return bad(request, "BAD_TENANT");
    return jsonWithCors(request, { usage: await readUsage(body.tenant) });
  }

  if (action === "find") {
    const id = typeof body.q === "string" ? await findAccountId(body.q) : null;
    return jsonWithCors(request, { person: id ? (await personRows([id]))[0] : null });
  }

  if (action === "ban" || action === "unban") {
    const id = typeof body.target === "string" ? await findAccountId(body.target) : null;
    if (!id) return bad(request, "NOT_FOUND", 404);
    if (action === "unban") {
      await liftBan(id);
      return jsonWithCors(request, { ok: true });
    }
    const until = untilFrom(body.days);
    if (until === undefined) return bad(request, "BAD_DAYS");
    const ban = await setBan(id, until, typeof body.note === "string" ? body.note : "");
    return jsonWithCors(request, { ban });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export { OPTIONS, POST };
