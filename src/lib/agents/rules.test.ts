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

test("페르소나: 이름 필수, 키 중복 안 됨, 태그 정리, 최대 12명", () => {
  assert.equal(personas.length, 8);
  assert.deepEqual(cleanPersonas([{ nickname: " 이나 ", tags: ["#React", "react", " 앱 개발 "], tone: "짧게" }]), { ok: true, value: [{ key: "p1", nickname: "이나", tags: ["react", "앱개발"], tone: "짧게" }] });
  assert.deepEqual(cleanPersonas([{ key: "a", nickname: "x" }, { key: "a", nickname: "y" }]), { ok: false, error: "BAD_PERSONAS" });
  assert.deepEqual(cleanPersonas([]), { ok: false, error: "BAD_PERSONAS" });
  assert.equal((cleanPersonas(Array.from({ length: 20 }, (_, i) => ({ nickname: `n${i}` }))) as { value: Persona[] }).value.length, AGENT_LIMITS.personas);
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
  assert.equal(cleanReply("가".repeat(300))?.length, AGENT_LIMITS.reply);
  assert.deepEqual(jsonOf('설명 {"a":1} 끝'), { a: 1 });
  assert.equal(jsonOf("없음"), null);
});

test("프롬프트: 앱 이름·설명, 가상 표시, 실명 대신 번호", () => {
  const app = { name: "캠퍼스톡", description: "우리 학교 커뮤니티" };
  const text = replyPrompt({ app, persona: personas[0], post: { text: "빈 강의실", tags: [] }, thread: [{ who: "사람1", text: "좋아요" }], replyTo: { who: "사람1", text: "좋아요" } });
  assert.match(text, /"캠퍼스톡"\(우리 학교 커뮤니티\)/);
  assert.match(text, /\(가상\)/);
  assert.match(text, /당신이 답할 댓글 — 사람1/);
  assert.match(scriptPrompt(app, personas, ["ideas"]), /p8: 오이든/);
});
