import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addConcept, addStudents, addUnit } from "./learnStore.ts";
import { addSnap, askSnap, mySnaps, openSnap, recognize, removeSnapsOf, settleSnap, snapBoard, snapHint } from "./learnSnap.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const IMAGE = `data:image/jpeg;base64,${"A".repeat(400)}`;

/** 가짜 AI: 보낸 요청을 남기고 정해진 답을 돌려준다. */
function fakeAi(reply: Record<string, unknown> | string) {
  const sent: unknown[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const text = typeof reply === "string" ? reply : JSON.stringify(reply);
    return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
  }) as typeof fetch;
  return sent;
}

const READ = { readable: true, text: "y = x² - 4x + 1 의 꼭짓점의 y좌표는?", graph: "곡선 y = x² - 4x + 1", concept: "꼭짓점", level: 2, hints: ["완전제곱식", "(x - 2)²", "-4 + 1"], steps: ["y = (x - 2)² - 3", "-3"], answer: "-3" };

test("사진 질문: 찍기 → 힌트 → 질문 → 강사 답장, 정답은 학생에게 안 감", async () => {
  await runWithTenant("snap-a", async () => {
    process.env.ANTHROPIC_API_KEY = "test";
    const unit = ok(await addUnit("2단원"));
    const withConcept = ok(await addConcept(unit.id, "꼭짓점"));
    const conceptId = withConcept.concepts[0].id;
    const [minji] = ok(await addStudents("민지", null));
    const sent = fakeAi(READ);

    const snap = ok(await addSnap(minji, IMAGE));
    assert.equal(snap.concept, "꼭짓점");
    assert.deepEqual(snap.hints, []);
    assert.equal(snap.hintsTotal, 3);
    assert.equal((snap as Record<string, unknown>).answer, undefined);
    const body = sent[0] as { messages: { content: { type: string; source?: { data: string } }[] }[] };
    assert.equal(body.messages[0].content[0].source!.data, "A".repeat(400));

    assert.deepEqual(ok(await snapHint(minji, snap.id)).hints, ["완전제곱식"]);
    const asked = ok(await askSnap(minji, snap.id, "왜 -3이에요?"));
    assert.equal(asked.status, "asked");

    const board = await snapBoard("all");
    assert.equal(board.open, 1);
    assert.equal(board.items[0].answer, "-3");
    assert.equal(board.items[0].conceptId, conceptId);
    assert.equal(board.items[0].studentName, "민지");
    assert.equal(board.items[0].hints.length, 3); // 강사는 힌트 전부

    assert.equal((await settleSnap(snap.id, "answered", "")).ok, false);
    ok(await settleSnap(snap.id, "answered", "내일 수업에서 같이 봐요"));
    const back = ok(await openSnap(minji, snap.id));
    assert.equal(back.status, "answered");
    assert.equal(back.reply, "내일 수업에서 같이 봐요");
    assert.ok(back.image.startsWith("data:image/jpeg"));
    // 사진 위 필기: 학생 표시 · 강사 답장 필기(글 없이 필기만으로도 답장)
    const marked = ok(await askSnap(minji, snap.id, "", '[{"t":0,"p":[100,100,300,300]}]'));
    assert.equal(marked.ink, '[{"t":0,"p":[100,100,300,300]}]');
    assert.deepEqual(await askSnap(minji, snap.id, "", ""), { ok: false, error: "NO_TEXT" });
    assert.deepEqual(await askSnap(minji, snap.id, "x", "x".repeat(50_000)), { ok: false, error: "INK_TOO_BIG" });
    ok(await settleSnap(snap.id, "answered", "", Date.now(), '[{"t":1,"p":[400,400,500,500]}]'));
    assert.equal(ok(await openSnap(minji, snap.id)).replyInk, '[{"t":1,"p":[400,400,500,500]}]');

    const list = await mySnaps(minji);
    assert.equal(list.snaps.length, 1);
    assert.equal(list.snaps[0].image, ""); // 목록엔 사진 없이
    assert.equal(list.left, 4);
  });
});

test("사진 질문: 남의 것은 못 열고, 못 읽은 사진은 세지 않고, 하루 5장", async () => {
  await runWithTenant("snap-b", async () => {
    process.env.ANTHROPIC_API_KEY = "test";
    const [a, b] = ok(await addStudents("가\n나", null));
    fakeAi({ readable: false });
    assert.deepEqual(await addSnap(a, IMAGE), { ok: false, error: "UNREADABLE" });
    assert.equal((await mySnaps(a)).left, 5);
    fakeAi("깨진 답");
    assert.deepEqual(await addSnap(a, IMAGE), { ok: false, error: "AI_FAILED" });
    assert.deepEqual(await addSnap(a, "not an image"), { ok: false, error: "BAD_IMAGE" });

    fakeAi(READ);
    const first = ok(await addSnap(a, IMAGE));
    assert.deepEqual(await openSnap(b, first.id), { ok: false, error: "NOT_FOUND" });
    for (let i = 0; i < 4; i++) ok(await addSnap(a, IMAGE));
    assert.deepEqual(await addSnap(a, IMAGE), { ok: false, error: "SNAP_LIMIT" });

    await removeSnapsOf(a.id);
    assert.equal((await mySnaps(a)).snaps.length, 0);
    assert.equal((await snapBoard("all")).items.length, 0);
  });
});

test("사진 읽기: 키가 없으면 꺼짐, 강사 초안은 저장 없이 개념 아이디까지", async () => {
  await runWithTenant("snap-c", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const [a] = ok(await addStudents("가", null));
    assert.deepEqual(await addSnap(a, IMAGE), { ok: false, error: "AI_NOT_SET" });
    assert.equal((await mySnaps(a)).enabled, false);
    process.env.ANTHROPIC_API_KEY = "test";
    const unit = ok(await addUnit("2단원"));
    const id = ok(await addConcept(unit.id, "꼭짓점")).concepts[0].id;
    fakeAi(READ);
    const read = ok(await recognize(IMAGE));
    assert.equal(read.conceptId, id);
    assert.equal(read.answer, "-3");
    assert.equal((await snapBoard("all")).items.length, 0);
  });
});

test("✏️ 손그림 → 문제 그래프: 쓸 줄만, 못 읽으면 한도 되돌림", async () => {
  const { readGraphSketch } = await import("./learnSnap.ts");
  await runWithTenant("sketch-a", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    assert.deepEqual(await readGraphSketch(IMAGE), { ok: false, error: "AI_NOT_SET" });
    process.env.ANTHROPIC_API_KEY = "test";
    let text = "범위 x -2~5, y -5~5\n곡선 y = x² - 2x - 3\n점 A(-1, 0) B(3, 0)\n엉뚱한 줄";
    globalThis.fetch = (async () => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 })) as typeof fetch;
    const r = await readGraphSketch(IMAGE);
    assert.deepEqual(r, { ok: true, value: { graph: "범위 x -2~5, y -5~5\n곡선 y = x² - 2x - 3\n점 A(-1, 0) B(3, 0)", dropped: 1 } });
    text = "그래프가 아니에요";
    assert.deepEqual(await readGraphSketch(IMAGE), { ok: false, error: "UNREADABLE" });
    delete process.env.ANTHROPIC_API_KEY;
  });
});
