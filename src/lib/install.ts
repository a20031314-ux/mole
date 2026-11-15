import type { PublicTenantConfig } from "./server/tenantConfig.ts";

/**
 * 홈 화면 설치(웹앱) — 가게별 설치 설정(manifest)·아이콘 주소와 앱 안 브라우저 판별.
 * 서버(라우트)와 화면이 같이 쓴다. 저장소·브라우저 API를 쓰지 않는 순수 함수만.
 *
 *   /api/tenant/manifest?t=<가게>         설치 설정(이름·색·시작 주소·아이콘)
 *   /api/tenant/icon?t=<가게>&s=<크기>&v=<버전>   아이콘(올린 것 또는 가게 색 기본 아이콘)
 *   /install?t=<가게>                      설치 안내 화면(네이버 플레이스·카톡·QR에 거는 주소)
 */

export const ICON_SIZES = [192, 512] as const;

function query(params: Record<string, string | number | null | undefined>): string {
  const pairs = Object.entries(params).filter(([, value]) => value !== null && value !== undefined && value !== "");
  return pairs.length ? `?${pairs.map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`).join("&")}` : "";
}

/** tenant는 주소에 실을 가게(?t=). 서브도메인·기본 가게면 null. */
export function iconPath(tenant: string | null, iconAt: number | null, size: number): string {
  return `/api/tenant/icon${query({ t: tenant, s: size, v: iconAt })}`;
}

export function manifestPath(tenant: string | null): string {
  return `/api/tenant/manifest${query({ t: tenant })}`;
}

export function installPath(tenant: string | null): string {
  return `/install${query({ t: tenant })}`;
}

export function appPath(tenant: string | null): string {
  return `/${query({ t: tenant })}`;
}

/** 웹 앱 설치 설정(W3C Web App Manifest). tenant가 있으면 시작 주소에 ?t=를 붙여 그 가게로 열린다. */
export function buildManifest(config: PublicTenantConfig, tenant: string | null) {
  const start = appPath(tenant);
  return {
    id: start,
    name: config.name,
    short_name: config.name.slice(0, 12),
    description: config.description,
    lang: "ko",
    start_url: start,
    scope: "/",
    display: "standalone",
    background_color: config.colors.night ?? config.themeColor,
    theme_color: config.themeColor,
    icons: ICON_SIZES.map((size) => ({
      src: iconPath(tenant, config.iconAt, size),
      sizes: `${size}x${size}`,
      type: "image/png",
      // 기본 아이콘은 가장자리까지 색이 차 있어 둥글게 잘려도 된다. 올린 아이콘은 모양을 모른다.
      purpose: config.iconAt === null ? "any maskable" : "any",
    })),
  };
}

/** 기본 아이콘에 쓸 글자 — 영문·숫자 첫 글자만(기본 글꼴에 한글이 없음). 없으면 null(무늬만). */
export function iconInitial(name: string): string | null {
  const first = name.trim().charAt(0);
  return /^[A-Za-z0-9]$/.test(first) ? first.toUpperCase() : null;
}

export type BrowserKind =
  | { kind: "inapp"; app: "kakao" | "naver" | "instagram" | "facebook" | "line" | "daum" | "other"; os: "android" | "ios" | "other" }
  | { kind: "browser"; os: "android" | "ios" | "other" };

/** 사용자 에이전트로 앱 안 브라우저(네이버·카톡 등)인지. 앱 안 브라우저는 홈 화면 설치가 안 되거나 잘 안 보인다. */
export function browserKind(userAgent: string): BrowserKind {
  const ua = userAgent;
  const os = /Android/i.test(ua) ? "android" : /iPhone|iPad|iPod/i.test(ua) ? "ios" : "other";
  const app = /KAKAOTALK/i.test(ua)
    ? "kakao"
    : /NAVER\(inapp|NAVER\//i.test(ua)
      ? "naver"
      : /Instagram/i.test(ua)
        ? "instagram"
        : /FBAN|FBAV/i.test(ua)
          ? "facebook"
          : /\bLine\//i.test(ua)
            ? "line"
            : /DaumApps/i.test(ua)
              ? "daum"
              : /; wv\)/.test(ua)
                ? "other"
                : null;
  return app ? { kind: "inapp", app, os } : { kind: "browser", os };
}

/** 앱 안 브라우저에서 바깥 브라우저로 다시 열 주소. 못 하면 null(안내만). */
export function escapeUrl(kind: BrowserKind, href: string): string | null {
  if (kind.kind !== "inapp") return null;
  // 카카오톡은 iOS·안드로이드 모두 바깥 브라우저로 여는 주소를 지원한다.
  if (kind.app === "kakao") return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
  if (kind.os === "android") {
    const url = new URL(href);
    return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(":", "")};package=com.android.chrome;end`;
  }
  return null;
}
