import { randomBytes, randomInt } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvListPush, kvListRange, kvListRemove, kvListTrim, kvSetJson, kvSetJsonIfAbsent, kvZAdd, kvZRem, kvZRevRange } from "./kv.ts";
import { addCredits, isWalletId } from "./creditStore.ts";
import { isTenantId, runWithTenant } from "./tenant.ts";

/**
 * 무통장입금 충전 — PG 없이 서비스 주인 통장으로 이체받고, 입금이 확인되면 크레딧 지갑(creditStore)에 넣는다.
 *
 * 흐름: 충전 신청(createDeposit) → 사용자가 안내된 금액을 이체 → 확인되면 addCredits.
 * 확인은 두 길이다.
 *   - 운영자가 은행 앱을 보고 "입금 확인"(confirmDeposit, via "ops")
 *   - 입금 알림(알림 서비스 웹훅·휴대폰 알림 전달)이 들어오면 금액으로 맞춰 자동 확인(matchDeposit, via "hook")
 *
 * 누구 입금인지는 **금액 끝자리**로 가린다. 열린 신청마다 금액이 서로 다르게(가격 − 1~99원) 안내하므로,
 * 같은 통장에 여러 사람이 넣어도 금액만 보고 신청을 찾는다. 입금자명 코드(4자리)는 사람이 볼 때 돕는 표시.
 *
 * 돈은 서비스 주인 통장 하나로 들어오므로 저장 키는 가게를 가리지 않는다(이름공간 `deposit`은 TENANT_SCOPED가 아님).
 * 신청마다 가게를 적어 두고, 확인할 때 그 가게 안에서 크레딧을 넣는다.
 *
 *   deposit:v1:req:<id>                  신청(JSON)                                  180일
 *   deposit:v1:open                      열린 신청(ZSET, 점수 = 기한)
 *   deposit:v1:amt:<금액>                 그 금액을 쓰는 열린 신청 id                  기한 + 1시간
 *   deposit:v1:wallet:<가게>:<지갑>        그 지갑의 신청(ZSET, 점수 = 신청 시각)
 *   deposit:v1:done:<id>                 크레딧을 넣었다는 표시(두 번 넣지 않게)       180일
 *   deposit:v1:stray                     어느 신청과도 안 맞은 입금(목록, 최근 100개)  90일
 */

const KEEP_SECONDS = 180 * 24 * 60 * 60;
const STRAY_SECONDS = 90 * 24 * 60 * 60;
const HOUR_MS = 60 * 60 * 1000;
export const DEPOSIT_HOURS = 72;
/** 지갑 하나에 동시에 열어 둘 수 있는 신청 수. */
export const OPEN_PER_WALLET = 3;
const MAX_SUFFIX = 99;

const reqKey = (id: string) => `deposit:v1:req:${id}`;
const amtKey = (amount: number) => `deposit:v1:amt:${amount}`;
const walletKey = (tenant: string, wallet: string) => `deposit:v1:wallet:${tenant}:${wallet}`;
const doneKey = (id: string) => `deposit:v1:done:${id}`;
const OPEN_KEY = "deposit:v1:open";
const STRAY_KEY = "deposit:v1:stray";

export type DepositStatus = "open" | "paid" | "cancelled" | "expired";

export type DepositRequest = {
  id: string;
  tenant: string;
  wallet: string;
  /** 넣어 줄 크레딧. */
  credits: number;
  /** 상품 가격(원). */
  price: number;
  /** 실제로 이체할 금액(원) = 가격 − 끝자리. 열린 신청끼리 겹치지 않는다. */
  amount: number;
  /** 입금자명 뒤에 붙여 달라고 안내하는 4자리. */
  code: string;
  /** 신청한 계정. */
  by: string;
  at: number;
  expiresAt: number;
  status: DepositStatus;
  doneAt?: number;
  via?: "ops" | "hook";
};

/** 안 맞은 입금 한 건. raw = 받은 알림 글(앞 200자). */
export type StrayDeposit = { amount: number | null; name: string; at: number; raw: string };

export type DepositCreate =
  | { ok: true; request: DepositRequest }
  | { ok: false; error: "BAD_INPUT" | "TOO_MANY_OPEN" | "DEPOSIT_BUSY" };

function whole(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function isDepositId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]{12,32}$/.test(value);
}

/** 기한이 지난 열린 신청을 "expired"로 돌리고 금액 자리를 비운다. */
async function sweep(now: number): Promise<void> {
  const rows = await kvZRevRange(OPEN_KEY, 0, -1);
  const late = rows.filter((row) => row.score <= now).map((row) => row.member);
  for (const id of late) {
    const request = await kvGetJson<DepositRequest>(reqKey(id));
    await kvZRem(OPEN_KEY, id);
    if (!request || request.status !== "open") continue;
    await releaseAmount(request);
    await kvSetJson(reqKey(id), { ...request, status: "expired" }, KEEP_SECONDS);
  }
}

async function releaseAmount(request: DepositRequest): Promise<void> {
  const holder = await kvGetJson<string>(amtKey(request.amount));
  if (holder === request.id) await kvDelete([amtKey(request.amount)]);
}

/** 그 지갑의 신청(최근 것부터, 최대 limit개). 기한 지난 것은 expired로 보인다. */
export async function walletDeposits(tenant: string, wallet: string, now = Date.now(), limit = 10): Promise<DepositRequest[]> {
  if (!isTenantId(tenant) || !isWalletId(wallet)) return [];
  await sweep(now);
  const rows = await kvZRevRange(walletKey(tenant, wallet), 0, Math.max(0, limit - 1));
  const found = await kvGetJsonMany<DepositRequest>(rows.map((row) => reqKey(row.member)));
  return found.filter((r): r is DepositRequest => r !== null);
}

/**
 * 충전 신청. 금액은 가격에서 1~99원을 뺀 값 중 지금 열린 신청이 안 쓰는 것.
 * 다 차 있으면 DEPOSIT_BUSY(열린 신청 99건 이상 — 그때는 기한이 지나거나 확인될 때까지 기다림).
 */
export async function createDeposit(input: { tenant: string; wallet: string; credits: number; price: number; by: string }, now = Date.now(), hours = DEPOSIT_HOURS): Promise<DepositCreate> {
  const credits = whole(input.credits);
  const price = whole(input.price);
  if (!isTenantId(input.tenant) || !isWalletId(input.wallet) || credits === 0 || price < 1000 || price > 10_000_000 || typeof input.by !== "string" || !input.by) {
    return { ok: false, error: "BAD_INPUT" };
  }
  const mine = await walletDeposits(input.tenant, input.wallet, now, 20);
  if (mine.filter((r) => r.status === "open").length >= OPEN_PER_WALLET) return { ok: false, error: "TOO_MANY_OPEN" };

  const id = randomBytes(9).toString("hex");
  const expiresAt = now + Math.max(1, hours) * HOUR_MS;
  const lockSeconds = Math.ceil((expiresAt - now) / 1000) + 3600;
  // 끝자리를 무작위 순서로 시도한다(앞번호만 계속 쓰이지 않게).
  const suffixes = Array.from({ length: MAX_SUFFIX }, (_, i) => i + 1);
  for (let i = suffixes.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [suffixes[i], suffixes[j]] = [suffixes[j], suffixes[i]];
  }
  let amount = 0;
  for (const suffix of suffixes) {
    if (await kvSetJsonIfAbsent(amtKey(price - suffix), id, lockSeconds)) {
      amount = price - suffix;
      break;
    }
  }
  if (amount === 0) return { ok: false, error: "DEPOSIT_BUSY" };

  const request: DepositRequest = {
    id,
    tenant: input.tenant,
    wallet: input.wallet,
    credits,
    price,
    amount,
    code: String(randomInt(10000)).padStart(4, "0"),
    by: input.by,
    at: now,
    expiresAt,
    status: "open",
  };
  await kvSetJson(reqKey(id), request, KEEP_SECONDS);
  await kvZAdd(OPEN_KEY, expiresAt, id);
  await kvZAdd(walletKey(input.tenant, input.wallet), now, id);
  return { ok: true, request };
}

export async function readDeposit(id: string): Promise<DepositRequest | null> {
  return isDepositId(id) ? kvGetJson<DepositRequest>(reqKey(id)) : null;
}

/** 열린 신청 전부(기한 가까운 것부터). */
export async function openDeposits(now = Date.now()): Promise<DepositRequest[]> {
  await sweep(now);
  const rows = await kvZRevRange(OPEN_KEY, 0, -1);
  const found = await kvGetJsonMany<DepositRequest>(rows.map((row) => reqKey(row.member)));
  return found.filter((r): r is DepositRequest => r !== null && r.status === "open").sort((a, b) => a.expiresAt - b.expiresAt);
}

export type DepositConfirm =
  | { ok: true; request: DepositRequest; balance: number }
  | { ok: false; error: "NOT_FOUND" | "ALREADY_PAID" };

/**
 * 입금 확인 → 그 가게의 지갑에 크레딧을 넣는다. 한 신청에 한 번만.
 * 운영자는 기한이 지났거나 취소된 신청도 확인할 수 있다(늦게 들어온 입금). 웹훅은 열린 신청만 맞춘다.
 */
export async function confirmDeposit(id: string, via: "ops" | "hook", now = Date.now()): Promise<DepositConfirm> {
  const request = await readDeposit(id);
  if (!request) return { ok: false, error: "NOT_FOUND" };
  if (request.status === "paid") return { ok: false, error: "ALREADY_PAID" };
  if (via === "hook" && request.status !== "open") return { ok: false, error: "NOT_FOUND" };
  if (!(await kvSetJsonIfAbsent(doneKey(id), now, KEEP_SECONDS))) return { ok: false, error: "ALREADY_PAID" };
  const balance = await runWithTenant(request.tenant, () => addCredits(request.wallet, request.credits));
  const paid: DepositRequest = { ...request, status: "paid", doneAt: now, via };
  await kvSetJson(reqKey(id), paid, KEEP_SECONDS);
  await kvZRem(OPEN_KEY, id);
  await releaseAmount(request);
  return { ok: true, request: paid, balance };
}

/** 신청 취소(신청한 사람 또는 운영자). 열린 것만. */
export async function cancelDeposit(id: string, now = Date.now()): Promise<DepositRequest | null> {
  const request = await readDeposit(id);
  if (!request || request.status !== "open") return null;
  const cancelled: DepositRequest = { ...request, status: "cancelled", doneAt: now };
  await kvSetJson(reqKey(id), cancelled, KEEP_SECONDS);
  await kvZRem(OPEN_KEY, id);
  await releaseAmount(request);
  return cancelled;
}

export type DepositMatch = { matched: true; request: DepositRequest } | { matched: false; stray: StrayDeposit };

/**
 * 들어온 입금 한 건을 열린 신청과 맞춘다(금액이 같으면 그 신청). 맞으면 바로 크레딧을 넣고,
 * 안 맞으면 "안 맞은 입금"에 남겨 운영자가 본다.
 */
export async function matchDeposit(input: { amount: number | null; name?: string; raw?: string }, now = Date.now()): Promise<DepositMatch> {
  await sweep(now);
  const amount = input.amount === null ? 0 : whole(input.amount);
  if (amount > 0) {
    const id = await kvGetJson<string>(amtKey(amount));
    if (id) {
      const done = await confirmDeposit(id, "hook", now);
      if (done.ok) return { matched: true, request: done.request };
    }
  }
  const stray: StrayDeposit = {
    amount: amount || null,
    name: (input.name ?? "").slice(0, 40),
    at: now,
    raw: (input.raw ?? "").slice(0, 200),
  };
  await kvListPush(STRAY_KEY, [JSON.stringify(stray)], STRAY_SECONDS);
  await kvListTrim(STRAY_KEY, 100);
  return { matched: false, stray };
}

/** 안 맞은 입금(최근 것부터). */
export async function strayDeposits(): Promise<StrayDeposit[]> {
  const rows = await kvListRange(STRAY_KEY);
  return rows
    .map((row) => {
      try {
        return JSON.parse(row) as StrayDeposit;
      } catch {
        return null;
      }
    })
    .filter((row): row is StrayDeposit => row !== null)
    .reverse();
}

/** 안 맞은 입금 한 건 지우기(운영자가 처리한 뒤). at·raw가 같은 줄을 지운다. */
export async function dismissStray(at: number, raw: string): Promise<void> {
  const rows = await kvListRange(STRAY_KEY);
  for (const row of rows) {
    try {
      const stray = JSON.parse(row) as StrayDeposit;
      if (stray.at === at && stray.raw === raw) await kvListRemove(STRAY_KEY, row);
    } catch {
      // 깨진 줄은 그대로 둔다.
    }
  }
}

const STOP_WORDS = new Set(["입금", "출금", "잔액", "이체", "원", "보냈어요", "보냄", "입금완료", "알림", "web발신", "국외발신",
  "신한", "국민", "kb", "우리", "하나", "농협", "nh", "기업", "ibk", "카카오뱅크", "토스뱅크", "케이뱅크", "토스", "sc제일", "새마을", "우체국", "수협", "부산", "대구", "경남", "광주", "전북", "제주"]);

/**
 * 은행 입금 알림 글(문자·푸시) → 금액·입금자명. 은행마다 모양이 달라서 넉넉하게 읽는다.
 * 금액: "입금" 뒤 첫 숫자(잔액 숫자는 뺌). "입금"이 없으면 "원"이 붙은 첫 숫자(예: "홍길동님이 4,963원을 보냈어요").
 * 출금만 있는 글이면 null. 이름은 표시용 — 맞추기는 금액으로 한다.
 */
export function parseDepositText(text: string): { amount: number | null; name: string } {
  const clean = text.replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean.includes("입금") && !/보냈|받았/.test(clean)) return { amount: null, name: "" };
  if (clean.includes("출금") && !clean.includes("입금")) return { amount: null, name: "" };
  const numbers = [...clean.matchAll(/(잔액\s*:?\s*)?(\d{1,3}(?:,\d{3})+|\d+)(\s*원)?/g)]
    .filter((m) => !m[1])
    .map((m) => ({ index: m.index ?? 0, value: Number(m[2].replace(/,/g, "")), won: Boolean(m[3]), comma: m[2].includes(",") }));
  const after = clean.indexOf("입금");
  let amount: number | null = null;
  if (after >= 0) {
    const next = numbers.find((n) => n.index > after && (n.comma || n.won || n.value >= 100));
    amount = next?.value ?? null;
  }
  if (amount === null) amount = numbers.find((n) => n.won)?.value ?? null;

  const name =
    clean
      .split(/[\s|·,]+/)
      .map((token) => token.replace(/(님이|님께서|님)$/, ""))
      .find((token) => /^[가-힣A-Za-z][가-힣A-Za-z0-9]{0,19}$/.test(token) && !STOP_WORDS.has(token.toLowerCase()) && !/^(잔액|입금|출금)/.test(token) && !/원(을|이)?$/.test(token)) ?? "";
  return { amount: amount && amount > 0 ? amount : null, name };
}
