import { authHeaders } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import { Capacitor } from "@capacitor/core";
import { brand } from "../../../brand.config.ts";
import { iconPath, manifestPath } from "../install.ts";
import { MODULE_DEFAULTS } from "../modules.ts";
import type { PublicTenantConfig } from "../server/tenantConfig.ts";

/**
 * 앱 쪽 가게 설정 — 처음에 한 번 /api/tenant에서 받아 기억하고, 색·제목을 화면에 입힌다.
 * 받기 전·못 받으면(오프라인) brand.config.ts 기본값. 없는 가게면 state "missing".
 */
export type TenantState =
  | { state: "loading"; config: PublicTenantConfig }
  | { state: "ready"; config: PublicTenantConfig }
  | { state: "missing"; config: PublicTenantConfig };

export const DEFAULT_CONFIG: PublicTenantConfig = {
  id: clientTenant() ?? "main",
  name: brand.name,
  description: brand.description,
  headline: [...brand.headline],
  themeColor: brand.themeColor,
  colors: {},
  modules: { ...MODULE_DEFAULTS },
  iconAt: null,
  kind: "default",
  demo: false,
  ideasCategories: false,
  guest: false,
};

let current: TenantState = { state: "loading", config: DEFAULT_CONFIG };
const listeners = new Set<() => void>();
let started = false;

function set(next: TenantState) {
  current = next;
  for (const listener of listeners) listener();
}

/** 색 토큰(brand.css의 --night 등)·창 제목·상단 막대 색을 가게 값으로. */
function applyBrand(config: PublicTenantConfig, install: boolean) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const [token, value] of Object.entries(config.colors)) root.style.setProperty(`--${token}`, value);
  document.title = config.name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", config.themeColor);
  applyInstall(config, install);
}

/** <head>에 rel 링크를 하나만 두고 주소를 바꾼다. */
function setLink(rel: string, href: string, sizes?: string) {
  let link = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }
  if (sizes) link.sizes.value = sizes;
  if (link.getAttribute("href") !== href) link.href = href;
}

/**
 * 홈 화면 설치(웹에서만): 가게별 설치 설정·아이콘 링크를 걸고, 설치 조건인 서비스 워커(public/sw.js)를 등록한다.
 * 앱(Capacitor) 안에서는 하지 않는다 — 이미 설치된 앱이다.
 */
function applyInstall(config: PublicTenantConfig, install: boolean) {
  if (Capacitor.isNativePlatform()) return;
  const tenant = clientTenant();
  // 학부모 링크·공개 대진표처럼 앱이 아닌 화면은 설치 설정을 걸지 않는다(설치하면 그 화면이 아니라 앱 로그인이 열려서).
  if (install) setLink("manifest", manifestPath(tenant));
  else document.head.querySelector('link[rel="manifest"]')?.remove();
  setLink("apple-touch-icon", iconPath(tenant, config.iconAt, 180), "180x180");
  let title = document.head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
  if (!title) {
    title = document.createElement("meta");
    title.name = "apple-mobile-web-app-title";
    document.head.appendChild(title);
  }
  title.content = config.name;
  if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }
}

/** install=false: 홈 화면 설치 안내를 띄우지 않는 화면(학부모 링크·공개 링크). 서비스 워커(알림)는 그대로 등록. */
export async function loadTenantConfig({ install = true }: { install?: boolean } = {}): Promise<void> {
  if (started) return;
  started = true;
  try {
    const response = await fetch(apiUrl("/api/tenant"), { headers: authHeaders() });
    if (response.status === 404) {
      set({ state: "missing", config: DEFAULT_CONFIG });
      return;
    }
    const data = (await response.json()) as { tenant?: PublicTenantConfig };
    const config = data.tenant ?? DEFAULT_CONFIG;
    applyBrand(config, install);
    set({ state: "ready", config });
  } catch {
    set({ state: "ready", config: DEFAULT_CONFIG });
  }
}

export function subscribeTenant(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readTenantState(): TenantState {
  return current;
}

const SERVER_STATE: TenantState = { state: "loading", config: DEFAULT_CONFIG };
export function serverTenantState(): TenantState {
  return SERVER_STATE;
}
