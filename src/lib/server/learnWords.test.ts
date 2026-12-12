import { test } from "node:test";
import assert from "node:assert/strict";
import { runWithTenant } from "@community/core/server/tenant.ts";
import { addClass, addStudents, learnOutline, listProblems, readProblem, readSheets, saveMarks } from "./learnStore.ts";
import { makeWordTests, previewWords, readWordBook, readWordBooks, removeWordBook, saveWordBook } from "./learnWords.ts";

delete process.env.KV_REST_API_URL;
delete process.env.UPSTASH_REDIS_REST_URL;

const ok = <T,>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

const PASTE = `# Day 1
abandon 포기하다
ability
able 할 수 있는
absent 결석한
# Day 2
accept 받아들이다
achieve
went
give up 포기하다`;

test("📗 단어장: 붙여넣기 미리 보기 → 저장 → 시험지(반 공통·학생마다) → 틀린 단어만 → 고치기·지우기", async () => {
  await runWithTenant("words-a", async () => {
    const klass = ok(await addClass("중2 A"));
    const [minji, junho] = ok(await addStudents("민지\n준호", klass.id));

    // 미리 보기: 뜻이 비면 데이터에서, 예문도
    const preview = previewWords(PASTE);
    assert.deepEqual(preview.units.map((u) => [u.name, u.words.length]), [["Day 1", 4], ["Day 2", 4]]);
    const ability = preview.units[0].words.find((w) => w.w === "ability")!;
    assert.equal(ability.m, "능력");
    assert.ok(ability.ex?.text.includes(ability.ex.blank));
    assert.equal(preview.units[1].words.find((w) => w.w === "give up")!.ex, undefined);

    assert.deepEqual(await saveWordBook({ title: "" }), { ok: false, error: "NO_TITLE" });
    assert.deepEqual(await saveWordBook({ title: "워드마스터", units: [] }), { ok: false, error: "NO_WORDS" });
    let book = ok(
      await saveWordBook({
        title: "워드마스터 중등",
        classIds: [klass.id, "없는반"],
        units: preview.units.map((u) => ({ name: u.name, words: u.words.map((w) => ({ w: w.w, m: w.m })) })),
      }),
    );
    assert.deepEqual(book.classIds, [klass.id]);
    assert.equal((await readWordBooks())[0].count, 8);
    assert.deepEqual(await saveWordBook({ title: "워드마스터 중등", units: [{ name: "1", words: [{ w: "cat" }] }] }), { ok: false, error: "SAME_NAME" });
    // 문제은행에 단원 "📗 워드마스터 중등" + 개념 Day 1·Day 2(문제는 아직 없음)
    let unit = (await learnOutline()).units.find((u) => u.id === book.unit)!;
    assert.equal(unit.name, "📗 워드마스터 중등");
    assert.deepEqual(unit.concepts.map((c) => c.name), ["Day 1", "Day 2"]);
    assert.equal((await listProblems(book.units[0].concept)).length, 0);

    // 반 공통: Day 1 전체 영→한·한→영
    assert.deepEqual(await makeWordTests({ book: book.id, types: [], classId: klass.id }), { ok: false, error: "NO_TYPES" });
    assert.deepEqual(await makeWordTests({ book: book.id, types: ["ek"], classId: "없는반" }), { ok: false, error: "NO_CLASS" });
    const common = ok(await makeWordTests({ book: book.id, units: [book.units[0].id], types: ["ek", "ke"], count: 20, classId: klass.id, mode: "common", seed: 5 }, Date.UTC(2026, 10, 23)));
    assert.equal(common.sheets.length, 1);
    const sheet = common.sheets[0];
    assert.equal(sheet.student, null);
    assert.equal(sheet.items.length, 4);
    assert.match(sheet.title, /^워드마스터 중등 Day 1 11\/2[34]$/);
    assert.ok(sheet.items.every((i) => i.kind === "now" && i.concept === book.units[0].concept));
    const [detail] = await readSheets([sheet.id]);
    assert.equal(detail.items.length, 4, "문제가 문제은행에 만들어져 시험지에서 보임");
    assert.equal((await listProblems(book.units[0].concept)).length, 4);

    // 다시 내면 같은 문제를 쓴다(새로 만들지 않음)
    ok(await makeWordTests({ book: book.id, units: [book.units[0].id], types: ["ek", "ke"], count: 20, classId: klass.id, mode: "common", seed: 9 }));
    assert.ok((await listProblems(book.units[0].concept)).length <= 8);

    // 학생마다: 두 장, 개수 제한
    const each = ok(await makeWordTests({ book: book.id, types: ["ek", "ke", "fill"], count: 3, classId: klass.id, mode: "each", seed: 1 }));
    assert.deepEqual(each.sheets.map((s) => s.student), [minji.id, junho.id]);
    assert.ok(each.sheets.every((s) => s.items.length === 3));
    assert.match(each.sheets[0].title, /전체/);

    // 틀린 단어만: 민지는 Day 1 문제 하나 틀림, 준호는 다 맞음
    book = (await readWordBook(book.id))!;
    const abandon = book.units[0].words.find((w) => w.w === "abandon")!;
    const otherIds = book.units[0].words.filter((w) => w.w !== "abandon").flatMap((w) => Object.values(w.q ?? {}));
    const abandonIds = Object.values(abandon.q ?? {});
    assert.ok(abandonIds.length > 0);
    ok(
      await saveMarks("단어 1", [
        ...abandonIds.map((p) => ({ student: minji.id, problem: p, correct: false })),
        ...[...abandonIds, ...otherIds].map((p) => ({ student: junho.id, problem: p, correct: true })),
      ]),
    );
    const wrong = ok(await makeWordTests({ book: book.id, types: ["ek", "ke", "fill"], classId: klass.id, mode: "wrong" }));
    assert.equal(wrong.skipped, 1);
    assert.equal(wrong.sheets.length, 1);
    assert.equal(wrong.sheets[0].student, minji.id);
    assert.equal(wrong.sheets[0].items.length, 1);
    assert.equal(wrong.sheets[0].items[0].kind, "weak");
    assert.match(wrong.sheets[0].title, /틀린 단어/);

    // 고치기: abandon 뜻을 바꾸면 그 문제도 고쳐짐(아이디 그대로), able을 빼면 그 문제는 지워짐
    const ableIds = Object.values(book.units[0].words.find((w) => w.w === "able")!.q ?? {});
    book = ok(
      await saveWordBook({
        id: book.id,
        title: "워드마스터 중등",
        classIds: [klass.id],
        units: book.units.map((u) => ({
          id: u.id,
          name: u.name,
          words: u.words.filter((w) => w.w !== "able").map((w) => ({ w: w.w, m: w.w === "abandon" ? "버리다" : w.m })),
        })),
      }),
    );
    const keId = book.units[0].words.find((w) => w.w === "abandon")!.q?.ke;
    if (keId) assert.match((await readProblem(keId))!.text, /버리다/);
    for (const id of ableIds) assert.equal(await readProblem(id), null);

    // 이름 바꾸면 문제은행 단원 이름도
    book = ok(await saveWordBook({ id: book.id, title: "워드마스터", classIds: [], units: book.units.map((u) => ({ id: u.id, name: u.name, words: u.words })) }));
    unit = (await learnOutline()).units.find((u) => u.id === book.unit)!;
    assert.equal(unit.name, "📗 워드마스터");

    // 지우기: 문제·단원도 사라짐
    ok(await removeWordBook(book.id));
    assert.equal(await readWordBook(book.id), null);
    assert.deepEqual(await readWordBooks(), []);
    assert.equal((await learnOutline()).units.some((u) => u.id === book.unit), false);
  });
});
