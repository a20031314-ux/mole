"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { refreshAccount } from "@community/core/account/client.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import { appPath } from "@/lib/install";
import { bookApi, type CheckinResult } from "@/lib/book/client";
import { passDetail, timeLabel } from "@/lib/book/rules";
import { loadTenantConfig, readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { ErrorLine } from "./ui";

/**
 * 매장 QR 출석(/checkin?t=<가게>&k=<출석 키>) — 휴대폰 카메라로 찍으면 열린다.
 * 로그인돼 있으면 바로 출석. 안 돼 있으면 키를 이 기기에 잠깐 두고 앱으로 → 로그인 뒤 앱이 다시 이리로 보낸다(App.tsx).
 */
export const PENDING_CHECKIN = "book:pendingCheckin";

const noSubscribe = () => () => {};
const readKey = () => new URLSearchParams(window.location.search).get("k") ?? "";

export function CheckinScreen() {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  const tenantState = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  const tenant = useSyncExternalStore(noSubscribe, clientTenant, () => null);
  const key = useSyncExternalStore(noSubscribe, readKey, () => "");
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const sent = useRef(false);

  useEffect(() => {
    void loadTenantConfig();
    void refreshAccount().finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready || !key) return;
    if (!account) {
      try {
        localStorage.setItem(PENDING_CHECKIN, JSON.stringify({ href: window.location.href, at: Date.now() }));
      } catch {}
      return;
    }
    if (sent.current) return;
    sent.current = true;
    try {
      localStorage.removeItem(PENDING_CHECKIN);
    } catch {}
    bookApi.checkin(key).then(setResult, setError);
  }, [ready, account, key]);

  const name = tenantState.config.name;
  const home = appPath(tenant);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-[15px] text-muted">{name}</p>
      {!key ? (
        <p className="font-serif text-[24px]">출석 QR이 아니에요</p>
      ) : !ready ? (
        <p className="font-serif text-[24px] text-muted">…</p>
      ) : !account ? (
        <>
          <p className="font-serif text-[24px]">로그인이 필요해요</p>
          <a className="rounded-full bg-marigold px-6 py-3 font-semibold text-night" href={home}>
            로그인하기
          </a>
        </>
      ) : result ? (
        <>
          <p className="font-serif text-[30px] text-marigold">{result.already ? "오늘 이미 출석했어요" : "출석했어요"}</p>
          {result.session && (
            <p className="text-[16px]">
              {timeLabel(result.session.at)} {result.session.title}
            </p>
          )}
          {result.pass && (
            <p className="text-[15px] text-muted">
              {result.pass.name} · {passDetail(result.pass)}
            </p>
          )}
          <a className="text-[15px] text-marigold" href={home}>
            앱으로
          </a>
        </>
      ) : error ? (
        <>
          <ErrorLine error={error} />
          <a className="text-[15px] text-marigold" href={home}>
            앱으로
          </a>
        </>
      ) : (
        <p className="font-serif text-[24px] text-muted">…</p>
      )}
    </main>
  );
}
