import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanStreamUrl, newMeeting, parseDrafts, postMessage, recordOf, transcriptOf, youtubeEmbed } from "./meeting.ts";

const NOW = Date.UTC(2026, 11, 11, 3);
const base = () => newMeeting({ id: "m1", title: "요청 정리", streamUrl: "", host: "h", now: NOW });

test("방송 주소: https만, 유튜브는 끼워 넣을 주소로", () => {
  assert.deepEqual(cleanStreamUrl("http://x.com"), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanStreamUrl(""), { ok: true, value: "" });
  assert.equal(youtubeEmbed("https://www.youtube.com/watch?v=abcDEF12345"), "https://www.youtube-nocookie.com/embed/abcDEF12345?autoplay=1");
  assert.equal(youtubeEmbed("https://youtube.com/live/abcDEF12345?feature=share"), "https://www.youtube-nocookie.com/embed/abcDEF12345?autoplay=1");
  assert.equal(youtubeEmbed("https://youtu.be/abcDEF12345"), "https://www.youtube-nocookie.com/embed/abcDEF12345?autoplay=1");
  assert.equal(youtubeEmbed("https://discord.gg/abc"), "");
});

test("글: 3초 간격, 건의 5개, 막힌 사람·끝난 회의는 못 씀, 진행자는 제한 없음", () => {
  let m = base();
  const say = (author: string, at: number, kind = "chat", host = false) => postMessage(m, { id: `${author}${at}`, author, text: " 안녕 ", kind, now: at, host });
  const first = say("u", NOW);
  assert.ok(first.ok);
  m = first.value.meeting;
  assert.equal(first.value.message.text, "안녕");
  assert.deepEqual(say("u", NOW + 1000), { ok: false, error: "MEET_SLOW" });
  assert.ok(say("h", NOW + 1000, "chat", true).ok);
  for (let i = 1; i <= 5; i += 1) {
    const r = say("u", NOW + i * 4000, "suggest");
    assert.ok(r.ok);
    m = r.value.meeting;
  }
  assert.deepEqual(say("u", NOW + 40_000, "suggest"), { ok: false, error: "MEET_SUGGESTS" });
  assert.ok(say("u", NOW + 40_000, "chat").ok, "채팅은 됨");
  assert.deepEqual(postMessage({ ...m, muted: ["u"] }, { id: "x", author: "u", text: "a", kind: "chat", now: NOW + 99_000, host: false }), { ok: false, error: "MEET_MUTED" });
  assert.deepEqual(postMessage({ ...m, endedAt: NOW }, { id: "x", author: "h", text: "a", kind: "chat", now: NOW, host: true }), { ok: false, error: "MEET_ENDED" });
  assert.equal(recordOf({ ...m, endedAt: NOW + 1 }).messages, 6);
});

test("AI 초안: 이름 대신 번호, 숨긴 글·요청이 된 글 빼고, 답의 번호를 글 id로", () => {
  const m = {
    ...base(),
    messages: [
      { id: "a", author: "u1", text: "버튼이 작아요", at: NOW, kind: "suggest" as const, hidden: false, requestId: null },
      { id: "b", author: "u2", text: "광고", at: NOW, kind: "chat" as const, hidden: true, requestId: null },
      { id: "c", author: "u1", text: "이미 요청함", at: NOW, kind: "chat" as const, hidden: false, requestId: "r1" },
      { id: "d", author: "u3", text: "버튼 키워 주세요", at: NOW, kind: "chat" as const, hidden: false, requestId: null },
    ],
  };
  const { lines, ids } = transcriptOf(m, true);
  assert.deepEqual(ids, ["a", "d"]);
  assert.match(lines, /\[0\] 건의 · 사람1: 버튼이 작아요/);
  assert.match(lines, /\[1\] 채팅 · 사람2: 버튼 키워 주세요/);
  let n = 0;
  const drafts = parseDrafts('설명\n{"drafts":[{"text":"버튼을 키운다","from":[0,1,1,9]},{"text":"","from":[0]}]}', ids, () => `d${(n += 1)}`);
  assert.deepEqual(drafts, [{ id: "d1", text: "버튼을 키운다", from: ["a", "d"] }]);
  assert.deepEqual(
    parseDrafts("모름", ids, () => "x"),
    [],
  );
});
