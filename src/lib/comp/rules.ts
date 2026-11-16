/**
 * 대회 운영(`comp` 모듈) 규칙 — 앱·서버 공용, 순수.
 *
 * 방식
 *   knockout  토너먼트: 참가자 순서 = 시드. 2의 거듭제곱에 모자라면 높은 시드가 부전승. 무승부 없음(동점이면 이긴 쪽을 고름).
 *   league    리그: 모두 한 번씩(라운드 로빈). 승 3 · 무 1 · 패 0.
 *   groups    조별 리그 → 본선 토너먼트: 조마다 리그, 조 n위까지 본선. 본선 1회전에서 같은 조끼리 만나지 않게(A1-B2…).
 *
 * 조 편성: 순서대로(시드) 또는 섞기. 조 크기는 고르게, 같은 소속은 되도록 다른 조로.
 * 순위: 승점 → 득실차 → 다득점 → 이름.
 */

export type CompFormat = "knockout" | "league" | "groups";
export const FORMAT_LABELS: Record<CompFormat, string> = { knockout: "토너먼트", league: "리그", groups: "조별 리그 + 토너먼트" };

export const COMP_LIMITS = { players: 128, name: 40, team: 30, groups: 16, comps: 60, score: 999 } as const;

export type Player = { id: string; name: string; team: string };
export type Match = {
  id: string;
  stage: "group" | "ko";
  /** 조 번호(조별·리그). 리그는 0. */
  group: number;
  /** 1부터. */
  round: number;
  a: string | null;
  b: string | null;
  sa: number | null;
  sb: number | null;
  winner: string | null;
  /** 부전승(상대 없음). */
  bye?: boolean;
  /** 토너먼트: 이 경기 두 자리를 채우는 앞 경기. */
  from?: [string, string];
};

export type Competition = {
  id: string;
  name: string;
  /** 대회 날(YYYYMMDD) — 비어도 됨. */
  day: string;
  format: CompFormat;
  /** 조별: 조 수, 본선 진출 순위. */
  groupCount: number;
  advance: number;
  players: Player[];
  /** 조별·리그: 조마다 참가자 id. 편성 전이면 []. */
  groups: string[][];
  matches: Match[];
  at: number;
};

export type CompResult<T> = { ok: true; value: T } | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const CONTROL = /[\u0000-\u001f\u007f]/g;
export const cleanText = (value: unknown, max: number) => (typeof value === "string" ? value.replace(CONTROL, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 있는 날짜 YYYYMMDD인지(2000~2099년). */
export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{6}$/.test(value)) return false;
  const [y, m, d] = [Number(value.slice(0, 4)), Number(value.slice(4, 6)), Number(value.slice(6, 8))];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "20261121" → "11/21(토)". */
export function dayText(day: string): string {
  if (!isDay(day)) return "";
  const date = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8))));
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}(${"일월화수목금토"[date.getUTCDay()]})`;
}

export const groupName = (index: number) => `${String.fromCharCode(65 + index)}조`;

/** 참가자 줄 글: "이름, 소속" 줄마다(소속은 없어도 됨). 같은 이름+소속은 하나. */
export function parsePlayers(text: unknown): { name: string; team: string }[] {
  if (typeof text !== "string") return [];
  const seen = new Set<string>();
  const out: { name: string; team: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const [rawName, rawTeam] = line.split(/[,\t]/);
    const name = cleanText(rawName, COMP_LIMITS.name);
    const team = cleanText(rawTeam ?? "", COMP_LIMITS.team);
    if (!name || ["이름", "name"].includes(name.toLowerCase())) continue;
    const key = `${name}|${team}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, team });
    if (out.length >= COMP_LIMITS.players) break;
  }
  return out;
}

// ── 편성 ─────────────────────────

/** 0~1 난수 → 섞기(Fisher–Yates). 테스트는 고정 난수를 넘긴다. */
export function shuffle<T>(items: T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * 조 편성: 순서(시드)대로 뱀 모양(A B C C B A …)으로 나누되, 같은 소속이 이미 있는 조는 피한다.
 * 조 크기 차이는 1 이하.
 */
export function makeGroups(players: Player[], count: number): string[][] {
  const n = Math.max(1, Math.min(count, Math.floor(players.length / 2) || 1));
  const groups: Player[][] = Array.from({ length: n }, () => []);
  // n명씩 한 줄: 한 줄 안에서 조마다 한 명씩만(그래서 크기 차이 1 이하). 줄마다 방향을 바꾼다(뱀 모양).
  for (let start = 0, row = 0; start < players.length; start += n, row++) {
    const order = Array.from({ length: n }, (_, i) => (row % 2 === 0 ? i : n - 1 - i));
    const free = new Set(order);
    for (const player of players.slice(start, start + n)) {
      const pick = order
        .filter((g) => free.has(g))
        .map((g, rank) => ({ g, rank, same: player.team ? groups[g].filter((p) => p.team === player.team).length : 0 }))
        .sort((x, y) => x.same - y.same || x.rank - y.rank)[0];
      free.delete(pick.g);
      groups[pick.g].push(player);
    }
  }
  return groups.map((g) => g.map((p) => p.id));
}

/** 라운드 로빈(원 돌리기): 라운드마다 짝. 홀수면 한 명씩 쉼. */
export function roundRobin(ids: string[]): [string, string][][] {
  const list: (string | null)[] = ids.length % 2 ? [...ids, null] : [...ids];
  const rounds: [string, string][][] = [];
  for (let r = 0; r < list.length - 1; r++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < list.length / 2; i++) {
      const a = list[i];
      const b = list[list.length - 1 - i];
      if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop()!);
  }
  return rounds;
}

/** 시드 자리: 8 → [1,8,4,5,2,7,3,6] (1번과 2번 시드가 결승에서 만나게). */
export function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const total = order.length * 2 + 1;
    order = order.flatMap((s) => [s, total - s]);
  }
  return order.slice(0, size);
}

/** 토너먼트 대진(시드 순 id). 부전승은 바로 다음 라운드로. id는 makeId로. */
export function knockout(ids: string[], makeId: (round: number, slot: number) => string): Match[] {
  if (ids.length < 2) return [];
  let size = 2;
  while (size < ids.length) size *= 2;
  const slots = seedOrder(size).map((seed) => ids[seed - 1] ?? null);
  const matches: Match[] = [];
  let previous: Match[] = [];
  for (let round = 1, count = size / 2; count >= 1; round++, count /= 2) {
    const current: Match[] = [];
    for (let slot = 0; slot < count; slot++) {
      const match: Match = { id: makeId(round, slot), stage: "ko", group: 0, round, a: null, b: null, sa: null, sb: null, winner: null };
      if (round === 1) {
        match.a = slots[slot * 2];
        match.b = slots[slot * 2 + 1];
        if (!match.a || !match.b) {
          match.bye = true;
          match.winner = match.a ?? match.b;
        }
      } else match.from = [previous[slot * 2].id, previous[slot * 2 + 1].id];
      current.push(match);
    }
    matches.push(...current);
    previous = current;
  }
  return fillFromPrevious(matches);
}

/** 앞 경기 승자로 다음 경기 자리를 채운다(바뀐 승자도 반영). */
function fillFromPrevious(matches: Match[]): Match[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  for (const match of matches) {
    if (!match.from) continue;
    match.a = byId.get(match.from[0])?.winner ?? null;
    match.b = byId.get(match.from[1])?.winner ?? null;
  }
  return matches;
}

/** 리그·조별 경기 만들기. */
export function leagueMatches(groups: string[][], makeId: (group: number, round: number, slot: number) => string): Match[] {
  return groups.flatMap((ids, group) =>
    roundRobin(ids).flatMap((pairs, r) =>
      pairs.map(([a, b], slot) => ({ id: makeId(group, r + 1, slot), stage: "group" as const, group, round: r + 1, a, b, sa: null, sb: null, winner: null })),
    ),
  );
}

// ── 결과 ─────────────────────────

const isScore = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= COMP_LIMITS.score;

/**
 * 결과 넣기(점수 둘 다 null이면 지우기). 토너먼트는 동점이면 winner로 이긴 쪽을 정해야 한다.
 * 이미 다음 경기 결과가 들어간 토너먼트 경기는 바꿀 수 없다(NEXT_PLAYED).
 */
export function setResult(matches: Match[], matchId: unknown, sa: unknown, sb: unknown, pick?: unknown): CompResult<Match[]> {
  const next = matches.map((m) => ({ ...m }));
  const match = next.find((m) => m.id === matchId);
  if (!match) return fail("NOT_FOUND");
  if (match.bye) return fail("BYE");
  if (!match.a || !match.b) return fail("NOT_READY");
  const clear = sa === null && sb === null;
  if (!clear && (!isScore(sa) || !isScore(sb))) return fail("BAD_SCORE");
  if (match.stage === "ko") {
    const after = next.find((m) => m.from?.includes(match.id));
    if (after && after.winner !== null && !after.bye) return fail("NEXT_PLAYED");
  }
  if (clear) {
    match.sa = match.sb = null;
    match.winner = null;
  } else {
    const a = sa as number;
    const b = sb as number;
    let winner = a > b ? match.a : b > a ? match.b : null;
    if (match.stage === "ko" && winner === null) {
      if (pick !== match.a && pick !== match.b) return fail("NEED_WINNER");
      winner = pick as string;
    }
    match.sa = a;
    match.sb = b;
    // 리그 무승부는 winner 없음 — 경기가 끝났는지는 점수로 본다.
    match.winner = winner;
  }
  return { ok: true, value: match.stage === "ko" ? fillFromPrevious(next) : next };
}

export const isPlayed = (match: Match) => match.bye === true || (match.sa !== null && match.sb !== null);

// ── 순위 ─────────────────────────

export type Standing = { player: string; played: number; win: number; draw: number; loss: number; gf: number; ga: number; diff: number; points: number; rank: number };

export function standings(ids: string[], matches: Match[], names: Map<string, string> = new Map()): Standing[] {
  const rows = new Map<string, Standing>(ids.map((id) => [id, { player: id, played: 0, win: 0, draw: 0, loss: 0, gf: 0, ga: 0, diff: 0, points: 0, rank: 0 }]));
  for (const m of matches) {
    if (m.stage !== "group" || !m.a || !m.b || m.sa === null || m.sb === null) continue;
    const a = rows.get(m.a);
    const b = rows.get(m.b);
    if (!a || !b) continue;
    a.played++;
    b.played++;
    a.gf += m.sa;
    a.ga += m.sb;
    b.gf += m.sb;
    b.ga += m.sa;
    if (m.sa > m.sb) {
      a.win++;
      b.loss++;
    } else if (m.sb > m.sa) {
      b.win++;
      a.loss++;
    } else {
      a.draw++;
      b.draw++;
    }
  }
  const list = [...rows.values()].map((r) => ({ ...r, diff: r.gf - r.ga, points: r.win * 3 + r.draw }));
  list.sort((x, y) => y.points - x.points || y.diff - x.diff || y.gf - x.gf || (names.get(x.player) ?? "").localeCompare(names.get(y.player) ?? "", "ko"));
  list.forEach((row, i) => {
    const prev = list[i - 1];
    row.rank = prev && prev.points === row.points && prev.diff === row.diff && prev.gf === row.gf ? prev.rank : i + 1;
  });
  return list;
}

/** 조별 → 본선 시드: 각 조 1위들(A1, B1, …), 그다음 2위들(A2, B2, …) — 시드 대진에서 같은 조가 1회전에 안 만난다. */
export function qualifiers(comp: Pick<Competition, "groups" | "matches" | "advance">, names?: Map<string, string>): string[] {
  const tables = comp.groups.map((ids) => standings(ids, comp.matches.filter((m) => m.stage === "group"), names));
  const out: string[] = [];
  for (let place = 0; place < comp.advance; place++) for (const table of tables) if (table[place]) out.push(table[place].player);
  return out;
}

export function roundName(round: number, rounds: number): string {
  const left = 2 ** (rounds - round + 1);
  if (left === 2) return "결승";
  return `${left}강`;
}

export type CompState = "setup" | "groups" | "knockout" | "done";

/** 지금 어디까지 왔는지. */
export function compState(comp: Pick<Competition, "format" | "matches">): CompState {
  const ko = comp.matches.filter((m) => m.stage === "ko");
  const group = comp.matches.filter((m) => m.stage === "group");
  if (comp.matches.length === 0) return "setup";
  if (ko.length) return ko.at(-1)!.winner ? "done" : "knockout";
  if (comp.format === "league") return group.every(isPlayed) ? "done" : "groups";
  return "groups";
}

/** 우승(토너먼트 결승 승자 · 리그 1위 — 리그가 끝났을 때만). */
export function champion(comp: Competition): string | null {
  const state = compState(comp);
  if (state !== "done") return null;
  const ko = comp.matches.filter((m) => m.stage === "ko");
  if (ko.length) return ko.at(-1)!.winner;
  return standings(comp.groups[0] ?? [], comp.matches)[0]?.player ?? null;
}
