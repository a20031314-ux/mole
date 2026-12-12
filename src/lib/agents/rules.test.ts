import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_LIMITS, checkScript, cleanPersonas, cleanReply, cleanScript, delayOf, jsonOf, pickResponders, replyPrompt, scriptPrompt, type Persona } from "./rules.ts";

const sample = JSON.parse(readFileSync(new URL("../../../scripts/agents-sample/campus-community.json", import.meta.url), "utf8")) as { personas: unknown; script: unknown };
const personas = (() => {
  const r = cleanPersonas(sample.personas);
  assert.ok(r.ok);
  return r.value;
})();

test("페르소나: 이름 필수, 키 중복 안 됨, 태그 정리, 최대 100명", () => {
  assert.equal(personas.length, 8);
  assert.deepEqual(cleanPersonas([{ nickname: " 이나 ", tags: ["#React", "react", " 앱 개발 "], tone: "짧게" }]), { ok: true, value: [{ key: "p1", nickname: "이나", tags: ["react", "앱개발"], tone: "짧게" }] });
  assert.deepEqual(cleanPersonas([{ key: "a", nickname: "x" }, { key: "a", nickname: "y" }]), { ok: false, error: "BAD_PERSONAS" });
  assert.deepEqual(cleanPersonas([]), { ok: false, error: "BAD_PERSONAS" });
  assert.equal((cleanPersonas(Array.from({ length: 130 }, (_, i) => ({ nickname: `n${i}` }))) as { value: Persona[] }).value.length, AGENT_LIMITS.personas);
});

test("대본: 예시 대본이 통과, 없는 사람·참조·모르는 종류는 막힘, 시간순 정렬", () => {
  const script = cleanScript(sample.script, personas);
  assert.ok(script.ok);
  assert.equal(script.value.length, 25);
  assert.deepEqual(checkScript(script.value, personas), []);
  assert.deepEqual(cleanScript([{ after: 0, persona: "zz", kind: "post", ref: "a", text: "x" }], personas), { ok: false, error: "BAD_SCRIPT" });
  assert.deepEqual(cleanScript([{ after: 0, persona: "p1", kind: "comment", on: "nope", ref: "b", text: "x" }], personas), { ok: false, error: "BAD_SCRIPT" });
  assert.deepEqual(cleanScript([{ after: 0, persona: "p1", kind: "dance" }], personas), { ok: false, error: "BAD_SCRIPT" });
  const sorted = cleanScript([{ after: 5, persona: "p1", kind: "post", ref: "a", text: "x" }, { after: 9, persona: "p2", kind: "comment", on: "a", ref: "b", text: "y" }], personas);
  assert.ok(sorted.ok);
  assert.equal(sorted.value[0].kind === "post" && sorted.value[0].board, "ideas", "게시판 없으면 ideas");
});

test("반응할 사람: 태그 겹치는 사람 먼저, 1~2명", () => {
  let i = 0;
  const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.4];
  const rand = () => seq[i++ % seq.length];
  const picked = pickResponders({ personas, tags: ["아두이노"], text: "센서 회로", exclude: [], rand });
  assert.ok(picked.length >= 1 && picked.length <= 2);
  assert.equal(picked[0].key, "p7");
  assert.equal(delayOf(0), AGENT_LIMITS.delayMinMs);
  assert.equal(delayOf(1), AGENT_LIMITS.delayMaxMs);
});

test("AI 답 정리·JSON 꺼내기", () => {
  assert.equal(cleanReply("PASS"), null);
  assert.equal(cleanReply("여기 https://x.com"), null);
  assert.equal(cleanReply("010-1234-5678"), null);
  assert.equal(cleanReply('"김가온 · 경영 (가상): 좋아요"'), "좋아요");
  assert.equal(cleanReply("김가온 (AI): 좋아요"), "좋아요");
  assert.equal(cleanReply("가".repeat(300))?.length, AGENT_LIMITS.reply);
  assert.deepEqual(jsonOf('설명 {"a":1} 끝'), { a: 1 });
  assert.equal(jsonOf("없음"), null);
});

test("프롬프트: 앱 이름·설명, 가상 표시, 실명 대신 번호", () => {
  const app = { name: "캠퍼스톡", description: "우리 학교 커뮤니티" };
  const text = replyPrompt({ app, persona: personas[0], post: { text: "빈 강의실", tags: [] }, thread: [{ who: "사람1", text: "좋아요" }], replyTo: { who: "사람1", text: "좋아요" } });
  assert.match(text, /"캠퍼스톡"\(우리 학교 커뮤니티\)/);
  assert.match(text, /\(AI\)/);
  assert.match(text, /당신이 답할 댓글 — 사람1/);
  assert.match(scriptPrompt(app, personas, ["ideas"]), /p8: 오이든/);
});

test("사용자 풀: AI 없이 N명 — 이름만, 안 겹침, 키는 이어서(관심은 줄 때만)", async () => {
  const { generatePersonas, reactsFor } = await import("./rules.ts");
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const made = generatePersonas({ count: 50, rand, from: 9, taken: ["김가온"] });
  assert.equal(made.length, 50);
  assert.equal(made[0].key, "p9");
  const names = made.map((p) => p.nickname);
  assert.equal(new Set(names).size, 50);
  assert.ok(!names.includes("김가온"));
  assert.ok(made.every((p) => !p.nickname.includes("·") && p.tags.length === 0 && p.tone === ""));
  assert.ok(cleanPersonas(made).ok, "만든 풀은 저장 검사를 통과");
  const tagged = generatePersonas({ count: 3, interests: ["맛집"], rand });
  assert.ok(tagged.every((p) => p.tags.join() === "맛집"));
  assert.deepEqual([reactsFor(1), reactsFor(20), reactsFor(50), reactsFor(100)], [2, 4, 10, 12]);
});

test("평소 활동: 설정 범위, 새벽 쉼, 간격, 반응 계획, 글 재료 정리", async () => {
  const { cleanAmbient, quietHour, nextPostGap, reactPlan, cleanPool } = await import("./rules.ts");
  assert.deepEqual(cleanAmbient({ postsPerDay: 999, reactsPerPost: -3, commentsPerPost: "2" }), { postsPerDay: AGENT_LIMITS.postsPerDay, reactsPerPost: 0, commentsPerPost: 2 });
  assert.deepEqual(cleanAmbient(null), { postsPerDay: 0, reactsPerPost: 6, commentsPerPost: 2 }, "기본은 반응만");
  assert.equal(quietHour(Date.UTC(2026, 0, 1, 18)), true, "한국 새벽 3시");
  assert.equal(quietHour(Date.UTC(2026, 0, 1, 3)), false, "한국 낮 12시");
  assert.equal(nextPostGap(12, 0.5), 2 * 3_600_000);
  const plan = reactPlan(6, () => 0.99);
  assert.equal(plan.length, 6);
  assert.ok(plan.every((ms, i) => ms >= 120_000 && ms <= 120_000 + 3 * 3_600_000 && (i === 0 || ms >= plan[i - 1])));
  assert.deepEqual(reactPlan(0, () => 0.5), []);
  const pool = cleanPool([{ text: "오늘 학식 뭐 나와요?", tags: ["#학식"], board: "ideas", persona: "p1" }, { text: "연락 010-1234-5678" }, { text: "" }], personas, ["ideas"]);
  assert.deepEqual(pool, [{ text: "오늘 학식 뭐 나와요?", tags: ["학식"], board: "ideas", persona: "p1" }]);
});
