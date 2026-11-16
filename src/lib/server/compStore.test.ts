import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { compState } from "../comp/rules.ts";
import { addStudents } from "./learnStore.ts";
import {
  addRosterPlayers,
  createComp,
  drawComp,
  listComps,
  publicComp,
  readComp,
  removeComp,
  resetComp,
  saveResult,
  setCompShare,
  setPlayers,
  startKnockout,
  updateComp,
  type StoredComp,
} from "./compStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

test("대회: 만들기 → 참가자(명단에서) → 조별 편성 → 결과 → 본선 → 우승, 공개 링크", () =>
  runWithTenant("comp-a", async () => {
    assert.deepEqual(await createComp({ name: "" }), { ok: false, error: "NO_NAME" });
    let comp: StoredComp = ok(await createComp({ name: "겨울 리그", day: "20261219", format: "groups", groupCount: 2, advance: 2 }));
    assert.equal(comp.day, "20261219");

    ok(await addStudents("민준, 유소년A\n서연, 유소년A\n지호, 유소년B\n하은, 유소년B", null));
    comp = ok(await setPlayers(comp.id, comp.rev, "도윤, 외부\n시우, 외부"));
    const outline = await (await import("./learnStore.ts")).readClasses();
    comp = ok(await addRosterPlayers(comp.id, comp.rev, outline.map((c) => c.id)));
    assert.equal(comp.players.length, 6);
    assert.equal(comp.players[2].team, "유소년A");
    // 같은 사람은 다시 안 붙음
    comp = ok(await addRosterPlayers(comp.id, comp.rev, outline.map((c) => c.id)));
    assert.equal(comp.players.length, 6);

    // 옛 rev로 고치면 STALE
    assert.deepEqual(await updateComp(comp.id, comp.rev - 1, { name: "x" }), { ok: false, error: "STALE" });

    comp = ok(await drawComp(comp.id, comp.rev, "order"));
    assert.equal(comp.groups.length, 2);
    for (const g of comp.groups) {
      const teams = g.map((id) => comp.players.find((p) => p.id === id)!.team);
      assert.equal(new Set(teams).size, teams.length, "같은 소속은 다른 조");
    }
    assert.equal(comp.matches.length, 6);
    assert.deepEqual(await startKnockout(comp.id, comp.rev), { ok: false, error: "GROUPS_NOT_DONE" });

    // 조별 결과: 참가자 순서가 앞일수록 이김
    const order = new Map(comp.players.map((p, i) => [p.id, i]));
    for (const m of comp.matches) comp = ok(await saveResult(comp.id, comp.rev, m.id, order.get(m.a!)! < order.get(m.b!)! ? 2 : 0, order.get(m.a!)! < order.get(m.b!)! ? 0 : 2));
    assert.deepEqual(await updateComp(comp.id, comp.rev, { format: "league" }), { ok: false, error: "DRAW_LOCKED" });
    assert.deepEqual(await drawComp(comp.id, comp.rev, "shuffle"), { ok: false, error: "DRAW_LOCKED" });

    comp = ok(await startKnockout(comp.id, comp.rev));
    const ko = comp.matches.filter((m) => m.stage === "ko");
    assert.equal(ko.length, 3);
    for (const m of ko.filter((x) => x.round === 1)) comp = ok(await saveResult(comp.id, comp.rev, m.id, 1, 1, m.b));
    const final = comp.matches.find((m) => m.stage === "ko" && m.round === 2)!;
    comp = ok(await saveResult(comp.id, comp.rev, final.id, 3, 1));
    assert.equal(compState(comp), "done");
    const [summary] = await listComps();
    assert.equal(summary.state, "done");
    assert.equal(summary.champion, comp.players.find((p) => p.id === final.a)!.name);

    // 공개 링크: 새로 만들면 옛 링크 끊김, rev·링크는 안 보냄
    comp = ok(await setCompShare(comp.id, true));
    const first = comp.share!;
    const view = await publicComp(first);
    assert.equal(view?.name, "겨울 리그");
    assert.equal("share" in (view ?? {}), false);
    comp = ok(await setCompShare(comp.id, true));
    assert.equal(await publicComp(first), null);

    // 편성 지우기 → 참가자는 남음
    comp = ok(await resetComp(comp.id, comp.rev));
    assert.equal(comp.matches.length, 0);
    assert.equal(comp.players.length, 6);

    ok(await removeComp(comp.id));
    assert.equal(await readComp(comp.id), null);
    assert.equal(await publicComp(comp.share), null);
    assert.deepEqual(await listComps(), []);
  }));

test("리그·토너먼트 편성", () =>
  runWithTenant("comp-b", async () => {
    let league = ok(await createComp({ name: "리그", format: "league" }));
    league = ok(await setPlayers(league.id, league.rev, "a\nb\nc\nd\ne"));
    league = ok(await drawComp(league.id, league.rev, "shuffle", () => 0.3));
    assert.equal(league.groups.length, 1);
    assert.equal(league.matches.length, 10);
    let cup = ok(await createComp({ name: "컵", format: "knockout" }));
    assert.deepEqual(await drawComp(cup.id, cup.rev, "order"), { ok: false, error: "TOO_FEW" });
    cup = ok(await setPlayers(cup.id, cup.rev, "1\n2\n3\n4\n5"));
    cup = ok(await drawComp(cup.id, cup.rev, "order"));
    assert.equal(cup.matches.filter((m) => m.bye).length, 3);
  }));
