"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { deleteAccount, logout } from "@community/core/account/client.ts";
import type { PublicAccount } from "@community/core/account/shared.ts";
import { socialApi } from "@/lib/dating/client";
import type { DatingCard, DatingProfile } from "@/lib/dating/rules";
import { openAdultVerification, portoneClientReady, submitVerification, type VerifyStatus } from "@community/core/verify/client.ts";
import { readPushState, turnPushOff, turnPushOn, type PushState } from "@/lib/push/client";
import { installPath } from "@/lib/install";
import { clientTenant } from "@community/core/tenantClient.ts";
import { NameEditor } from "./NameEditor";
import { LoginManage } from "./account/LoginManage";
import { ProfileEditor } from "./ProfileEditor";
import { openProfile } from "./ideas/space/Profile";
import { Button, ErrorLine, Icon, Sheet } from "./ui";

export function MyPage({
  account,
  profile,
  verify,
  onProfile,
  onVerify,
  dating = true,
  ideas = false,
}: {
  account: PublicAccount;
  /** null이면 이름만 받는 가게(NameEditor). */
  profile: DatingProfile | null;
  verify: VerifyStatus | null;
  onProfile: (profile: DatingProfile) => void;
  onVerify: (status: VerifyStatus) => void;
  /** 데이팅이 꺼진 가게면 본인인증 줄·조건 고르기를 숨긴다. */
  dating?: boolean;
  /** 아이디어 모듈이 켜진 가게: 프로필 공간(ideas/space/Profile.tsx). */
  ideas?: boolean;
}) {
  const [blocked, setBlocked] = useState<DatingCard[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void socialApi.blocked().then((result) => setBlocked(result.cards)).catch(() => undefined);
  }, []);

  async function verifyNow() {
    setBusy(true);
    setError(null);
    try {
      const id = await openAdultVerification(account.id);
      if (id) onVerify(await submitVerification(id));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex-1 space-y-10 overflow-y-auto px-5 pb-10">
      {dating && <VerifyRow status={verify} busy={busy} onVerify={() => void verifyNow()} />}
      <PushRow onError={setError} />
      <PayRow />
      <ErrorLine error={error} />

      {ideas && (
        <Button tone="quiet" className="w-full" onClick={() => openProfile(account.id)}>
          내 프로필 꾸미기
        </Button>
      )}

      {profile ? <ProfileEditor account={account} profile={profile} onSaved={onProfile} dating={dating} /> : <NameEditor account={account} />}

      {blocked.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-serif text-[22px]">차단한 사람</h2>
          <ul className="divide-y divide-line">
            {blocked.map((card) => (
              <li key={card.id} className="flex items-center justify-between py-3">
                <span>{card.nickname}</span>
                <button
                  className="text-[14px] text-muted hover:text-ink"
                  onClick={() => void socialApi.unblock(card.id).then(() => setBlocked((rows) => rows.filter((row) => row.id !== card.id)))}
                >
                  풀기
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <LoginManage account={account} />

      <section className="flex flex-col gap-3 border-t border-line pt-6">
        <Button tone="quiet" onClick={() => void turnPushOff().catch(() => undefined).then(() => logout())}>
          로그아웃
        </Button>
        <button className="py-2 text-[14px] text-muted hover:text-rose" onClick={() => setConfirmDelete(true)}>
          계정 지우기
        </button>
      </section>

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)}>
        <h2 className="font-serif text-[22px]">계정을 지울까요?</h2>
        <p className="mt-2 text-[15px] text-muted">{dating ? "프로필·사진·매칭이 모두 사라지고 되돌릴 수 없어요." : "프로필·사진·글이 모두 사라지고 되돌릴 수 없어요."}</p>
        <div className="mt-6 flex flex-col gap-3">
          <Button tone="danger" onClick={() => void deleteAccount().catch(setError)}>
            지우기
          </Button>
          <Button tone="quiet" onClick={() => setConfirmDelete(false)}>
            그대로 두기
          </Button>
        </div>
      </Sheet>
    </div>
  );
}

function VerifyRow({ status, busy, onVerify }: { status: VerifyStatus | null; busy: boolean; onVerify: () => void }) {
  if (!status) return null;
  if (status.state === "verified") {
    return (
      <p className="flex items-center gap-2 pt-2 text-[15px] text-marigold">
        <Icon.shield className="h-5 w-5" /> 본인인증 완료
      </p>
    );
  }
  if (status.state === "blocked" || status.state === "minor") {
    return <p className="pt-2 text-[15px] text-rose">이 계정은 이용할 수 없어요.</p>;
  }
  const canOpen = status.ready && portoneClientReady();
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-4">
      <span className="flex items-center gap-2 text-[15px]">
        <Icon.shield className="h-5 w-5 text-muted" /> 본인인증
      </span>
      <Button className="h-10 px-4 text-[14px]" disabled={!canOpen || busy} onClick={onVerify}>
        {canOpen ? "인증하기" : "준비 중"}
      </Button>
    </div>
  );
}

/** 알림 받기 — 이 기기를 이 가게·계정에 묶거나 끊는다. 서버에 키가 없거나 앱(APK)이면 숨김. */
function PushRow({ onError }: { onError: (error: unknown) => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void readPushState().then(setState).catch(() => setState("unsupported"));
  }, []);

  if (!state || state === "unsupported") return null;

  async function toggle() {
    setBusy(true);
    onError(null);
    try {
      setState(state === "on" ? await turnPushOff() : await turnPushOn());
    } catch (caught) {
      onError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-4">
      <span className="flex flex-col text-[15px]">
        알림
        {state === "denied" && <span className="text-[13px] text-muted">브라우저 설정에서 알림이 막혀 있어요</span>}
        {state === "install" && <span className="text-[13px] text-muted">홈 화면에 추가한 앱에서 켤 수 있어요</span>}
      </span>
      {state === "install" ? (
        <a className="text-[14px] text-marigold" href={installPath(clientTenant())}>
          설치 안내
        </a>
      ) : (
        <Button className="h-10 px-4 text-[14px]" tone={state === "on" ? "quiet" : "primary"} disabled={busy || state === "denied"} onClick={() => void toggle()}>
          {state === "on" ? "끄기" : "켜기"}
        </Button>
      )}
    </div>
  );
}

/** 결제(회원 결제 모듈이 켜진 가게, 웹에서만) — /pay로. */
function PayRow() {
  const tenant = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  if (!tenant.config.modules.pay || Capacitor.isNativePlatform()) return null;
  const t = clientTenant();
  return (
    <a className="flex items-center justify-between rounded-2xl border border-line px-4 py-4 text-[15px]" href={`/pay${t ? `?t=${encodeURIComponent(t)}` : ""}`}>
      결제
      <span className="text-[14px] text-muted">›</span>
    </a>
  );
}
