"use client";

import { ApiError } from "@community/core/api.ts";
import { apiUrl } from "@community/core/apiBase.ts";

/** 운영자 화면들(/ops, /build)이 같이 쓰는 것: 운영자 키(이 탭에만)와 /api/ops 부르기. */
const KEY_STORE = "ops-key";

/** 운영자 키 — 이 탭(sessionStorage)에만. 서버 미리 그리기에는 없음(null). */
const keyListeners = new Set<() => void>();
export const keyStore = {
  subscribe(listener: () => void) {
    keyListeners.add(listener);
    return () => keyListeners.delete(listener);
  },
  read: () => sessionStorage.getItem(KEY_STORE),
  set(value: string | null) {
    if (value) sessionStorage.setItem(KEY_STORE, value);
    else sessionStorage.removeItem(KEY_STORE);
    for (const listener of keyListeners) listener();
  },
};

export async function ops<T>(key: string, body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl("/api/ops"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-ops-key": key },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError("NETWORK", 0);
  }
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? "UNKNOWN", response.status, data as Record<string, unknown>);
  return data;
}

