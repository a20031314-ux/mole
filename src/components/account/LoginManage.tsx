"use client";

import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  createRecoveryCode,
  deletePasskey,
  fetchAuthConfig,
  listPasskeys,
  passkeySupported,
  registerPasskey,
  startOAuth,
  takeOAuthReturn,
  unlinkOAuth,
  AccountRequestError,
} from "@community/core/account/client.ts";
import type { OAuthProvider, PasskeyInfo, PublicAccount } from "@community/core/account/shared.ts";
import { Button, ErrorLine, Sheet } from "../ui";
import { BirthStep, HandleStep, RecoveryCodeBox } from "./AccountSetup";

const PROVIDER_NAME: Record<OAuthProvider, string> = { apple: "Apple", kakao: "카카오", github: "GitHub" };

function birthText(account: PublicAccount): string {
  const birth = account.birth;
  if (!birth) return "—";
  const md = birth.monthDay ? `${Number(birth.monthDay.slice(0, 2))}월 ${Number(birth.monthDay.slice(2))}일` : "";
  return [birth.year ? `${birth.year}년` : "", md].filter(Boolean).join(" ");
}

function when(iso: string | null): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days <= 0) return "오늘";
  if (days < 30) return `${days}일 전`;
  return new Date(iso).toLocaleDateString("ko-KR");
}

/**
 * 로그인 관리(내 정보 안): 아이디(@핸들) · 지문·얼굴(이 계정의 패스키, 기기 추가·지우기) · 예비(복구 코드, 바깥 로그인 잇기·끊기).
 */
export function LoginManage({ account }: { account: PublicAccount }) {
  const [passkeys, setPasskeys] = useState<PasskeyInfo[] | null>(null);
  const [canPasskey, setCanPasskey] = useState(false);
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [sheet, setSheet] = useState<"handle" | "birth" | "code" | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  // 바깥 로그인에서 오류로 돌아왔으면 처음부터 보인다(account/client.ts refreshAccount가 먼저 읽어 둠).
  const [error, setError] = useState<unknown>(() => {
    const returned = takeOAuthReturn();
    return returned?.kind === "error" ? new AccountRequestError(returned.code as never) : null;
  });

  useEffect(() => {
    void listPasskeys().then(setPasskeys).catch(() => setPasskeys([]));
    void Promise.all([fetchAuthConfig(), passkeySupported()]).then(([config, supported]) => {
      setCanPasskey(Boolean(config.passkey && supported));
      setProviders(Capacitor.isNativePlatform() ? [] : (config.oauth ?? []));
    });
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const links = account.links ?? {};
  // 바깥 로그인 줄: 켠 것 + (꺼졌어도) 이미 이어 둔 것.
  const rows = [...new Set<OAuthProvider>([...providers, ...(Object.keys(links) as OAuthProvider[])])];

  return (
    <section className="space-y-6">
      <h2 className="font-serif text-[22px]">로그인 관리</h2>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[15px] text-muted">아이디</span>
        <span className="flex items-center gap-3">
          <span className="text-[15px] text-ink">{account.handle ? `@${account.handle}` : "—"}</span>
          <button className="text-[14px] text-marigold" onClick={() => setSheet("handle")}>
            {account.handle ? "바꾸기" : "정하기"}
          </button>
        </span>
      </div>

      <div className="flex items-center justify-between gap-4">
        <span className="text-[15px] text-muted">생일</span>
        <span className="flex items-center gap-3">
          <span className="text-[15px] text-ink">{birthText(account)}</span>
          <button className="text-[14px] text-marigold" onClick={() => setSheet("birth")}>
            {account.birth ? "바꾸기" : "넣기"}
          </button>
        </span>
      </div>

      <div className="space-y-2">
        <p className="text-[15px] text-muted">
          지문·얼굴 <span className="text-ink">{passkeys?.length ?? account.passkeys ?? 0}</span>
        </p>
        {passkeys && passkeys.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-[15px]">
                  {passkey.name} <span className="text-[13px] text-muted">· {when(passkey.lastUsedAt ?? passkey.createdAt)}</span>
                </span>
                <button className="text-[14px] text-muted hover:text-ink" disabled={busy} onClick={() => void run(async () => setPasskeys(await deletePasskey(passkey.id)))}>
                  지우기
                </button>
              </li>
            ))}
          </ul>
        )}
        {canPasskey && (
          <Button tone="quiet" className="w-full" disabled={busy} onClick={() => void run(async () => setPasskeys(await registerPasskey()))}>
            이 기기 추가
          </Button>
        )}
      </div>

      <div className="space-y-2">
        <p className="text-[15px] text-muted">예비</p>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          <li className="flex items-center justify-between gap-3 px-4 py-3">
            <span className="text-[15px]">
              복구 코드 {account.recoveryAt && <span className="text-[13px] text-muted">· {new Date(account.recoveryAt).toLocaleDateString("ko-KR")} 만듦</span>}
            </span>
            <button
              className="text-[14px] text-marigold"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setCopied(false);
                  setCode(await createRecoveryCode());
                  setSheet("code");
                })
              }
            >
              {account.recoveryAt ? "새로 만들기" : "만들기"}
            </button>
          </li>
          {rows.map((provider) => {
            const linked = provider in links;
            return (
              <li key={provider} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-[15px]">
                  {PROVIDER_NAME[provider]} {linked && links[provider] && <span className="text-[13px] text-muted">· {links[provider]}</span>}
                </span>
                {linked ? (
                  <button className="text-[14px] text-muted hover:text-ink" disabled={busy} onClick={() => void run(async () => void (await unlinkOAuth(provider)))}>
                    끊기
                  </button>
                ) : (
                  <button className="text-[14px] text-marigold" disabled={busy || !providers.includes(provider)} onClick={() => void run(() => startOAuth(provider, true))}>
                    연결
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <ErrorLine error={error} />

      <Sheet open={sheet === "handle"} onClose={() => setSheet(null)}>
        <h2 className="mb-6 font-serif text-[22px]">아이디</h2>
        <div className="flex min-h-[260px] flex-col">
          <HandleStep current={account.handle ?? null} seed={account.profile.nickname} onSaved={() => setSheet(null)} />
        </div>
      </Sheet>

      <Sheet open={sheet === "birth"} onClose={() => setSheet(null)}>
        <h2 className="mb-6 font-serif text-[22px]">생일</h2>
        <div className="flex min-h-[200px] flex-col">
          <BirthStep account={account} onDone={() => setSheet(null)} />
        </div>
      </Sheet>

      <Sheet open={sheet === "code"} onClose={() => setSheet(null)}>
        <h2 className="mb-6 font-serif text-[22px]">복구 코드</h2>
        <RecoveryCodeBox code={code} copied={copied} onCopied={() => setCopied(true)} />
        <Button className="mt-6 w-full" onClick={() => setSheet(null)}>
          저장함
        </Button>
      </Sheet>
    </section>
  );
}
