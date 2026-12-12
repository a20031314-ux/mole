import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { readRoom } from "./roomStore.ts";
import { closeRoundNow, decide, listPastRounds, openRound, readRound, tryCandidate, voteRound } from "./roundStore.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const NOW = Date.UTC(2026, 11, 11, 3);
const DAY = 86_400_000;
const candidates = [
  { label: "버튼 위로", url: "https://pr-12.example.app", prs: [12], makers: ["dev"] },
  { label: "버튼 크게", url: "https://pr-13.example.app" },
];

test("라운드: 하나만 열림 → 써 보기·고르기 → 손으로 마감 → 정함 → 기록·타임라인 → 새 라운드", async () => {
  await runWithTenant("round-a", async () => {
    const card = "c1";
    const opened = await openRound(card, "lead", { title: "데모 버튼", task: "", days: 7, candidates, keep: false }, NOW);
    assert.ok(opened.ok);
    assert.deepEqual(await openRound(card, "lead", { title: "또", task: "", days: 7, candidates, keep: false }, NOW), { ok: false, error: "ROUND_LIVE" });

    const [a, b] = opened.value.candidates;
    for (const c of [a, b]) for (let i = 0; i < 3; i += 1) await tryCandidate(card, "u", c.id, 20_000, NOW);
    assert.ok((await voteRound(card, { account: "u", cand: b.id, reason: "크게가 좋아요", eligible: true }, NOW)).ok);

    assert.ok((await closeRoundNow(card, NOW + DAY)).ok);
    assert.equal((await readRound(card, NOW + DAY))?.status, "decide", "1표라 정할 차례");
    assert.ok((await decide(card, b.id, "표는 적지만 테스터 의견이 분명함", NOW + DAY)).ok);

    const past = await listPastRounds(card);
    assert.deepEqual(past.map((r) => [r.title, r.result?.winner, r.result?.by]), [["데모 버튼", b.id, "owner"]]);
    const room = await readRoom(card);
    assert.deepEqual(room.timeline.map((e) => [e.kind, e.text]), [["decision", "데모 버튼 → 버튼 크게"]]);

    assert.ok((await openRound(card, "lead", { title: "다음", task: "", days: 3, candidates, keep: true }, NOW + 2 * DAY)).ok);
  });
});

test("마감 시각이 지나면 읽을 때 닫힌다(표 모자라 연장)", async () => {
  await runWithTenant("round-b", async () => {
    await openRound("c", "lead", { title: "t", task: "", days: 1, candidates, keep: false }, NOW);
    const r = await readRound("c", NOW + DAY + 1);
    assert.equal(r?.status, "open");
    assert.equal(r?.extended, true);
  });
});
