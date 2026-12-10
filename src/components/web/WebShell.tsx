import Link from "next/link";
import type { PublicTenantConfig } from "@/lib/server/tenantConfig";

/**
 * 웹 공개 페이지 틀(서버 화면): 가게 색을 얹고, 위에 가게 이름 · 앱 받기, 아래에 본문.
 * 앱(하단 탭)과 달리 주소로 들어오는 첫 화면이라 넓은 화면에서도 가운데 한 줄로.
 * 앱(/)·설치(/install)로 가는 링크는 <a>(전체 새로 열기) — 앱이 주소의 ?card를 처음 그릴 때 읽는다.
 */
export function WebShell({ config, home, install, children }: { config: PublicTenantConfig; home: string; install: string; children: React.ReactNode }) {
  const style = Object.fromEntries(Object.entries(config.colors).map(([k, v]) => [`--${k}`, v])) as React.CSSProperties;
  return (
    <div style={style} className="min-h-dvh bg-night text-ink">
      <header className="sticky top-0 z-10 border-b border-line bg-night/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-5">
          <Link href={home} className="min-w-0 flex-1 truncate text-[17px] font-semibold">
            {config.name}
          </Link>
          <a href={install} className="shrink-0 rounded-full border border-line px-3.5 py-1.5 text-[13px]">
            앱 받기
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-5 pb-32">{children}</main>
    </div>
  );
}

/** 역할 자리: 찬 자리는 채운 점, 빈 자리는 빈 점. */
export function Seats({ roles, size = "sm" }: { roles: { name: string; need: number; filled: number }[]; size?: "sm" | "lg" }) {
  return (
    <ul className={`flex flex-wrap ${size === "lg" ? "gap-2.5" : "gap-2"}`}>
      {roles.map((r) => {
        const open = Math.max(0, r.need - r.filled);
        return (
          <li
            key={r.name}
            className={`flex items-center gap-2 rounded-full border ${open > 0 ? "border-marigold/70" : "border-line"} ${size === "lg" ? "px-3.5 py-2 text-[15px]" : "px-3 py-1 text-[13px]"}`}
          >
            <span className={open > 0 ? "text-ink" : "text-muted"}>{r.name}</span>
            <span aria-label={`${r.need}자리 중 ${r.filled}자리 참`} className="flex gap-1">
              {Array.from({ length: r.need }, (_, i) => (
                <span key={i} className={`h-2 w-2 rounded-full ${i < r.filled ? "bg-muted" : "border border-marigold"}`} />
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
