import Link from "next/link";
import type { PublicTenantConfig } from "@/lib/server/tenantConfig";
import { logoFor } from "@/lib/brandLogo";
import { BrandMark } from "../BrandMark";

/**
 * 웹 공개 페이지 틀(서버 화면): 가게 색을 얹고, 위에 가게 이름 · 프로젝트 찾기 · 앱 받기 · 로그인.
 * 앱(/)·설치(/install)로 가는 링크는 <a>(전체 새로 열기) — 앱이 주소의 ?card를 처음 그릴 때 읽는다.
 */
export function WebShell({
  config,
  home,
  app,
  install,
  search,
  children,
}: {
  config: PublicTenantConfig;
  home: string;
  app: string;
  install: string;
  /** 찾기 칸(둘러보기에서만): 지금 찾는 말과 함께 보낼 숨은 값(t·분류·정렬). */
  search?: { q: string; hidden: Record<string, string> };
  children: React.ReactNode;
}) {
  const logo = logoFor(config.name);
  const style = Object.fromEntries(Object.entries(config.colors).map(([k, v]) => [`--${k}`, v])) as React.CSSProperties;
  return (
    <div style={style} className="min-h-dvh bg-night text-ink">
      <header className="sticky top-0 z-10 border-b border-line bg-night/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5">
          <Link href={home} className="flex shrink-0 items-center gap-2 text-[21px] font-bold tracking-tight">
            {logo && <BrandMark src={logo.mark} size={28} />}
            {config.name}
          </Link>
          {search && (
            <form action="/w" method="get" role="search" className="flex h-10 min-w-0 max-w-md flex-1 items-center gap-2 rounded-full border border-line bg-surface px-4">
              {Object.entries(search.hidden).map(([k, v]) => (
                <input key={k} type="hidden" name={k} value={v} />
              ))}
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-muted">
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-4-4" />
              </svg>
              <input
                name="q"
                defaultValue={search.q}
                aria-label="프로젝트 찾기"
                placeholder="프로젝트 찾기"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted"
              />
            </form>
          )}
          <div className="ml-auto flex shrink-0 gap-2">
            <a href={install} className="hidden h-10 items-center rounded-full border border-line px-4 text-[14px] sm:flex">
              앱 받기
            </a>
            <a href={app} className="flex h-10 items-center rounded-full bg-marigold px-4 text-[14px] font-semibold text-night">
              로그인
            </a>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 pb-16">{children}</main>
    </div>
  );
}
