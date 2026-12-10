"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { postAction } from "@community/core/api.ts";
import { refreshAccount } from "@community/core/account/client.ts";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import type { ModuleDef } from "@community/core/modules.ts";
import type { TenantBrand, TenantRecord } from "@community/core/server/tenantStore.ts";
import type { ReportView } from "@/lib/server/manage";
import type { PublicTenantConfig } from "@/lib/server/tenantConfig";
import { BillingSummary, BrandForm, InstallForm, MemberList, PushForm, ReportList, Section, StaffForm, Tabs, UsageTable, type MemberRow, type PublicBilling, type PushPanel, type StaffView, type UsageMonth } from "./parts";
import type { TenantRole } from "@community/core/server/staffStore.ts";
import { can, ROLE_LABELS, type Area } from "@/lib/roles";
import { billingClientReady, issueBillingKey, takeReturnedBillingKey } from "@community/core/billing/client.ts";
import { Button, ErrorLine } from "../ui";
import { iconPath, installPath } from "@/lib/install";
import { LearnAdmin } from "./LearnAdmin";
import { RecordAdmin } from "./RecordAdmin";
import { CompAdmin } from "./CompAdmin";
import { BookAdmin } from "./BookAdmin";
import { PayAdmin } from "./PayAdmin";
import { AgentsAdmin } from "./AgentsAdmin";
import { VentureAdmin } from "./VentureAdmin";
import { INDUSTRIES, orderBy } from "@/lib/industry";

/**
 * 가게 관리자 화면(/admin?t=<가게>): 학습(학습 모듈이 켜진 가게), 기록(기록 모듈), 프로젝트(공동창업 모듈), 브랜드 고치기, 회원·가게 안 정지, 신고 보기, 켠 모듈 보기.
 * 로그인은 앱(/?t=<가게>)에서 한 것을 같이 쓴다(같은 주소의 저장 토큰).
 */
type Me = { tenant: TenantRecord; config: PublicTenantConfig; modules: ModuleDef[]; role: TenantRole };
type Tab = "learn" | "record" | "comp" | "book" | "pay" | "venture" | "agents" | "brand" | "people" | "staff" | "push" | "reports" | "usage" | "billing";

const noSubscribe = () => () => {};

const admin = <T,>(body: Record<string, unknown>) => postAction<T>("/api/admin", body);

export function AdminScreen() {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<Tab>("brand");
  const [usage, setUsage] = useState<UsageMonth[] | null>(null);
  const [billing, setBilling] = useState<{ billing: PublicBilling; ready: boolean } | null>(null);
  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [push, setPush] = useState<PushPanel | null>(null);
  const [staff, setStaff] = useState<StaffView[] | null>(null);
  const [pushResult, setPushResult] = useState<{ accounts: number; sent: number } | null>(null);
  const [reports, setReports] = useState<ReportView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // 서버 미리 그리기에는 주소가 없어서, 브라우저에서만 읽는다(어긋남 방지).
  const tenant = useSyncExternalStore(noSubscribe, clientTenant, () => null);

  useEffect(() => {
    void refreshAccount().finally(() => setReady(true));
  }, []);

  const [version, setVersion] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!account || !tenant) return;
    let alive = true;
    admin<Me>({ action: "me" }).then(
      (next) => {
        if (!alive) return;
        // 관리자 화면도 가게 색으로(brand.css 토큰).
        for (const [token, value] of Object.entries(next.config.colors)) document.documentElement.style.setProperty(`--${token}`, value);
        setMe((before) => {
          // 처음 들어올 때만: 이 역할이 볼 수 있는 첫 탭(학습 → 기록 → 가게 꾸미기 → 회원 …).
          if (!before) setTab(tabsFor(next)[0]?.id ?? "people");
          return next;
        });
        setError(null);
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [account, tenant, version]);

  useEffect(() => {
    if (!me) return;
    if (tab === "people") void admin<{ members: MemberRow[] }>({ action: "members" }).then((r) => setMembers(r.members), setError);
    if (tab === "staff") void admin<{ staff: StaffView[] }>({ action: "staff" }).then((r) => setStaff(r.staff), setError);
    if (tab === "push") void admin<PushPanel>({ action: "push" }).then(setPush, setError);
    if (tab === "reports") void admin<{ reports: ReportView[] }>({ action: "reports" }).then((r) => setReports(r.reports), setError);
    if (tab === "usage") void admin<{ usage: UsageMonth[] }>({ action: "usage" }).then((r) => setUsage(r.usage), setError);
    if (tab === "billing") void admin<{ billing: PublicBilling; ready: boolean }>({ action: "billing" }).then(setBilling, setError);
  }, [me, tab]);

  // 모바일: 카드 등록 창에서 돌아오면 주소에 billingKey가 붙어 있다.
  useEffect(() => {
    if (!me) return;
    const returned = takeReturnedBillingKey();
    if (!returned) return;
    let alive = true;
    admin<{ billing: PublicBilling }>({ action: "card", billingKey: returned }).then(
      (r) => {
        if (!alive) return;
        setBilling({ billing: r.billing, ready: true });
        setTab("billing");
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [me]);

  async function run(work: () => Promise<unknown>, after?: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
      await after?.();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const reloadMembers = async () => setMembers((await admin<{ members: MemberRow[] }>({ action: "members" })).members);

  if (!tenant) return <Center text="가게 주소가 없어요" />;
  if (!ready) return <Center text="…" />;
  if (!account) {
    return (
      <Center text="로그인이 필요해요">
        <a className="text-[15px] text-marigold" href={`/?t=${tenant}`}>
          로그인하러 가기
        </a>
      </Center>
    );
  }
  if (!me) {
    return (
      <Center text={error ? "" : "…"}>
        <ErrorLine error={error} />
      </Center>
    );
  }

  return (
    <main className={`mx-auto w-full space-y-5 px-5 pb-16 pt-10 ${tab === "learn" || tab === "record" || tab === "comp" ? "max-w-5xl" : tab === "book" || tab === "venture" ? "max-w-3xl" : "max-w-2xl"}`}>
      <header className="space-y-1">
        <h1 className="font-serif text-[28px]">{me.config.name}</h1>
        <p className="text-[13px] text-muted">
          {ROLE_LABELS[me.role]} · {(INDUSTRIES[me.config.kind] ?? INDUSTRIES.default).label}
        </p>
      </header>
      <Tabs tabs={tabsFor(me)} value={tab} onChange={setTab} />
      <ErrorLine error={error} />

      {tab === "learn" && me.config.modules.learn && <LearnAdmin />}
      {tab === "record" && me.config.modules.record && <RecordAdmin />}
      {tab === "comp" && me.config.modules.comp && <CompAdmin />}
      {tab === "venture" && me.config.modules.venture && <VentureAdmin />}
      {tab === "agents" && me.config.modules.agents && <AgentsAdmin />}
      {tab === "pay" && me.config.modules.pay && <PayAdmin tenant={tenant} book={Boolean(me.config.modules.book && can(me.role, "book.manage"))} />}
      {tab === "book" && me.config.modules.book && <BookAdmin tenant={tenant} manage={can(me.role, "book.manage")} />}
      {tab === "brand" && (
        <Section title="가게 꾸미기">
          <BrandForm
            key={me.tenant.updatedAt}
            brand={me.tenant.brand}
            busy={busy}
            onSave={(brand: TenantBrand) => run(() => admin({ action: "brand", brand }), load)}
          />
        </Section>
      )}
      {tab === "brand" && (
        <Section title="홈 화면 앱">
          <InstallForm
            iconSrc={iconPath(tenant, me.config.iconAt, 192)}
            hasIcon={me.config.iconAt !== null}
            installUrl={`${window.location.origin}${installPath(tenant)}`}
            busy={busy}
            onIcon={(icon) => run(() => admin({ action: "icon", icon }), load)}
          />
        </Section>
      )}
      {tab === "people" && (
        <Section title="회원">
          {members === null ? (
            <p className="text-muted">…</p>
          ) : (
            <MemberList
              members={members}
              scope="tenant"
              readOnly={!can(me.role, "suspend")}
              owners={me.tenant.owners}
              busy={busy}
              onSuspend={(id, days) => run(() => admin({ action: "suspend", target: id, days }), reloadMembers)}
              onLift={(id) => run(() => admin({ action: "unsuspend", target: id }), reloadMembers)}
            />
          )}
        </Section>
      )}
      {tab === "staff" && (
        <Section title="직원">
          {staff === null ? (
            <p className="text-muted">…</p>
          ) : (
            <StaffForm
              staff={staff}
              busy={busy}
              onSet={async (target, role) => {
                let ok = false;
                await run(async () => {
                  setStaff((await admin<{ staff: StaffView[] }>({ action: "staff.set", target, role })).staff);
                  ok = true;
                });
                return ok;
              }}
              onRemove={(target) => void run(async () => setStaff((await admin<{ staff: StaffView[] }>({ action: "staff.remove", target })).staff))}
            />
          )}
        </Section>
      )}
      {tab === "push" && (
        <Section title="알림 보내기">
          {push === null ? (
            <p className="text-muted">…</p>
          ) : (
            <PushForm
              panel={push}
              busy={busy}
              result={pushResult}
              onSend={async (title, body) => {
                let ok = false;
                await run(async () => {
                  const r = await admin<{ report: { accounts: number; sent: number }; log: PushPanel["log"] }>({ action: "push.send", title, body });
                  setPushResult(r.report);
                  setPush((before) => (before ? { ...before, log: r.log } : before));
                  ok = true;
                });
                return ok;
              }}
            />
          )}
        </Section>
      )}
      {tab === "usage" && <Section title="사용량">{usage === null ? <p className="text-muted">…</p> : <UsageTable usage={usage} />}</Section>}
      {tab === "billing" && (
        <Section title="결제">
          {billing === null ? (
            <p className="text-muted">…</p>
          ) : (
            <div className="space-y-4">
              <BillingSummary billing={billing.billing} />
              {billing.ready && billingClientReady() && billing.billing.monthlyPrice > 0 ? (
                <div className="flex gap-2">
                  <Button
                    className="flex-1"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const issued = await issueBillingKey({ tenant: me.tenant.id, accountId: account.id });
                        if ("error" in issued) return;
                        const r = await admin<{ billing: PublicBilling }>({ action: "card", billingKey: issued.billingKey });
                        setBilling({ billing: r.billing, ready: true });
                      })
                    }
                  >
                    {billing.billing.hasCard ? "카드 바꾸기" : "카드 등록"}
                  </Button>
                  {billing.billing.hasCard && (
                    <Button
                      tone="danger"
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          const r = await admin<{ billing: PublicBilling }>({ action: "cancel" });
                          setBilling({ billing: r.billing, ready: true });
                        })
                      }
                    >
                      해지
                    </Button>
                  )}
                </div>
              ) : (
                <p className="text-[14px] text-muted">{billing.billing.monthlyPrice > 0 ? "결제 준비 중" : "결제할 요금이 없어요"}</p>
              )}
            </div>
          )}
        </Section>
      )}
      {tab === "reports" && <Section title="신고">{reports === null ? <p className="text-muted">…</p> : <ReportList reports={reports} />}</Section>}
    </main>
  );
}

function Center({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6">
      {text && <p className="font-serif text-[22px] text-muted">{text}</p>}
      {children}
    </div>
  );
}

const TAB_DEFS: { id: Tab; label: string; area: Area; module?: string }[] = [
  { id: "learn", label: "학습", area: "learn", module: "learn" },
  { id: "record", label: "기록", area: "record", module: "record" },
  { id: "comp", label: "대회", area: "comp", module: "comp" },
  { id: "book", label: "예약", area: "book.desk", module: "book" },
  { id: "pay", label: "청구", area: "pay", module: "pay" },
  { id: "venture", label: "프로젝트", area: "venture", module: "venture" },
  { id: "agents", label: "AI 사용자", area: "agents", module: "agents" },
  { id: "brand", label: "가게 꾸미기", area: "brand" },
  { id: "people", label: "회원", area: "members" },
  { id: "staff", label: "직원", area: "staff" },
  { id: "push", label: "알림", area: "push" },
  { id: "reports", label: "신고", area: "reports" },
  { id: "usage", label: "사용량", area: "usage" },
  { id: "billing", label: "결제", area: "billing" },
];

/** 켠 모듈 + 내 역할로 볼 수 있는 탭(src/lib/roles.ts), 업종 순서·숨김·이름(src/lib/industry.ts). */
function tabsFor(me: Me): { id: Tab; label: string }[] {
  const ui = INDUSTRIES[me.config.kind] ?? INDUSTRIES.default;
  const shown = TAB_DEFS.filter((t) => (!t.module || me.config.modules[t.module]) && can(me.role, t.area) && !ui.adminHidden.includes(t.id));
  return orderBy(shown, (t) => t.id, ui.adminTabs).map(({ id, label }) => ({ id, label: id === "people" ? ui.words.peopleTab : label }));
}
