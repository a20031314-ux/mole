"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { refreshAccount } from "@community/core/account/client.ts";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { datingApi, photoUrl } from "@/lib/dating/client";
import type { DatingCard, DatingProfile } from "@/lib/dating/rules";
import { fetchVerifyStatus, submitVerification, takeReturnedVerification, type VerifyStatus } from "@community/core/verify/client.ts";
import { ChatList, ChatRoom } from "./Chats";
import { Discover } from "./Discover";
import { LoginScreen } from "./LoginScreen";
import { AccountSetup } from "./account/AccountSetup";
import { guestSignIn } from "@/lib/account/guest";
import { Meetups } from "./Meetups";
import { Club } from "./Club";
import { Book } from "./Book";
import { Venture } from "./Venture";
import { Ideas } from "./Ideas";
import { PENDING_CHECKIN } from "./CheckinScreen";
import { clearCardFromUrl, rememberCardFromUrl } from "@/lib/ideas/pending";
import { Capacitor } from "@capacitor/core";
import { MyPage } from "./MyPage";
import { NameEditor } from "./NameEditor";
import { ProfileEditor } from "./ProfileEditor";
import { ErrorLine, Icon } from "./ui";
import { loadTenantConfig, readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { MODULES, needsDatingProfile, type ModuleId } from "@/lib/modules";
import { isWebOnly } from "@community/core/modules.ts";
import { INDUSTRIES, orderBy, type IndustryId } from "@/lib/industry";
import { useWide } from "@/lib/wide";

type Tab = "ideas" | "venture" | "club" | "book" | "discover" | "likes" | "meet" | "chats" | "me";

const ALL_TABS: { id: Tab; label: string; icon: (on: boolean) => React.ReactNode; feature?: ModuleId }[] = [
  { id: "ideas", label: "아이디어", icon: () => <Icon.bulb />, feature: "ideas" },
  { id: "venture", label: "프로젝트", icon: () => <Icon.growth />, feature: "venture" },
  { id: "club", label: "홈", icon: () => <Icon.home />, feature: "club" },
  { id: "book", label: "예약", icon: () => <Icon.calendar />, feature: "book" },
  { id: "discover", label: "추천", icon: () => <Icon.cards />, feature: "dating" },
  { id: "likes", label: "받은 좋아요", icon: (on) => <Icon.heart filled={on} />, feature: "dating" },
  { id: "meet", label: "모임", icon: () => <Icon.glasses />, feature: "meet" },
  // 1:1 대화는 매칭된 사람끼리라 데이팅을 따라간다.
  { id: "chats", label: "대화", icon: () => <Icon.chat />, feature: "dating" },
  { id: "me", label: "내 정보", icon: () => <Icon.person /> },
];

/**
 * 이 가게에서 켠 모듈의 탭만(lib/modules.ts, /api/tenant). 앱에서는 웹 전용 모듈 탭 빼고.
 * 동호회가 켜져 있으면 홈 탭 제목은 가게 이름, 모임 탭은 "일정"(동호회의 정기 모임).
 */
function tabsFor(modules: Record<string, boolean>, name: string, kind: IndustryId) {
  // 앱(네이티브)에서는 웹 전용 모듈(자금 등) 탭을 숨긴다 — lib/modules.ts webOnly.
  const native = Capacitor.isNativePlatform();
  const shown = ALL_TABS.filter((t) => !t.feature || (modules[t.feature] && !(native && isWebOnly(MODULES, t.feature))));
  return orderBy(shown, (t) => t.id, INDUSTRIES[kind].appTabs).map((t) => {
    if (!modules.club) return t;
    if (t.id === "club") return { ...t, label: name };
    if (t.id === "meet") return { ...t, label: "일정" };
    return t;
  });
}

/**
 * 앱 틀: 로그인(손님 모드면 로그인 화면 없이 손님 계정을 바로 만듦) → (처음이면) 프로필 만들기 → 하단 탭(켠 기능만, 아이콘만, 이름은 aria-label).
 * 프로필: 데이팅·모임이 켜진 가게는 성별·나이·지역·사진, 아니면 이름만(lib/modules.ts needsDatingProfile).
 * 정적 내보내기(Capacitor)라 주소 대신 화면 상태로 옮겨 다닌다. 처음 탭만 주소 `?tab=`로 고를 수 있다.
 */
export function App() {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  const tenant = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  const TABS = tabsFor(tenant.config.modules, tenant.config.name, tenant.config.kind);
  const dating = Boolean(tenant.config.modules.dating);
  const full = needsDatingProfile(tenant.config.modules);
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<DatingProfile | null | undefined>(undefined);
  const [verify, setVerify] = useState<VerifyStatus | null>(null);
  // `/?tab=<탭 id>`로 열면 그 탭부터(구조도에서 화면을 눌러 데모를 그 탭으로 열 때). 없는 탭이면 무시.
  const [picked, setTab] = useState<Tab | null>(() => (typeof window === "undefined" ? null : (new URLSearchParams(window.location.search).get("tab") as Tab | null)));
  // 웹 공개 페이지에서 "자리 잡기"로 왔으면(`/?card=`) 아이디어 탭부터 — 카드는 아이디어 탭이 연다.
  const [cardLink] = useState(() => (typeof window === "undefined" ? null : rememberCardFromUrl()));
  useEffect(() => clearCardFromUrl(), []);
  const first: Tab = cardLink && TABS.some((t) => t.id === "ideas") ? "ideas" : TABS[0].id;
  const tab: Tab = picked && TABS.some((t) => t.id === picked) ? picked : first;
  const [chat, setChat] = useState<DatingCard | null>(null);
  const [chatsKey, setChatsKey] = useState(0);
  const [error, setError] = useState<unknown>(null);
  // 핸들을 정한 뒤 패스키·복구 코드가 남았는지(새로 고쳐도 이어서).
  const [setupPending, setSetupPending] = useState(readSetupPending);
  const wide = useWide();

  useEffect(() => {
    void loadTenantConfig();
    void refreshAccount().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!account) return;
    let alive = true;
    void (async () => {
      try {
        const returned = takeReturnedVerification();
        const status = returned ? await submitVerification(returned).catch(() => fetchVerifyStatus()) : await fetchVerifyStatus();
        const me = await datingApi.me();
        if (!alive) return;
        setVerify(status);
        setProfile(me.profile);
        if (returned) setTab("me");
      } catch (caught) {
        if (alive) {
          setError(caught);
          setProfile(null);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [account]);

  // 로그인 전에 매장 QR을 찍었거나 결제 링크를 열었으면(CheckinScreen·PayScreen) 시작 화면까지 끝낸 뒤 출석으로 돌려보낸다(30분 안).
  const started = Boolean(account && (full ? profile && profile.photos.length > 0 : account.profile.nickname.trim()));
  useEffect(() => {
    if (!started) return;
    try {
      const raw = localStorage.getItem(PENDING_CHECKIN);
      if (!raw) return;
      localStorage.removeItem(PENDING_CHECKIN);
      const pending = JSON.parse(raw) as { href?: string; at?: number };
      const url = pending.href ? new URL(pending.href) : null;
      if (url && url.origin === window.location.origin && (url.pathname === "/checkin" || url.pathname === "/pay") && Date.now() - (pending.at ?? 0) < 30 * 60_000) {
        window.location.replace(url.href);
      }
    } catch {}
  }, [started]);

  if (tenant.state === "missing") return <Splash text="없는 주소예요" />;
  if (!ready || tenant.state === "loading") return <Splash />;
  // 첫 화면: 지문·얼굴로 로그인 · 새로 시작(손님 모드면 손님 계정) · Google·Apple·카카오 · 아이디·복구 코드.
  if (!account) return <LoginScreen headline={tenant.config.headline} onStart={tenant.config.guest ? guestSignIn : undefined} />;
  // 계정 지키기: @핸들이 없으면(새로 시작한 손님 포함) 핸들 → 지문·얼굴 → 복구 코드. 중간에 닫아도 이어서.
  if (!account.handle || setupPending) {
    return (
      <AccountSetup
        account={account}
        onHandleSaved={() => {
          writeSetupPending(true);
          setSetupPending(true);
        }}
        onDone={() => {
          writeSetupPending(false);
          setSetupPending(false);
        }}
      />
    );
  }
  if (profile === undefined) return <Splash />;

  // 처음(이름만 받는 가게): 이름을 적으면 시작.
  if (!full && !started) {
    return (
      <main className="mx-auto w-full max-w-md px-5 pb-12 pt-10">
        <h1 className="mb-8 font-serif text-[32px] leading-tight">이름을 알려 주세요</h1>
        <ErrorLine error={error} />
        <NameEditor account={account} first />
      </main>
    );
  }

  // 처음: 기본 정보 → 사진 한 장 이상이면 시작.
  if (full && (!profile || profile.photos.length === 0)) {
    return (
      <main className="mx-auto w-full max-w-md px-5 pb-12 pt-10">
        <h1 className="mb-8 font-serif text-[32px] leading-tight">{profile ? "사진을 올려 주세요" : "나를 소개해요"}</h1>
        <ErrorLine error={error} />
        <ProfileEditor account={account} profile={profile} onSaved={setProfile} first dating={dating} />
      </main>
    );
  }

  const myPhoto = profile?.photos[0] ? photoUrl(account.id, profile.photos[0]) : null;
  // 본인인증은 데이팅(추천·좋아요)에만 건다.
  const locked = dating && verify?.required && verify.state !== "verified";

  // 하단 탭(휴대폰·앱) / 왼쪽 아이콘 막대(PC 넓은 화면). 같은 탭, 같은 순서, 아이콘만.
  const nav = (
    <nav
      style={wide ? undefined : { gridTemplateColumns: `repeat(${TABS.length}, minmax(0, 1fr))` }}
      className={wide ? "flex w-[72px] shrink-0 flex-col items-center gap-2 border-r border-line py-5" : "grid border-t border-line pb-[max(env(safe-area-inset-bottom),8px)] pt-2"}
      aria-label="탭"
    >
      {TABS.map((t) => {
        const on = t.id === tab;
        return (
          <button
            key={t.id}
            aria-label={t.label}
            title={t.label}
            aria-current={on ? "page" : undefined}
            onClick={() => setTab(t.id)}
            className={`flex justify-center ${wide ? `h-12 w-12 items-center rounded-xl ${on ? "bg-surface" : ""}` : "py-2"} ${on ? (t.id === "likes" ? "text-rose" : "text-marigold") : "text-muted"}`}
          >
            {t.icon(on)}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className={wide ? "flex h-dvh w-full" : "mx-auto flex h-dvh w-full max-w-md flex-col"}>
      {wide && nav}
      {/* 넓은 화면: 탭 내용은 가운데 읽기 좋은 폭(프로젝트 방처럼 넓게 쓰는 화면은 스스로 넓힌다). */}
      <div className={wide ? "mx-auto flex h-dvh min-w-0 max-w-2xl flex-1 flex-col" : "contents"}>
      {tenant.config.demo && <p className="shrink-0 bg-surface pb-1 pt-[max(env(safe-area-inset-top),4px)] text-center text-[12px] text-muted">데모 · 가상 데이터</p>}
      <header className={`flex items-baseline justify-between px-5 pb-3 ${tenant.config.demo ? "pt-3" : "pt-[max(env(safe-area-inset-top),16px)]"}`}>
        <h1 className="font-serif text-[26px]">{TABS.find((t) => t.id === tab)!.label}</h1>
      </header>

      {locked && tab !== "me" ? (
        <div className="flex flex-1 flex-col items-start justify-center gap-4 px-6">
          <Icon.shield className="h-8 w-8 text-marigold" />
          <p className="font-serif text-[26px] leading-snug">본인인증을 마치면 사람들을 볼 수 있어요</p>
          <button className="text-[15px] text-marigold" onClick={() => setTab("me")}>
            인증하러 가기
          </button>
        </div>
      ) : (
        <>
          {tab === "club" && <Club description={tenant.config.description} kind={tenant.config.kind} learn={Boolean(tenant.config.modules.learn)} />}
          {tab === "book" && <Book />}
          {tab === "ideas" && <Ideas />}
          {tab === "venture" && <Venture />}
          {tab === "discover" && <Discover myPhoto={myPhoto} onMatch={() => setChatsKey((k) => k + 1)} onOpenChat={(m) => setChat(m.card)} />}
          {tab === "likes" && <Discover source="likedMe" myPhoto={myPhoto} onMatch={() => setChatsKey((k) => k + 1)} onOpenChat={(m) => setChat(m.card)} />}
          {tab === "meet" && profile && <Meetups me={account.id} myGender={profile.gender} myRegion={profile.region} />}
          {tab === "chats" && <ChatList refreshKey={chatsKey} onOpen={setChat} />}
          {tab === "me" && <MyPage account={account} profile={full ? profile : null} verify={verify} onProfile={setProfile} onVerify={setVerify} dating={dating} />}
        </>
      )}

      </div>

      {!wide && nav}

      {chat && (
        <ChatRoom
          me={account.id}
          card={chat}
          onClose={(changed) => {
            setChat(null);
            setChatsKey((k) => k + 1);
            if (changed) setTab("chats");
          }}
        />
      )}
    </div>
  );
}

function Splash({ text = "…" }: { text?: string }) {
  return <div className="flex min-h-dvh items-center justify-center font-serif text-[22px] text-muted">{text}</div>;
}

const SETUP_KEY = "mole_setup_pending";

function readSetupPending(): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem(SETUP_KEY) === "1";
  } catch {
    return false;
  }
}

function writeSetupPending(on: boolean) {
  try {
    if (on) localStorage.setItem(SETUP_KEY, "1");
    else localStorage.removeItem(SETUP_KEY);
  } catch {}
}
