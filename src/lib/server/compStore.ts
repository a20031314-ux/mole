import { randomBytes } from "node:crypto";
import { kvDelete, kvGetJson, kvGetJsonMany, kvSetJson } from "@community/core/server/kv.ts";
import {
  COMP_LIMITS,
  champion,
  cleanText,
  compState,
  isDay,
  isPlayed,
  knockout,
  leagueMatches,
  makeGroups,
  parsePlayers,
  qualifiers,
  setResult,
  shuffle,
  type CompFormat,
  type CompResult,
  type CompState,
  type Competition,
  type Player,
} from "../comp/rules.ts";
import { readClasses, readStudents } from "./learnStore.ts";

/**
 * 대회 저장소 — 가게마다 따로(tenant.ts TENANT_SCOPED "comp").
 *
 *   comp:v1:list          대회 id 목록(새것부터, 60개까지)
 *   comp:v1:c:<id>        StoredComp(대회 하나 통째로 — 참가자·조·경기·결과, rev는 고칠 때마다 +1)
 *   comp:v1:share:<열쇠>  대회 id(공개 링크 — 로그인 없이 대진·순위 보기, 대회를 지우거나 링크를 바꾸면 끊김)
 *
 * 결과를 두 사람이 동시에 넣어도 덮어쓰지 않게, 바꾸는 요청은 화면이 본 rev를 같이 보낸다(다르면 STALE → 다시 읽기).
 * 참가자는 직접 적거나 학습·기록 모듈 명단에서 불러온다(반 이름 = 소속).
 */

const LIST = "comp:v1:list";
const compKey = (id: string) => `comp:v1:c:${id}`;
const shareKey = (key: string) => `comp:v1:share:${key}`;
const newId = () => randomBytes(6).toString("hex");
const newKey = () => randomBytes(24).toString("base64url");
const isKey = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{32}$/.test(value);
const FORMATS: CompFormat[] = ["knockout", "league", "groups"];

export type StoredComp = Competition & { rev: number; share: string | null };

const fail = (error: string) => ({ ok: false as const, error });
const done = <T>(value: T) => ({ ok: true as const, value });

async function readList(): Promise<string[]> {
  return (await kvGetJson<string[]>(LIST)) ?? [];
}

export async function readComp(id: unknown): Promise<StoredComp | null> {
  return typeof id === "string" && /^[a-f0-9]{12}$/.test(id) ? kvGetJson<StoredComp>(compKey(id)) : null;
}

/** 읽고 → 바꾸고 → rev+1로 저장. rev가 주어졌는데 다르면 STALE. */
async function change(id: unknown, rev: unknown, work: (comp: StoredComp) => CompResult<StoredComp>): Promise<CompResult<StoredComp>> {
  const comp = await readComp(id);
  if (!comp) return fail("NOT_FOUND");
  if (rev !== undefined && rev !== comp.rev) return fail("STALE");
  const result = work(structuredClone(comp));
  if (!result.ok) return result;
  const next = { ...result.value, rev: comp.rev + 1 };
  await kvSetJson(compKey(comp.id), next);
  return done(next);
}

export type CompSummary = { id: string; name: string; day: string; format: CompFormat; players: number; state: CompState; champion: string | null; at: number };

export async function listComps(): Promise<CompSummary[]> {
  const ids = await readList();
  const rows = await kvGetJsonMany<StoredComp>(ids.map(compKey));
  return rows.flatMap((comp) => {
    if (!comp) return [];
    const winner = champion(comp);
    return [
      {
        id: comp.id,
        name: comp.name,
        day: comp.day,
        format: comp.format,
        players: comp.players.length,
        state: compState(comp),
        champion: winner ? (comp.players.find((p) => p.id === winner)?.name ?? null) : null,
        at: comp.at,
      },
    ];
  });
}

type Settings = { name?: unknown; day?: unknown; format?: unknown; groupCount?: unknown; advance?: unknown };

function applySettings(comp: StoredComp, input: Settings): CompResult<StoredComp> {
  if (input.name !== undefined) {
    const name = cleanText(input.name, COMP_LIMITS.name);
    if (!name) return fail("NO_NAME");
    comp.name = name;
  }
  if (input.day !== undefined) comp.day = isDay(input.day) ? input.day : "";
  const setup = comp.matches.length === 0;
  if (input.format !== undefined && input.format !== comp.format) {
    if (!setup) return fail("DRAW_LOCKED");
    if (!FORMATS.includes(input.format as CompFormat)) return fail("BAD_FORMAT");
    comp.format = input.format as CompFormat;
  }
  for (const [field, max] of [
    ["groupCount", COMP_LIMITS.groups],
    ["advance", 4],
  ] as const) {
    const value = input[field];
    if (value === undefined || value === comp[field]) continue;
    if (!setup) return fail("DRAW_LOCKED");
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) return fail("BAD_NUMBER");
    comp[field] = value;
  }
  return done(comp);
}

export async function createComp(input: Settings, now = Date.now()): Promise<CompResult<StoredComp>> {
  const list = await readList();
  if (list.length >= COMP_LIMITS.comps) return fail("TOO_MANY");
  const base: StoredComp = { id: newId(), name: "", day: "", format: "knockout", groupCount: 2, advance: 2, players: [], groups: [], matches: [], at: now, rev: 0, share: null };
  const result = applySettings(base, { format: "knockout", ...input, name: input.name ?? "" });
  if (!result.ok) return result;
  await kvSetJson(compKey(base.id), result.value);
  await kvSetJson(LIST, [base.id, ...list]);
  return result;
}

export const updateComp = (id: unknown, rev: unknown, input: Settings) => change(id, rev, (comp) => applySettings(comp, input));

/** 참가자를 줄 글 그대로 바꾼다(편성 전에만). 순서 = 시드. 이름이 같고 소속이 같은 사람은 id를 이어 쓴다. */
export function setPlayers(id: unknown, rev: unknown, text: unknown) {
  return change(id, rev, (comp) => {
    if (comp.matches.length) return fail("DRAW_LOCKED");
    const old = new Map(comp.players.map((p) => [`${p.name}|${p.team}`, p.id]));
    comp.players = parsePlayers(text).map((p) => ({ id: old.get(`${p.name}|${p.team}`) ?? newId(), ...p }));
    return done(comp);
  });
}

/** 명단(학습·기록 모듈)에서 반을 골라 뒤에 붙인다. 소속 = 반 이름. 이미 있는 사람은 건너뜀. */
export async function addRosterPlayers(id: unknown, rev: unknown, classIds: unknown): Promise<CompResult<StoredComp>> {
  const wanted = new Set(Array.isArray(classIds) ? classIds.filter((c): c is string => typeof c === "string") : []);
  const [classes, students] = await Promise.all([readClasses(), readStudents()]);
  const className = new Map(classes.map((c) => [c.id, c.name]));
  const picked = students.filter((s) => wanted.has(s.classId ?? "none"));
  return change(id, rev, (comp) => {
    if (comp.matches.length) return fail("DRAW_LOCKED");
    const have = new Set(comp.players.map((p) => `${p.name}|${p.team}`));
    for (const student of picked) {
      const team = cleanText(className.get(student.classId ?? "") ?? "", COMP_LIMITS.team);
      const name = cleanText(student.name, COMP_LIMITS.name);
      if (have.has(`${name}|${team}`) || comp.players.length >= COMP_LIMITS.players) continue;
      have.add(`${name}|${team}`);
      comp.players.push({ id: newId(), name, team });
    }
    return done(comp);
  });
}

/**
 * 편성: order(적은 순서 = 시드) 또는 shuffle(섞기). 리그는 조 하나, 조별은 groupCount조.
 * 결과가 하나라도 들어갔으면 DRAW_LOCKED — 다시 하려면 reset.
 */
export function drawComp(id: unknown, rev: unknown, mode: unknown, random: () => number = Math.random) {
  return change(id, rev, (comp) => {
    if (comp.matches.some((m) => !m.bye && isPlayed(m))) return fail("DRAW_LOCKED");
    if (comp.players.length < 2) return fail("TOO_FEW");
    const players: Player[] = mode === "shuffle" ? shuffle(comp.players, random) : comp.players;
    const ids = players.map((p) => p.id);
    comp.groups = [];
    if (comp.format === "knockout") comp.matches = knockout(ids, (r, s) => `k${r}-${s}`);
    else {
      comp.groups = comp.format === "league" ? [ids] : makeGroups(players, comp.groupCount);
      comp.matches = leagueMatches(comp.groups, (g, r, s) => `g${g}-${r}-${s}`);
    }
    return done(comp);
  });
}

/** 편성·결과를 모두 지운다(참가자는 그대로). */
export const resetComp = (id: unknown, rev: unknown) =>
  change(id, rev, (comp) => {
    comp.groups = [];
    comp.matches = [];
    return done(comp);
  });

export const saveResult = (id: unknown, rev: unknown, match: unknown, sa: unknown, sb: unknown, winner?: unknown) =>
  change(id, rev, (comp) => {
    const result = setResult(comp.matches, match, sa, sb, winner);
    if (!result.ok) return result;
    comp.matches = result.value;
    return done(comp);
  });

/** 조별 리그가 다 끝나면 조마다 advance위까지 본선 토너먼트. 이미 본선이 있으면 KO_STARTED. */
export const startKnockout = (id: unknown, rev: unknown) =>
  change(id, rev, (comp) => {
    if (comp.format !== "groups") return fail("BAD_FORMAT");
    if (comp.matches.some((m) => m.stage === "ko")) return fail("KO_STARTED");
    const group = comp.matches.filter((m) => m.stage === "group");
    if (group.length === 0 || !group.every(isPlayed)) return fail("GROUPS_NOT_DONE");
    const names = new Map(comp.players.map((p) => [p.id, p.name]));
    const seeds = qualifiers(comp, names);
    if (seeds.length < 2) return fail("TOO_FEW");
    comp.matches = [...group, ...knockout(seeds, (r, s) => `k${r}-${s}`)];
    return done(comp);
  });

/** 본선만 지우고 조별로 돌아간다(본선 결과가 없을 때만). */
export const undoKnockout = (id: unknown, rev: unknown) =>
  change(id, rev, (comp) => {
    if (comp.matches.some((m) => m.stage === "ko" && !m.bye && isPlayed(m))) return fail("DRAW_LOCKED");
    comp.matches = comp.matches.filter((m) => m.stage !== "ko");
    return done(comp);
  });

export async function removeComp(id: unknown): Promise<CompResult<true>> {
  const comp = await readComp(id);
  if (!comp) return fail("NOT_FOUND");
  await kvDelete([compKey(comp.id), ...(comp.share ? [shareKey(comp.share)] : [])]);
  await kvSetJson(
    LIST,
    (await readList()).filter((x) => x !== comp.id),
  );
  return done(true);
}

// ── 공개 링크 ─────────────────────────

/** 새 링크(옛 링크는 끊김). on=false면 끊기만. */
export async function setCompShare(id: unknown, on: boolean): Promise<CompResult<StoredComp>> {
  const comp = await readComp(id);
  if (!comp) return fail("NOT_FOUND");
  if (comp.share) await kvDelete([shareKey(comp.share)]);
  const key = on ? newKey() : null;
  if (key) await kvSetJson(shareKey(key), comp.id);
  const next = { ...comp, share: key, rev: comp.rev + 1 };
  await kvSetJson(compKey(comp.id), next);
  return done(next);
}

/** 공개 보기: 공개 링크 열쇠는 빼고. */
export type CompPublic = Omit<StoredComp, "share" | "rev">;

export async function publicComp(key: unknown): Promise<CompPublic | null> {
  if (!isKey(key)) return null;
  const id = await kvGetJson<string>(shareKey(key));
  const comp = id ? await readComp(id) : null;
  if (!comp) return null;
  const { share: _share, rev: _rev, ...rest } = comp;
  void _share;
  void _rev;
  return rest;
}
