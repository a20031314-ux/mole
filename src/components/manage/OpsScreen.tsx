"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { PAY_CURRENCIES } from "@community/core/money.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import type { TenantBrand, TenantRecord } from "@community/core/server/tenantStore.ts";
import type { ReportView } from "@/lib/server/manage";
import type { TenantTemplate } from "@/lib/templates";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { BillingSummary, BrandForm, MemberList, ReportList, Section, Tabs, UsageTable, type MemberRow, type PublicBilling, type UsageMonth } from "./parts";
import { INDUSTRIES, industryOf, type IndustryId } from "@/lib/industry";
import { KeySheet } from "./KeySheet";

/**
 * 운영자 화면(/ops): 키 시트(켠 모듈에 필요한 키), 가게 만들기·고치기·멈추기, 모듈 켜기, 가게별 회원·신고, 서비스 전체 정지.
 * 운영자 키는 이 탭(sessionStorage)에만 기억한다.
 */
type TenantRow = TenantRecord & { resolved: Record<string, boolean>; members: number; billing: PublicBilling };

const KEY_STORE = "ops-key";

/** 운영자 키 — 이 탭(sessionStorage)에만. 서버 미리 그리기에는 없음(null). */
const keyListeners = new Set<() => void>();
const keyStore = {
  subscribe(listener: () => void) {
    keyListeners.add(listener);
    return () => keyListeners.delete(listener);
  },
  read: () => sessionStorage.getItem(KEY_STORE),
  set(value: string | null) {
    if (value) sessionStorage.setItem(KEY_STORE, value);
    else sessionStorage.removeItem(KEY_STORE);
    for (const listener of keyListeners) listener();
  },
};

async function ops<T>(key: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl("/api/ops"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ops-key": key },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK", 0);
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "UNKNOWN", response.status, data as Record<string, unknown>);
  return data;
}

export function OpsScreen() {
  const key = useSyncExternalStore(keyStore.subscribe, keyStore.read, () => null);
  const [draft, setDraft] = useState("");
  const [tenants, setTenants] = useState<TenantRow[] | null>(null);
  const [modules, setModules] = useState<ModuleDef[]>([]);
  const [templates, setTemplates] = useState<TenantTemplate[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const [version, setVersion] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);
  /** 키 시트가 부르는 운영자 API(키는 이 탭에만). 가게 모듈을 바꾸면(version) 키 목록도 다시 읽게 새로 만든다. */
  const callOps = useCallback(<T,>(body: Record<string, unknown>) => ops<T>(key ?? "", body), [key, version]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!key) return;
    let alive = true;
    Promise.all([
      ops<{ tenants: TenantRow[] }>(key, { action: "tenants" }),
      ops<{ modules: ModuleDef[] }>(key, { action: "modules" }),
      ops<{ templates: TenantTemplate[] }>(key, { action: "templates" }),
    ]).then(
      ([list, defs, temps]) => {
        if (!alive) return;
        setError(null);
        setTenants(list.tenants);
        setModules(defs.modules);
        setTemplates(temps.templates);
      },
      (caught) => {
        if (!alive) return;
        setError(caught);
        if (caught instanceof ApiError && caught.code === "NOT_OPS") keyStore.set(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [key, version]);

  /** 작업 → 목록 다시 읽기. 성공하면 true(실패하면 오류 줄을 띄우고 false — 입력 칸은 그대로 둔다). */
  async function run(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!key) {
    return (
      <main className="mx-auto w-full max-w-md space-y-4 px-5 pt-16">
        <h1 className="font-serif text-[28px]">운영자</h1>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim()) keyStore.set(draft.trim());
          }}
        >
          <Field label="운영자 키">
            <input className={inputClass} type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" />
          </Field>
          <Button className="w-full">들어가기</Button>
        </form>
        <ErrorLine error={error} />
      </main>
    );
  }

  const current = tenants?.find((tenant) => tenant.id === selected) ?? null;

  return (
    <main className="mx-auto w-full max-w-2xl space-y-5 px-5 pb-16 pt-10">
      <header className="flex items-baseline justify-between">
        <h1 className="font-serif text-[28px]">운영자</h1>
        <button
          className="text-[14px] text-muted"
          onClick={() => {
            keyStore.set(null);
            setTenants(null);
          }}
        >
          나가기
        </button>
      </header>
      <ErrorLine error={error} />

      <KeySheet call={callOps} />

      <Section title="가게">
        {tenants === null ? (
          <p className="text-muted">…</p>
        ) : (
          <ul className="divide-y divide-line">
            {[{ id: "main" } as TenantRow, ...tenants].map((tenant) => (
              <li key={tenant.id}>
                <button
                  className={`flex w-full items-center justify-between gap-3 py-2.5 text-left ${tenant.id === selected ? "text-marigold" : ""}`}
                  onClick={() => setSelected(tenant.id === selected ? null : tenant.id)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[15px]">{tenant.brand?.name || tenant.id}</span>
                    <span className="block truncate text-[12px] text-muted">
                      {tenant.id}
                      {tenant.resolved ? ` · ${industryOf(tenant.settings?.app?.kind, tenant.resolved).label}` : ""}
                      {tenant.resolved ? ` · ${modules.filter((m) => tenant.resolved[m.id]).map((m) => m.id).join(", ") || "모듈 없음"}` : ""}
                      {typeof tenant.members === "number" ? ` · ${tenant.members}명` : ""}
                      {tenant.billing?.status === "past_due" ? " · 결제 실패" : ""}
                      {tenant.disabled ? " · 멈춤" : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {selected === "main" && key && <TenantPeople opsKey={key} tenant="main" busy={busy} run={run} />}
      {current && key && <TenantPanel key={current.id + current.updatedAt} opsKey={key} tenant={current} modules={modules} busy={busy} run={run} />}

      <CreateTenant modules={modules} templates={templates} busy={busy} onCreate={(input) => run(() => ops(key, { action: "create", ...input }))} />
    </main>
  );
}

type Run = (work: () => Promise<unknown>) => Promise<unknown>;

function TenantPanel({ opsKey, tenant, modules, busy, run }: { opsKey: string; tenant: TenantRow; modules: ModuleDef[]; busy: boolean; run: Run }) {
  const [tab, setTab] = useState<"settings" | "people" | "money">("settings");
  const [flags, setFlags] = useState<Record<string, boolean>>(tenant.resolved);
  const [owners, setOwners] = useState(tenant.owners.join(", "));
  const kind = industryOf(tenant.settings?.app?.kind, tenant.resolved).id;
  const save = (change: Record<string, unknown>) => run(() => ops(opsKey, { action: "update", id: tenant.id, ...change }));
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/?t=${tenant.id}`;

  return (
    <Section title={tenant.brand.name || tenant.id}>
      <p className="break-all text-[13px] text-muted">
        <a className="text-marigold" href={link}>
          {link}
        </a>
        {" · "}
        <a className="text-marigold" href={`/admin?t=${tenant.id}`}>
          관리자 화면
        </a>
      </p>
      <Tabs
        tabs={[
          { id: "settings", label: "설정" },
          { id: "people", label: "회원·신고" },
          { id: "money", label: "요금·사용량" },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === "money" ? (
        <TenantMoney opsKey={opsKey} tenant={tenant} busy={busy} run={run} />
      ) : tab === "people" ? (
        <TenantPeople opsKey={opsKey} tenant={tenant.id} busy={busy} run={run} />
      ) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-[13px] text-muted">업종</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(INDUSTRIES) as IndustryId[])
                .filter((id) => id !== "default")
                .map((id) => (
                  <Chip key={id} on={kind === id} onClick={() => void save({ kind: id })}>
                    {INDUSTRIES[id].label}
                  </Chip>
                ))}
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-[13px] text-muted">모듈</p>
            <div className="flex flex-wrap gap-2">
              {modules.map((def) => (
                <Chip key={def.id} on={Boolean(flags[def.id])} onClick={() => setFlags({ ...flags, [def.id]: !flags[def.id] })}>
                  {def.label}
                </Chip>
              ))}
            </div>
            <Button tone="quiet" className="h-10" disabled={busy} onClick={() => save({ modules: flags })}>
              모듈 저장
            </Button>
          </div>
          <div className="space-y-2">
            <Field label="관리자">
              <input className={inputClass} value={owners} placeholder="아이디, 이메일" onChange={(e) => setOwners(e.target.value)} />
            </Field>
            <Button tone="quiet" className="h-10" disabled={busy} onClick={() => save({ owners: owners.split(",").map((v) => v.trim()).filter(Boolean) })}>
              관리자 저장
            </Button>
          </div>
          <BrandForm brand={tenant.brand} busy={busy} onSave={(brand: TenantBrand) => save({ brand })} />
          <Button tone={tenant.disabled ? "quiet" : "danger"} className="w-full" disabled={busy} onClick={() => save({ disabled: !tenant.disabled })}>
            {tenant.disabled ? "다시 열기" : "가게 멈추기"}
          </Button>
        </div>
      )}
    </Section>
  );
}

function TenantMoney({ opsKey, tenant, busy, run }: { opsKey: string; tenant: TenantRow; busy: boolean; run: Run }) {
  const [price, setPrice] = useState(String(tenant.billing.monthlyPrice || ""));
  const [usage, setUsage] = useState<UsageMonth[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    ops<{ usage: UsageMonth[] }>(opsKey, { action: "usage", tenant: tenant.id }).then(
      (result) => alive && setUsage(result.usage),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [opsKey, tenant.id]);

  return (
    <div className="space-y-5">
      <ErrorLine error={error} />
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => ops(opsKey, { action: "price", id: tenant.id, monthlyPrice: Number(price) || 0 }));
        }}
      >
        <Field label="월 요금(원)">
          <input className={inputClass} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))} />
        </Field>
        <Button tone="quiet" className="h-12 shrink-0" disabled={busy}>
          저장
        </Button>
      </form>
      <BillingSummary billing={tenant.billing} />
      {usage === null ? <p className="text-muted">…</p> : <UsageTable usage={usage} />}
      <PayKeysForm opsKey={opsKey} tenant={tenant.id} busy={busy} run={run} />
    </div>
  );
}

type PayKeysStatus =
  | { provider: "portone"; storeId: string; channelKey: string; hasSecret: boolean; at: number }
  | { provider: "stripe"; currency: string; mode: "test" | "live"; hasSecret: boolean; hasWebhook: boolean; at: number }
  | null;

/**
 * 회원 결제(가게 명의 PG) 키 — 결제사 하나를 고른다.
 *   포트원: 상점 아이디·채널 키·API 비밀 키 / Stripe: 비밀 키(sk_…)·웹훅 서명 비밀 값(whsec_…, 선택)·통화.
 * 비밀 값은 다시 보여 주지 않는다. Stripe 웹훅 주소: /api/pay/stripe?t=<가게>.
 */
function PayKeysForm({ opsKey, tenant, busy, run }: { opsKey: string; tenant: string; busy: boolean; run: Run }) {
  const [status, setStatus] = useState<PayKeysStatus | undefined>(undefined);
  const [provider, setProvider] = useState<"portone" | "stripe">("portone");
  const [storeId, setStoreId] = useState("");
  const [channelKey, setChannelKey] = useState("");
  const [secret, setSecret] = useState("");
  const [webhookSecret, setWebhookSecret] = useState("");
  const [currency, setCurrency] = useState<string>("usd");
  useEffect(() => {
    let alive = true;
    ops<{ keys: PayKeysStatus }>(opsKey, { action: "payKeys", id: tenant }).then(
      (r) => {
        if (!alive) return;
        setStatus(r.keys);
        if (r.keys?.provider === "stripe") {
          setProvider("stripe");
          setCurrency(r.keys.currency);
        } else {
          setStoreId(r.keys?.storeId ?? "");
          setChannelKey(r.keys?.channelKey ?? "");
        }
      },
      () => alive && setStatus(null),
    );
    return () => {
      alive = false;
    };
  }, [opsKey, tenant]);
  if (status === undefined) return null;
  const apply = (r: { keys: PayKeysStatus }) => {
    setStatus(r.keys);
    setSecret("");
    setWebhookSecret("");
  };
  const same = status?.provider === provider;
  const summary = !status
    ? "없음"
    : status.provider === "stripe"
      ? `Stripe · ${status.mode === "live" ? "실결제" : "테스트"} · ${status.currency.toUpperCase()}${status.hasWebhook ? "" : " · 웹훅 없음"}`
      : `포트원${status.hasSecret ? "" : "(비밀 키 없음)"}`;
  const hookPath = apiUrl(`/api/pay/stripe${tenant === "main" ? "" : `?t=${encodeURIComponent(tenant)}`}`);
  const hookUrl = hookPath.startsWith("/") ? `${window.location.origin}${hookPath}` : hookPath;
  const save = () =>
    provider === "stripe"
      ? ops<{ keys: PayKeysStatus }>(opsKey, { action: "payKeys.saveStripe", id: tenant, secret, webhookSecret, currency })
      : ops<{ keys: PayKeysStatus }>(opsKey, { action: "payKeys.save", id: tenant, storeId, channelKey, secret });
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-[13px] text-muted">회원 결제 PG · {summary}</p>
      <div className="flex gap-2">
        <Chip on={provider === "portone"} onClick={() => setProvider("portone")}>
          포트원
        </Chip>
        <Chip on={provider === "stripe"} onClick={() => setProvider("stripe")}>
          Stripe
        </Chip>
      </div>
      {provider === "portone" ? (
        <>
          <Field label="상점 아이디(store-…)">
            <input className={inputClass} value={storeId} onChange={(e) => setStoreId(e.target.value.trim())} />
          </Field>
          <Field label="채널 키(channel-key-…)">
            <input className={inputClass} value={channelKey} onChange={(e) => setChannelKey(e.target.value.trim())} />
          </Field>
          <Field label="API 비밀 키">
            <input className={inputClass} type="password" autoComplete="off" placeholder={same && status?.hasSecret ? "그대로 두려면 비움" : ""} value={secret} onChange={(e) => setSecret(e.target.value)} />
          </Field>
        </>
      ) : (
        <>
          <Field label="비밀 키(sk_test_… / sk_live_…)">
            <input className={inputClass} type="password" autoComplete="off" placeholder={same && status?.hasSecret ? "그대로 두려면 비움" : ""} value={secret} onChange={(e) => setSecret(e.target.value.trim())} />
          </Field>
          <Field label="웹훅 서명 비밀 값(whsec_…)">
            <input className={inputClass} type="password" autoComplete="off" placeholder={same && status?.provider === "stripe" && status.hasWebhook ? "그대로 두려면 비움" : "선택"} value={webhookSecret} onChange={(e) => setWebhookSecret(e.target.value.trim())} />
          </Field>
          <Field label="통화">
            <select className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {PAY_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c.toUpperCase()}
                </option>
              ))}
            </select>
          </Field>
          <p className="break-all text-[12px] text-muted">웹훅 주소 {hookUrl}</p>
        </>
      )}
      <div className="flex gap-2">
        <Button tone="quiet" disabled={busy} onClick={() => void run(async () => apply(await save()))}>
          저장
        </Button>
        {status && (
          <Button tone="danger" disabled={busy} onClick={() => void run(async () => apply(await ops<{ keys: PayKeysStatus }>(opsKey, { action: "payKeys.remove", id: tenant })))}>
            지우기
          </Button>
        )}
      </div>
    </div>
  );
}

function TenantPeople({ opsKey, tenant, busy, run }: { opsKey: string; tenant: string; busy: boolean; run: Run }) {
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [reports, setReports] = useState<ReportView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    void Promise.all([ops<{ members: MemberRow[] }>(opsKey, { action: "members", tenant }), ops<{ reports: ReportView[] }>(opsKey, { action: "reports", tenant })])
      .then(([m, r]) => {
        if (!alive) return;
        setMembers(m.members);
        setReports(r.reports);
      })
      .catch((caught) => alive && setError(caught));
    return () => {
      alive = false;
    };
  }, [opsKey, tenant, version]);

  const act = (body: Record<string, unknown>) => run(() => ops(opsKey, body)).then(() => setVersion((v) => v + 1));

  return (
    <div className="space-y-4">
      <ErrorLine error={error} />
      <div className="space-y-2">
        <p className="text-[13px] text-muted">회원</p>
        {members === null ? (
          <p className="text-muted">…</p>
        ) : (
          <MemberList
            members={members}
            scope="service"
            busy={busy}
            onSuspend={(id, days) => act({ action: "ban", target: id, days })}
            onLift={(id) => act({ action: "unban", target: id })}
          />
        )}
      </div>
      <div className="space-y-2">
        <p className="text-[13px] text-muted">신고</p>
        {reports === null ? <p className="text-muted">…</p> : <ReportList reports={reports} />}
      </div>
    </div>
  );
}

function CreateTenant({ modules, templates, busy, onCreate }: { modules: ModuleDef[]; templates: TenantTemplate[]; busy: boolean; onCreate: (input: Record<string, unknown>) => Promise<boolean> }) {
  const [template, setTemplate] = useState<string | null>(null);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [owners, setOwners] = useState("");
  const [flags, setFlags] = useState<Record<string, boolean>>({});

  return (
    <Section title="새 가게">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void onCreate({
            id: id.trim().toLowerCase(),
            template,
            brand: name.trim() ? { name: name.trim() } : {},
            // 고르지 않은 모듈은 꺼짐으로 분명히 보낸다(안 보내면 앱 기본값이 켬).
            modules: Object.fromEntries(modules.map((def) => [def.id, Boolean(flags[def.id])])),
            owners: owners.split(",").map((v) => v.trim()).filter(Boolean),
          }).then((created) => {
            if (!created) return;
            setId("");
            setName("");
            setOwners("");
          });
        }}
      >
        <div className="flex flex-wrap gap-2">
          {templates.map((t) => (
            <Chip
              key={t.id}
              on={template === t.id}
              onClick={() => {
                const next = template === t.id ? null : t.id;
                setTemplate(next);
                setFlags(next ? { ...t.modules } : {});
              }}
            >
              {t.label}
            </Chip>
          ))}
        </div>
        <Field label="가게 주소">
          <input className={inputClass} value={id} placeholder="seoul-run-club" onChange={(e) => setId(e.target.value)} />
        </Field>
        <Field label="이름">
          <input className={inputClass} value={name} placeholder={templates.find((t) => t.id === template)?.brand.name ?? ""} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="관리자">
          <input className={inputClass} value={owners} placeholder="아이디, 이메일" onChange={(e) => setOwners(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          {modules.map((def) => (
            <Chip key={def.id} on={Boolean(flags[def.id])} onClick={() => setFlags({ ...flags, [def.id]: !flags[def.id] })}>
              {def.label}
            </Chip>
          ))}
        </div>
        <Button className="w-full" disabled={busy || !id.trim()}>
          만들기
        </Button>
      </form>
    </Section>
  );
}
