"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { copyText } from "@/lib/copy";
import { clientTenant } from "@community/core/tenantClient.ts";
import { appPath, browserKind, escapeUrl, iconPath } from "@/lib/install";
import { loadTenantConfig, readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { Button } from "./ui";

/**
 * 설치 안내(/install?t=<가게>) — 네이버 플레이스·카톡·매장 QR에 거는 주소.
 * - 앱 안 브라우저(네이버·카톡 등): 바깥 브라우저로 다시 열기(안드로이드 크롬·카톡), 안 되면 링크 복사 + Safari로 열기 단계
 * - 안드로이드 크롬 등: 브라우저가 준 설치 창(beforeinstallprompt)
 * - iPhone Safari: 공유 → 홈 화면에 추가 단계
 * - 이미 설치해 연 경우: 열기만
 */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const noSubscribe = () => () => {};
const readAgent = () => navigator.userAgent;
const readStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
const readHref = () => window.location.href;

export function InstallScreen() {
  const tenantState = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  const tenant = useSyncExternalStore(noSubscribe, clientTenant, () => null);
  const agent = useSyncExternalStore(noSubscribe, readAgent, () => "");
  const standalone = useSyncExternalStore(noSubscribe, readStandalone, () => false);
  const href = useSyncExternalStore(noSubscribe, readHref, () => "");
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void loadTenantConfig();
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const config = tenantState.config;
  if (tenantState.state === "missing") return <Center>없는 주소예요</Center>;
  if (!agent) return <Center>…</Center>;

  const kind = browserKind(agent);
  const escape = href ? escapeUrl(kind, href) : null;
  const open = appPath(tenant);

  async function install() {
    if (!prompt) return;
    await prompt.prompt();
    const choice = await prompt.userChoice;
    setPrompt(null);
    if (choice.outcome === "accepted") setInstalled(true);
  }

  async function copy() {
    try {
      setCopied(await copyText(href));
    } catch {
      setCopied(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- 가게마다 바뀌는 아이콘(서버가 만든 이미지) */}
      <img src={iconPath(tenant, config.iconAt, 192)} alt="" width={96} height={96} className="rounded-[22px]" />
      <h1 className="font-serif text-[26px]">{config.name}</h1>

      <div className="flex w-full flex-col gap-3">
        {standalone || installed ? (
          <a className="flex h-12 items-center justify-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night" href={open}>
            열기
          </a>
        ) : kind.kind === "inapp" ? (
          <>
            {escape ? (
              <a className="flex h-12 items-center justify-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night" href={escape}>
                {kind.os === "ios" ? "Safari로 열기" : "브라우저로 열기"}
              </a>
            ) : (
              <Steps steps={["··· / 공유", kind.os === "ios" ? "Safari로 열기" : "다른 브라우저로 열기"]} />
            )}
            <Button tone="quiet" onClick={copy}>
              {copied ? "복사됨" : "링크 복사"}
            </Button>
          </>
        ) : prompt ? (
          <Button onClick={install}>앱 설치</Button>
        ) : kind.os === "ios" ? (
          <Steps steps={["공유 ⬆︎", "홈 화면에 추가"]} />
        ) : (
          <Steps steps={["메뉴 ⋮", "홈 화면에 추가"]} />
        )}
        {!(standalone || installed) && (
          <a className="py-2 text-[14px] text-muted" href={open}>
            설치 없이 열기
          </a>
        )}
      </div>
    </main>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="flex items-center justify-center gap-2 text-[15px]">
      {steps.map((step, i) => (
        <li key={step} className="flex items-center gap-2">
          {i > 0 && <span className="text-muted">→</span>}
          <span className="rounded-full border border-line px-4 py-2">{step}</span>
        </li>
      ))}
    </ol>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center font-serif text-[22px] text-muted">{children}</div>;
}
