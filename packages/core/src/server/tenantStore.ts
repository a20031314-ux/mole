import { kvDelete, kvGetJson, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRem, kvZRevRange } from "./kv.ts";
import { DEFAULT_TENANT, isTenantId } from "./tenant.ts";

/**
 * 가게(테넌트) 목록과 가게별 설정 — 서비스 전체 키(가게 접두어 없음).
 *
 *   tenant:v1:<가게>            가게 설정(TenantRecord)
 *   tenant:v1:index             가게 목록(점수 = 만든 시각)
 *   tenant:v1:member:<계정>     이 계정이 쓴 가게들(점수 = 마지막 사용) — 계정 삭제 때 가게마다 정리하려고
 *   tenant:v1:members:<가게>    이 가게를 쓴 계정들(점수 = 마지막 사용) — 가게 관리자 회원 목록
 *   tenant:v1:icon:<가게>       가게 아이콘(data URL 문자열) — 홈 화면 앱 아이콘. 가게 설정과 따로 둬서 매 요청 설정 읽기를 가볍게
 *
 * 기본 가게(main)는 저장하지 않아도 있다 — 설정이 없으면 앱의 brand.config.ts 값을 쓴다.
 */

/** 가게가 바꿀 수 있는 브랜드. 비운 칸은 앱 기본값(brand.config.ts). */
export type TenantBrand = {
  name?: string;
  description?: string;
  headline?: string[];
  themeColor?: string;
  /** src/brand.css 토큰 이름 → 색(#rrggbb). 정해진 토큰만 받는다(TENANT_COLOR_TOKENS). */
  colors?: Record<string, string>;
};

export type TenantRecord = {
  id: string;
  brand: TenantBrand;
  /** 모듈 id → 켬/끔. 없는 모듈은 앱 기본값. */
  modules: Record<string, boolean>;
  /** 모듈별 설정값(예: 하루 좋아요 수). */
  settings: Record<string, Record<string, number | string | boolean>>;
  /** 가게 관리자 계정 id. */
  owners: string[];
  createdAt: number;
  updatedAt: number;
  /** 운영자가 멈춘 가게 — 요청을 받지 않는다. */
  disabled?: boolean;
  /** 가게 아이콘을 마지막으로 바꾼 시각(아이콘 주소의 버전). 없으면 아이콘 안 올림 → 기본 아이콘. */
  iconAt?: number;
};

export const TENANT_COLOR_TOKENS = ["night", "surface", "line", "ink", "muted", "marigold", "rose"] as const;

const recordKey = (id: string) => `tenant:v1:${id}`;
const INDEX_KEY = "tenant:v1:index";
const iconKey = (id: string) => `tenant:v1:icon:${id}`;
const memberKey = (accountId: string) => `tenant:v1:member:${accountId}`;
const membersKey = (tenant: string) => `tenant:v1:members:${tenant}`;

const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
const shortText = (value: unknown, max: number): string | undefined =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined;

/** 들어온 브랜드 값을 정해진 모양으로만 남긴다(모르는 칸·잘못된 색은 버림). */
export function cleanBrand(input: unknown): TenantBrand {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const brand: TenantBrand = {};
  const name = shortText(raw.name, 40);
  if (name) brand.name = name;
  const description = shortText(raw.description, 160);
  if (description) brand.description = description;
  if (Array.isArray(raw.headline)) {
    const lines = raw.headline.map((line) => shortText(line, 24)).filter((line): line is string => Boolean(line)).slice(0, 4);
    if (lines.length) brand.headline = lines;
  }
  if (isColor(raw.themeColor)) brand.themeColor = raw.themeColor.toLowerCase();
  if (raw.colors && typeof raw.colors === "object") {
    const colors: Record<string, string> = {};
    for (const token of TENANT_COLOR_TOKENS) {
      const value = (raw.colors as Record<string, unknown>)[token];
      if (isColor(value)) colors[token] = value.toLowerCase();
    }
    if (Object.keys(colors).length) brand.colors = colors;
  }
  return brand;
}

export async function readTenant(id: string): Promise<TenantRecord | null> {
  if (!isTenantId(id)) return null;
  return kvGetJson<TenantRecord>(recordKey(id));
}

/**
 * 이 가게가 요청을 받을 수 있나. 기본 가게는 늘 된다.
 * 매 요청마다 저장소를 읽지 않게 한 인스턴스 안에서 잠깐(30초) 기억한다 — 멈춘 가게는 그 안에 반영된다.
 */
const openCache = new Map<string, { open: boolean; at: number }>();
const OPEN_CACHE_MS = 30_000;

export async function tenantIsOpen(id: string, now = Date.now()): Promise<boolean> {
  if (id === DEFAULT_TENANT) return true;
  if (!isTenantId(id)) return false;
  const cached = openCache.get(id);
  if (cached && now - cached.at < OPEN_CACHE_MS) return cached.open;
  const record = await readTenant(id);
  const open = Boolean(record && !record.disabled);
  openCache.set(id, { open, at: now });
  return open;
}

/** 테스트·운영자 작업 뒤 바로 반영되게. */
export function forgetTenantCache(id?: string) {
  if (id) openCache.delete(id);
  else openCache.clear();
}

export type CreateTenant =
  | { ok: true; tenant: TenantRecord }
  | { ok: false; error: "BAD_ID" | "RESERVED" | "TAKEN" };

const RESERVED = new Set([DEFAULT_TENANT, "www", "api", "admin", "ops", "app", "static", "assets"]);

/** 새 가게. 같은 id는 한 번만(SET NX). */
export async function createTenant(input: {
  id: string;
  brand?: unknown;
  modules?: Record<string, boolean>;
  settings?: Record<string, Record<string, number | string | boolean>>;
  owners?: string[];
  now?: number;
}): Promise<CreateTenant> {
  const id = input.id.trim().toLowerCase();
  if (!isTenantId(id)) return { ok: false, error: "BAD_ID" };
  if (RESERVED.has(id)) return { ok: false, error: "RESERVED" };
  const now = input.now ?? Date.now();
  const tenant: TenantRecord = {
    id,
    brand: cleanBrand(input.brand),
    modules: { ...(input.modules ?? {}) },
    settings: { ...(input.settings ?? {}) },
    owners: [...new Set(input.owners ?? [])],
    createdAt: now,
    updatedAt: now,
  };
  if (!(await kvSetJsonIfAbsent(recordKey(id), tenant))) return { ok: false, error: "TAKEN" };
  await kvZAdd(INDEX_KEY, now, id);
  forgetTenantCache(id);
  return { ok: true, tenant };
}

/** 가게 설정 고치기. 브랜드는 통째로 바꾸고, 모듈·설정은 준 칸만 덮는다. */
export async function updateTenant(
  id: string,
  change: {
    brand?: unknown;
    modules?: Record<string, boolean>;
    settings?: Record<string, Record<string, number | string | boolean>>;
    owners?: string[];
    disabled?: boolean;
  },
  now = Date.now(),
): Promise<TenantRecord | null> {
  const current = await readTenant(id);
  if (!current) return null;
  const next: TenantRecord = {
    ...current,
    brand: change.brand === undefined ? current.brand : cleanBrand(change.brand),
    modules: { ...current.modules, ...(change.modules ?? {}) },
    settings: { ...current.settings, ...(change.settings ?? {}) },
    owners: change.owners ? [...new Set(change.owners)] : current.owners,
    disabled: change.disabled ?? current.disabled,
    updatedAt: now,
  };
  await kvSetJson(recordKey(id), next);
  forgetTenantCache(id);
  return next;
}

// ── 가게 아이콘 ─────────────────────────────────────

/** data URL 최대 길이(약 150KB 이미지). 화면에서 512×512로 줄여 올린다. */
export const TENANT_ICON_MAX_CHARS = 200_000;
const ICON_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** 올린 아이콘이 받을 수 있는 모양인가(png·jpeg·webp data URL, 크기 제한). */
export function cleanIcon(input: unknown): string | null {
  if (typeof input !== "string" || input.length > TENANT_ICON_MAX_CHARS) return null;
  return ICON_DATA_URL.test(input) ? input : null;
}

/** data URL → 바이트와 형식. 잘못된 값이면 null. */
export function decodeIcon(dataUrl: string): { type: string; bytes: Uint8Array } | null {
  const clean = cleanIcon(dataUrl);
  if (!clean) return null;
  const comma = clean.indexOf(",");
  const type = clean.slice(5, clean.indexOf(";"));
  return { type, bytes: Uint8Array.from(Buffer.from(clean.slice(comma + 1), "base64")) };
}

export async function readTenantIcon(id: string): Promise<string | null> {
  if (!isTenantId(id)) return null;
  return cleanIcon(await kvGetJson<string>(iconKey(id)));
}

export type SetTenantIcon = { ok: true; tenant: TenantRecord } | { ok: false; error: "NOT_FOUND" | "BAD_ICON" };

/** 아이콘 올리기(dataUrl) 또는 지우기(null). 가게 설정의 iconAt을 같이 바꾼다. */
export async function setTenantIcon(id: string, dataUrl: string | null, now = Date.now()): Promise<SetTenantIcon> {
  const current = await readTenant(id);
  if (!current) return { ok: false, error: "NOT_FOUND" };
  const next: TenantRecord = { ...current, updatedAt: now };
  if (dataUrl === null) {
    await kvDelete([iconKey(id)]);
    delete next.iconAt;
  } else {
    const clean = cleanIcon(dataUrl);
    if (!clean) return { ok: false, error: "BAD_ICON" };
    await kvSetJson(iconKey(id), clean);
    next.iconAt = now;
  }
  await kvSetJson(recordKey(id), next);
  forgetTenantCache(id);
  return { ok: true, tenant: next };
}

export async function listTenants(limit = 200): Promise<TenantRecord[]> {
  const rows = await kvZRevRange(INDEX_KEY, 0, limit - 1);
  const records = await Promise.all(rows.map((row) => readTenant(row.member)));
  return records.filter((record): record is TenantRecord => record !== null);
}

/** 가게 관리자인가. 기본 가게는 운영자 화면에서만 다룬다(관리자 없음). */
export function isTenantOwner(tenant: TenantRecord | null, accountId: string): boolean {
  return Boolean(tenant?.owners.includes(accountId));
}

// ── 계정이 쓴 가게 ─────────────────────────────────────

/** 한 인스턴스 안에서 같은 (계정, 가게)를 매번 쓰지 않게 — 하루에 한 번이면 충분하다. */
const memberSeen = new Map<string, number>();
const MEMBER_REFRESH_MS = 24 * 60 * 60 * 1000;

export async function noteTenantMember(accountId: string, tenant: string, now = Date.now()): Promise<void> {
  const seenKey = `${accountId}|${tenant}`;
  const last = memberSeen.get(seenKey);
  if (last && now - last < MEMBER_REFRESH_MS) return;
  memberSeen.set(seenKey, now);
  await kvZAdd(memberKey(accountId), now, tenant);
  await kvZAdd(membersKey(tenant), now, accountId);
}

/** 이 가게를 쓴 계정(최근 쓴 순), 마지막 사용 시각과 함께. */
export async function listTenantMembers(tenant: string, limit = 200): Promise<{ id: string; lastSeen: number }[]> {
  const rows = await kvZRevRange(membersKey(tenant), 0, limit - 1);
  return rows.map((row) => ({ id: row.member, lastSeen: row.score }));
}

/** 이 계정이 쓴 가게들. 기본 가게는 늘 들어간다. */
export async function accountTenants(accountId: string): Promise<string[]> {
  const rows = await kvZRevRange(memberKey(accountId), 0, -1);
  return [...new Set([DEFAULT_TENANT, ...rows.map((row) => row.member).filter(isTenantId)])];
}

export async function forgetTenantMember(accountId: string, tenant?: string): Promise<void> {
  for (const key of [...memberSeen.keys()]) if (key.startsWith(`${accountId}|`)) memberSeen.delete(key);
  const tenants = tenant ? [tenant] : await accountTenants(accountId);
  for (const id of tenants) await kvZRem(membersKey(id), accountId);
  if (tenant) await kvZRem(memberKey(accountId), tenant);
  else await kvDelete([memberKey(accountId)]);
}
