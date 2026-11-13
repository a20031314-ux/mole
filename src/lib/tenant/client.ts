import { authHeaders } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";
import { clientTenant } from "@community/core/tenantClient.ts";
import { brand } from "../../../brand.config.ts";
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
};

let current: TenantState = { state: "loading", config: DEFAULT_CONFIG };
const listeners = new Set<() => void>();
let started = false;

function set(next: TenantState) {
  current = next;
  for (const listener of listeners) listener();
}

/** 색 토큰(brand.css의 --night 등)·창 제목·상단 막대 색을 가게 값으로. */
function applyBrand(config: PublicTenantConfig) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const [token, value] of Object.entries(config.colors)) root.style.setProperty(`--${token}`, value);
  document.title = config.name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", config.themeColor);
}

export async function loadTenantConfig(): Promise<void> {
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
    applyBrand(config);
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
