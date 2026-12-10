import { test } from "node:test";
import assert from "node:assert/strict";
import { BOT_LIMITS, PERSONAS, checkScript, cleanReply, delayOf, pickResponders, replyPrompt } from "./bots.ts";
import { DEMO_SCRIPT } from "./demoScript.ts";

test("대본: 모든 줄의 가상 사용자·참조가 맞다", () => {
  assert.deepEqual(checkScript(DEMO_SCRIPT), []);
  assert.ok(DEMO_SCRIPT.some((l) => l.after <= 5 && l.kind === "post"), "처음 몇 분 안에 글이 있다");
  assert.deepEqual(checkScript([{ after: 0, bot: "p1", kind: "comment", ref: "x", on: "nope", text: "a" }]), [0]);
});

test("반응할 사람: 태그 겹치는 사람 먼저, 1~2명, 제외한 사람 빼고", () => {
  let i = 0;
  const seq = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.4];
  const rand = () => seq[i++ % seq.length];
  const picked = pickResponders({ tags: ["아두이노"], text: "센서 회로 만들 사람", exclude: [], rand });
  assert.ok(picked.length >= 1 && picked.length <= 2);
  assert.equal(picked[0].key, "p7");
  assert.ok(!pickResponders({ tags: ["아두이노"], text: "", exclude: ["p7"], rand }).some((p) => p.key === "p7"));
});

test("지연은 1~10분", () => {
  assert.equal(delayOf(0), BOT_LIMITS.delayMinMs);
  assert.equal(delayOf(1), BOT_LIMITS.delayMaxMs);
});

test("AI 답 정리: PASS·링크·연락처는 버리고, 이름표·따옴표 떼고, 길이 자름", () => {
  assert.equal(cleanReply("PASS"), null);
  assert.equal(cleanReply("여기 보세요 https://x.com"), null);
  assert.equal(cleanReply("010-1234-5678로 연락 주세요"), null);
  assert.equal(cleanReply('"김가온 · 경영 (가상): 좋아요, 같이 해요"'), "좋아요, 같이 해요");
  assert.equal(cleanReply("가".repeat(300))?.length, BOT_LIMITS.reply);
});

test("프롬프트: 가상이라는 것·규칙·맥락이 들어가고 실명 대신 번호", () => {
  const text = replyPrompt({ persona: PERSONAS[0], post: { text: "빈 강의실 앱", tags: ["앱개발"], kind: "idea" }, thread: [{ who: "사람1", text: "좋아요" }], replyTo: { who: "사람1", text: "좋아요" } });
  assert.match(text, /가상 사용자/);
  assert.match(text, /PASS/);
  assert.match(text, /- 사람1: 좋아요/);
  assert.match(text, /당신이 답할 댓글 — 사람1/);
});
