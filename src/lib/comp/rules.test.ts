import { test } from "node:test";
import assert from "node:assert/strict";
import { champion, compState, knockout, leagueMatches, makeGroups, parsePlayers, qualifiers, roundName, roundRobin, seedOrder, setResult, standings, type Competition, type Match, type Player } from "./rules.ts";

const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

test("참가자 줄 글: 이름, 소속 · 머리줄·같은 사람은 하나", () => {
  assert.deepEqual(parsePlayers("이름, 소속\n민준, 강남\n민준, 강남\n서연\n\n지호\t분당"), [
    { name: "민준", team: "강남" },
    { name: "서연", team: "" },
    { name: "지호", team: "분당" },
  ]);
});

test("라운드 로빈: 모두 한 번씩, 홀수면 한 명 쉼", () => {
  for (const n of [2, 3, 4, 5, 6]) {
    const ids = Array.from({ length: n }, (_, i) => `p${i}`);
    const rounds = roundRobin(ids);
    const seen = new Set<string>();
    for (const pairs of rounds) {
      const busy = pairs.flat();
      assert.equal(new Set(busy).size, busy.length, "한 라운드에 두 번 안 뜀");
      for (const [a, b] of pairs) seen.add([a, b].sort().join("-"));
    }
    assert.equal(seen.size, (n * (n - 1)) / 2);
  }
});

test("시드 자리와 부전승", () => {
  assert.deepEqual(seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  const ids = ["s1", "s2", "s3", "s4", "s5", "s6"];
  const matches = knockout(ids, (r, s) => `k${r}-${s}`);
  assert.equal(matches.length, 7);
  const first = matches.filter((m) => m.round === 1);
  assert.deepEqual(
    first.map((m) => [m.a, m.b]),
    [
      ["s1", null],
      ["s4", "s5"],
      ["s2", null],
      ["s3", "s6"],
    ],
  );
  // 부전승은 바로 다음 라운드 자리에
  const semi = matches.filter((m) => m.round === 2);
  assert.deepEqual([semi[0].a, semi[1].a], ["s1", "s2"]);
  assert.equal(roundName(1, 3), "8강");
  assert.equal(roundName(3, 3), "결승");
});

test("토너먼트 결과: 동점이면 이긴 쪽을 고르고, 다음 경기를 하면 앞 경기는 못 바꿈", () => {
  let matches: Match[] = knockout(["a", "b", "c", "d"], (r, s) => `k${r}-${s}`);
  // a-d, b-c
  assert.deepEqual(setResult(matches, "k1-0", 2, 2), { ok: false, error: "NEED_WINNER" });
  matches = ok(setResult(matches, "k1-0", 2, 2, "d"));
  matches = ok(setResult(matches, "k1-1", 0, 3));
  const final = matches.find((m) => m.id === "k2-0")!;
  assert.deepEqual([final.a, final.b], ["d", "c"]);
  // 결승 전이면 앞 경기 승자를 바꿀 수 있음 → 결승 자리도 바뀜
  matches = ok(setResult(matches, "k1-0", 3, 2));
  assert.equal(matches.find((m) => m.id === "k2-0")!.a, "a");
  matches = ok(setResult(matches, "k2-0", 1, 0));
  assert.deepEqual(setResult(matches, "k1-0", 0, 1), { ok: false, error: "NEXT_PLAYED" });
  assert.deepEqual(setResult(matches, "k2-0", -1, 0), { ok: false, error: "BAD_SCORE" });
  const comp = { format: "knockout", matches, groups: [] } as unknown as Competition;
  assert.equal(compState(comp), "done");
  assert.equal(champion(comp), "a");
});

const players = (list: [string, string][]): Player[] => list.map(([name, team], i) => ({ id: `p${i}`, name, team }));

test("조 편성: 크기 고르게, 같은 소속은 다른 조로", () => {
  const list = players([
    ["1", "강남"],
    ["2", "강남"],
    ["3", "분당"],
    ["4", "분당"],
    ["5", "일산"],
    ["6", "일산"],
    ["7", "수원"],
  ]);
  const groups = makeGroups(list, 2);
  assert.deepEqual(groups.map((g) => g.length).sort(), [3, 4]);
  const teamOf = new Map(list.map((p) => [p.id, p.team]));
  for (const g of groups) {
    const teams = g.map((id) => teamOf.get(id));
    assert.equal(new Set(teams).size, teams.length, `같은 소속 없음: ${teams}`);
  }
  assert.equal(makeGroups(list.slice(0, 3), 4).length, 1, "조가 사람보다 많으면 줄임");
});

test("리그 순위: 승점 → 득실차 → 다득점, 조별 → 본선은 A1-B2", () => {
  const groups = [
    ["a1", "a2", "a3"],
    ["b1", "b2", "b3"],
  ];
  let matches = leagueMatches(groups, (g, r, s) => `g${g}-${r}-${s}`);
  assert.equal(matches.length, 6);
  const score: Record<string, number> = { a1: 3, a2: 2, a3: 1, b1: 3, b2: 2, b3: 1 };
  for (const m of matches) matches = ok(setResult(matches, m.id, score[m.a!], score[m.b!]));
  const table = standings(groups[0], matches);
  assert.deepEqual(
    table.map((r) => [r.player, r.points, r.rank]),
    [
      ["a1", 6, 1],
      ["a2", 3, 2],
      ["a3", 0, 3],
    ],
  );
  // 무승부
  const drawn = ok(setResult(matches, matches[0].id, 1, 1));
  assert.equal(drawn[0].winner, null);
  assert.equal(standings(groups[0], drawn).find((r) => r.player === matches[0].a)!.draw, 1);
  const seeds = qualifiers({ groups, matches, advance: 2 });
  assert.deepEqual(seeds, ["a1", "b1", "a2", "b2"]);
  const ko = knockout(seeds, (r, s) => `k${r}-${s}`);
  assert.deepEqual(
    ko.filter((m) => m.round === 1).map((m) => [m.a, m.b]),
    [
      ["a1", "b2"],
      ["b1", "a2"],
    ],
  );
});
