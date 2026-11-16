import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addClass, addConcept, addStudents, addUnit, readAttempts } from "./learnStore.ts";
import { bookBoard, bookStep, myBooks, openBook, readAnswerKey, readBooks, removeBook, removeBookProgressOf, saveBook } from "./learnBook.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const IMAGE = `data:image/jpeg;base64,${"A".repeat(400)}`;

test("교재 회독: 등록 → 학생 채점(정답표·직접) → 진단 기록 → 2회독 → 강사 보기", async () => {
  await runWithTenant("book-a", async () => {
    const klass = ok(await addClass("고1 A"));
    const other = ok(await addClass("고1 B"));
    const unit = ok(await addUnit("이차방정식"));
    const concept = ok(await addConcept(unit.id, "판별식")).concepts[0].id;
    const [minji, junho] = ok(await addStudents("민지\n준호", klass.id));
    const [haeun] = ok(await addStudents("하은", other.id));

    assert.deepEqual(await saveBook({ title: "" }), { ok: false, error: "NO_TITLE" });
    assert.deepEqual(await saveBook({ title: "쎈", parts: [{ name: "a", from: 5, to: 2 }] }), { ok: false, error: "BAD_PART" });
    let book = ok(
      await saveBook({
        title: "쎈 수학(상)",
        classIds: [klass.id, "없는반"],
        parts: [
          { name: "판별식", from: 1, to: 3, concept },
          { name: "근과 계수", from: 4, to: 6, concept: "없는개념" },
        ],
      }),
    );
    assert.deepEqual(book.classIds, [klass.id]);
    assert.equal(book.parts[1].concept, "");
    const [p1, p2] = book.parts;
    book = ok(await saveBook({ ...book, answers: { [`${p1.id}:1`]: "③", [`${p1.id}:9`]: "1", [`${p2.id}:4`]: "-2" } }));
    assert.deepEqual(book.answers, { [`${p1.id}:1`]: "③", [`${p2.id}:4`]: "-2" });

    // 다른 반 학생에게는 안 보인다
    assert.deepEqual(await myBooks(haeun), []);
    assert.deepEqual(await openBook(haeun, book.id), { ok: false, error: "NOT_FOUND" });

    const cards = await myBooks(minji);
    assert.equal(cards[0].summary.total, 6);
    let view = ok(await openBook(minji, book.id));
    assert.deepEqual(view.keyed.sort(), [`${p1.id}:1`, `${p2.id}:4`].sort());
    assert.deepEqual(view.answers, {}); // 풀기 전에는 정답 없음

    view = ok(await bookStep(minji, { book: book.id, op: "mark", key: `${p1.id}:1`, given: "2" }));
    assert.equal(view.now[`${p1.id}:1`].r, "x");
    assert.equal(view.answers[`${p1.id}:1`], "③");
    view = ok(await bookStep(minji, { book: book.id, op: "mark", key: `${p1.id}:2`, result: "o" }));
    view = ok(await bookStep(minji, { book: book.id, op: "mark", key: `${p2.id}:5`, result: "o" }));
    view = ok(await bookStep(minji, { book: book.id, op: "star", key: `${p2.id}:5`, on: true }));
    assert.deepEqual(view.review, [`${p1.id}:1`, `${p2.id}:5`]);

    // 개념이 이어진 묶음만 진단 기록에(회차 = "교재 1회독")
    let attempts = await readAttempts(minji.id);
    assert.deepEqual(
      attempts.map((a) => [a.concept, a.correct, a.session]),
      [
        [concept, false, "쎈 수학(상) 1회독"],
        [concept, true, "쎈 수학(상) 1회독"],
      ],
    );
    // 잘못 누른 것 지우기 → 기록도 빠진다
    ok(await bookStep(minji, { book: book.id, op: "clear", key: `${p1.id}:2` }));
    attempts = await readAttempts(minji.id);
    assert.equal(attempts.length, 1);

    view = ok(await bookStep(minji, { book: book.id, op: "round" }));
    assert.equal(view.round, 2);
    assert.deepEqual(view.targets, [`${p1.id}:1`, `${p2.id}:5`]);
    assert.equal(view.before[`${p1.id}:1`], "x");
    view = ok(await bookStep(minji, { book: book.id, op: "mark", key: `${p1.id}:1`, given: "3" }));
    assert.equal(view.now[`${p1.id}:1`].r, "o");
    assert.deepEqual(view.review, [`${p2.id}:5`]);
    assert.equal((await readAttempts(minji.id)).length, 2);

    // 오답노트: 틀린 이유·메모·필기
    view = ok(await bookStep(minji, { book: book.id, op: "note", key: `${p2.id}:5`, reason: "calc", text: "부호", ink: '[{"t":0,"p":[1,2,3,4]}]' }));
    assert.deepEqual(view.notes[`${p2.id}:5`], { text: "부호", reason: "calc", ink: '[{"t":0,"p":[1,2,3,4]}]' });
    assert.deepEqual(view.reasons, [{ reason: "calc", count: 1 }]);
    assert.deepEqual(await bookStep(minji, { book: book.id, op: "note", key: `${p2.id}:5`, ink: "x".repeat(50_000) }), { ok: false, error: "INK_TOO_BIG" });
    ok(await bookStep(junho, { book: book.id, op: "star", key: `${p2.id}:5`, on: true }));
    const board = ok(await bookBoard(book.id, klass.id));
    assert.deepEqual(
      board.rows.map((r) => [r.name, r.summary.round, r.review]),
      [
        ["민지", 2, ["근과 계수 5번"]],
        ["준호", 1, ["근과 계수 5번"]],
      ],
    );
    assert.deepEqual(board.missed[0], { key: `${p2.id}:5`, label: "근과 계수 5번", count: 2 });
    assert.deepEqual(board.reasons, [{ reason: "calc", count: 1 }]);
    assert.deepEqual(board.rows[0].reasons, [{ reason: "calc", count: 1 }]);

    // 묶음 범위를 줄여도 없는 번호는 버린다
    ok(await saveBook({ ...book, parts: [{ ...p1, to: 2 }, p2] }));
    await removeBookProgressOf(junho.id);
    assert.equal(ok(await bookBoard(book.id, klass.id)).rows[1].summary.review, 0);
    ok(await removeBook(book.id));
    assert.deepEqual(await readBooks(), []);
  });
});

test("정답 사진: 키 없으면 꺼짐, 읽으면 묶음에 맞춰 돌려줌(저장 안 함)", async () => {
  await runWithTenant("book-b", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    assert.deepEqual(await readAnswerKey([], IMAGE), { ok: false, error: "AI_NOT_SET" });
    process.env.ANTHROPIC_API_KEY = "test";
    assert.deepEqual(await readAnswerKey([], "x"), { ok: false, error: "BAD_IMAGE" });
    let prompt = "";
    globalThis.fetch = (async (_url: string, init: RequestInit) => {
      prompt = JSON.parse(String(init.body)).messages[0].content[1].text;
      const text = JSON.stringify({ sections: [{ name: "판별식", answers: [{ n: 1, a: "③" }, { n: 2, a: "5" }] }, { name: "부록", answers: [{ n: 50, a: "②" }] }] });
      return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
    }) as typeof fetch;
    const read = ok(await readAnswerKey([{ id: "aaaaaaaa", name: "판별식", from: 1, to: 10 }], IMAGE));
    assert.match(prompt, /판별식 \(1~10번\)/);
    assert.deepEqual(read.answers, { "aaaaaaaa:1": "③", "aaaaaaaa:2": "5" });
    assert.deepEqual(read.newParts, [{ name: "부록", from: 50, to: 50, answers: { 50: "②" } }]);

    globalThis.fetch = (async () => new Response(JSON.stringify({ content: [{ type: "text", text: '{"sections":[]}' }] }), { status: 200 })) as typeof fetch;
    assert.deepEqual(await readAnswerKey([], IMAGE), { ok: false, error: "UNREADABLE" });
    delete process.env.ANTHROPIC_API_KEY;
  });
});
