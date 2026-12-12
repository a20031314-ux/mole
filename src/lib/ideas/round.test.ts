import { test } from "node:test";
import assert from "node:assert/strict";
import { addTry, buildRound, castVote, closeRound, countVotes, decideRound, orderFor, settle, untried, type Round } from "./round.ts";

const NOW = Date.UTC(2026, 11, 11, 3);
const DAY = 86_400_000;

function make(keep = true): Round {
  let n = 0;
  const built = buildRound({
    id: "r1",
    title: " 데모 버튼 자리 ",
    task: "카드에서 데모 열기",
    days: 7,
    candidates: [
      { label: "버튼 위로", url: "https://pr-12.example.app", prs: [12], makers: ["dev"] },
      { label: "버튼 크게", url: "https://pr-13.example.app", prs: [13] },
    ],
    keep,
    opener: "lead",
    now: NOW,
    newId: () => `c${(n += 1)}`,
  });
  assert.ok(built.ok);
  return built.value;
}

const tryAll = (round: Round, account: string) => {
  let r = round;
  for (const c of r.candidates)
    for (let i = 0; i < 3; i += 1) {
      const next = addTry(r, account, c.id, 25_000);
      assert.ok(next.ok);
      r = next.value;
    }
  return r;
};

test("열기: 후보 2~4개, https·self만, 지금 그대로는 맨 뒤, 글자 A·B·C, 기간 1~14일", () => {
  const r = make();
  assert.equal(r.title, "데모 버튼 자리");
  assert.deepEqual(
    r.candidates.map((c) => [c.letter, c.label, c.keep]),
    [
      ["A", "버튼 위로", false],
      ["B", "버튼 크게", false],
      ["C", "지금 그대로", true],
    ],
  );
  assert.equal(r.closesAt, NOW + 7 * DAY);
  const bad = buildRound({ id: "x", title: "t", task: "", days: 99, candidates: [{ label: "a", url: "http://x" }], keep: true, opener: "l", now: NOW, newId: () => "i" });
  assert.deepEqual(bad, { ok: false, error: "BAD_CANDIDATE" });
  const one = buildRound({ id: "x", title: "t", task: "", days: 1, candidates: [{ label: "a", url: "https://x.app" }], keep: false, opener: "l", now: NOW, newId: () => "i" });
  assert.deepEqual(one, { ok: false, error: "BAD_CANDIDATE" });
  const flags = buildRound({
    id: "x",
    title: "t",
    task: "",
    days: 3,
    candidates: [
      { label: "a", url: "self?v=a" },
      { label: "b", url: "self?v=b" },
    ],
    keep: false,
    opener: "l",
    now: NOW,
    newId: () => "i",
  });
  assert.ok(flags.ok, "기능 스위치 주소");
  assert.deepEqual(
    flags.value.candidates.map((c) => c.url),
    ["self?v=a", "self?v=b"],
  );
  const evil = buildRound({
    id: "x",
    title: "t",
    task: "",
    days: 3,
    candidates: [
      { label: "a", url: "self/../x" },
      { label: "b", url: "self?v=b" },
    ],
    keep: false,
    opener: "l",
    now: NOW,
    newId: () => "i",
  });
  assert.deepEqual(evil, { ok: false, error: "BAD_CANDIDATE" });
});

test("써 보기: 한 번에 20초까지, 모든 후보 60초가 넘어야 고를 수 있음", () => {
  let r = make(false);
  const a = addTry(r, "u", r.candidates[0].id, 999_999);
  assert.ok(a.ok);
  assert.equal(a.value.tries.u[r.candidates[0].id], 20_000);
  assert.deepEqual(castVote(r, { account: "u", cand: r.candidates[0].id, reason: "좋아요", eligible: true, now: NOW }), { ok: false, error: "TRY_ALL" });
  r = tryAll(r, "u");
  assert.deepEqual(untried(r, "u"), []);
});

test("고르기: 테스터만, 내 후보 금지, 이유 필수, 다시 고르면 마지막 것만", () => {
  let r = tryAll(make(), "dev");
  r = tryAll(r, "u");
  const [a, b] = r.candidates;
  assert.deepEqual(castVote(r, { account: "u", cand: a.id, reason: "x", eligible: false, now: NOW }), { ok: false, error: "NOT_TESTER" });
  assert.deepEqual(castVote(r, { account: "dev", cand: a.id, reason: "x", eligible: true, now: NOW }), { ok: false, error: "OWN_CANDIDATE" });
  assert.deepEqual(castVote(r, { account: "u", cand: a.id, reason: "  ", eligible: true, now: NOW }), { ok: false, error: "NEED_REASON" });
  const v1 = castVote(r, { account: "u", cand: a.id, reason: "찾기 쉬움", eligible: true, now: NOW });
  assert.ok(v1.ok);
  const v2 = castVote(v1.value, { account: "u", cand: b.id, reason: "누르기 쉬움", eligible: true, now: NOW + 1 });
  assert.ok(v2.ok);
  assert.deepEqual(countVotes(v2.value), { [a.id]: 0, [b.id]: 1, [r.candidates[2].id]: 0 });
});

test("마감: 5표 + 1등 하나면 표로, 모자라면 한 번 3일 연장, 그다음은 카드 만든 사람이 정함", () => {
  let r = make();
  const [a, b] = r.candidates;
  for (const who of ["u1", "u2", "u3", "u4", "u5"]) {
    r = tryAll(r, who);
    const v = castVote(r, { account: who, cand: who === "u5" ? b.id : a.id, reason: "좋음", eligible: true, now: NOW });
    assert.ok(v.ok);
    r = v.value;
  }
  const won = settle(r, NOW + 8 * DAY);
  assert.equal(won.status, "done");
  assert.deepEqual([won.result?.winner, won.result?.by], [a.id, "vote"]);

  const few = settle(make(), NOW + 7 * DAY);
  assert.equal(few.status, "open", "표가 모자라면 연장");
  assert.equal(few.extended, true);
  assert.equal(few.closesAt, NOW + 10 * DAY);
  const late = settle(few, NOW + 10 * DAY);
  assert.equal(late.status, "decide");
  assert.deepEqual(decideRound(late, b.id, "", NOW), { ok: false, error: "NEED_REASON" });
  const decided = decideRound(late, b.id, "모바일에서 더 잘 보임", NOW);
  assert.ok(decided.ok);
  assert.deepEqual([decided.value.status, decided.value.result?.by], ["done", "owner"]);

  assert.equal(closeRound(make(), NOW, true).status, "decide", "손으로 마감하면 연장 없이");
});

test("순서: 사람마다 다르지만 같은 사람에게는 늘 같음", () => {
  const r = make();
  const once = orderFor(r.candidates, "u1", r.id).map((c) => c.id);
  assert.deepEqual(
    orderFor(r.candidates, "u1", r.id).map((c) => c.id),
    once,
  );
  const orders = new Set(
    ["u1", "u2", "u3", "u4", "u5", "u6"].map((u) =>
      orderFor(r.candidates, u, r.id)
        .map((c) => c.id)
        .join(),
    ),
  );
  assert.ok(orders.size > 1);
});
