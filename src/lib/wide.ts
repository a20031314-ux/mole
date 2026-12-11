"use client";

import { useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";

/**
 * PC 넓은 화면인가 — 웹 브라우저이고 폭이 WIDE_MIN 이상일 때만.
 * 앱(Capacitor)과 휴대폰 폭은 늘 false라 지금 화면 그대로 쓴다.
 * 넓은 화면에서 바뀌는 것: 하단 탭 → 왼쪽 아이콘 막대(App), 시트 → 오른쪽 옆 칸(ui Sheet),
 * 프로젝트 방 → 내 프로젝트 목록 · 가운데 · 의견 옆 칸(ideas/Room).
 */
export const WIDE_MIN = 1024;
/** 넓은 화면 왼쪽 메뉴 폭(px) — 프로젝트 방처럼 화면 전체를 덮는 칸은 이만큼 비워 메뉴를 남긴다. */
export const RAIL_W = 220;
const QUERY = `(min-width: ${WIDE_MIN}px)`;

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const list = window.matchMedia(QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

function read(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  if (Capacitor.isNativePlatform()) return false;
  return window.matchMedia(QUERY).matches;
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
