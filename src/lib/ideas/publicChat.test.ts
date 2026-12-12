import { test } from "node:test";
import assert from "node:assert/strict";
import { postChat, toggleLike, topAgreed, type PublicChatMessage } from "./publicChat.ts";

const NOW = Date.UTC(2026, 11, 11, 3);

test("공개 채팅: 3초 간격, 대상이 붙으면 건의, 건의 하루 10개, 멤버는 제한 없음", () => {
  let list: PublicChatMessage[] = [];
  const say = (author: string, at: number, kind = "chat", ref?: { kind: "screen"; id: string; label: string }, host = false) =>
    postChat(list, { id: `${author}${at}`, author, text: "  글 ", kind, ref, now: at, host });
  const a = say("u", NOW);
  assert.ok(a.ok);
  list = a.value.list;
  assert.equal(a.value.message.text, "글");
  assert.deepEqual(say("u", NOW + 1000), { ok: false, error: "MEET_SLOW" });
  const fixed = say("u", NOW + 4000, "chat", { kind: "screen", id: "ideas", label: "아이디어" });
  assert.ok(fixed.ok);
  assert.equal(fixed.value.message.kind, "suggest", "고치자로 오면 건의");
  list = fixed.value.list;
  for (let i = 0; i < 9; i += 1) {
    const r = say("u", NOW + 10_000 * (i + 1), "suggest");
    assert.ok(r.ok);
    list = r.value.list;
  }
  assert.deepEqual(say("u", NOW + 200_000, "suggest"), { ok: false, error: "CHAT_SUGGESTS" });
  assert.ok(say("u", NOW + 86_400_000 + 20_000, "suggest").ok, "다음 날은 다시");
  assert.ok(say("host", NOW + 200_000, "suggest", undefined, true).ok);
  assert.deepEqual(say("u", NOW + 300_000, "chat").ok, true, "채팅은 됨");
  assert.deepEqual(postChat(list, { id: "x", author: "z", text: "   ", kind: "chat", now: NOW, host: false }), { ok: false, error: "EMPTY_TEXT" });
});

test("공개 채팅 공감: 내 글 빼고 넣기/빼기, 2 이상 많은 순 3개가 위에, 요청·숨김은 빠짐", () => {
  const msg = (id: string, author: string, at: number, extra: Partial<PublicChatMessage> = {}): PublicChatMessage => ({ id, author, text: id, at, kind: "chat", hidden: false, requestId: null, ...extra });
  let list = [msg("a", "u1", 1), msg("b", "u2", 2), msg("c", "u3", 3), msg("d", "u4", 4), msg("e", "u5", 5)];
  assert.deepEqual(toggleLike(list, "a", "u1"), { ok: false, error: "OWN_POST" });
  assert.deepEqual(toggleLike(list, "zz", "u1"), { ok: false, error: "NOT_FOUND" });
  const like = (id: string, who: string) => {
    const r = toggleLike(list, id, who);
    assert.ok(r.ok);
    list = r.value.list;
    return r.value.on;
  };
  assert.equal(like("a", "u2"), true);
  assert.equal(like("a", "u2"), false, "다시 누르면 취소");
  assert.deepEqual(topAgreed(list), [], "공감 1 이하는 고정 안 됨");
  ["u1", "u3", "u4"].forEach((w) => like("b", w));
  ["u1", "u2"].forEach((w) => like("c", w));
  ["u1", "u2"].forEach((w) => like("d", w));
  ["u1", "u2", "u3", "u6"].forEach((w) => like("e", w));
  assert.deepEqual(topAgreed(list).map((m) => m.id), ["e", "b", "d"], "많은 순, 같으면 최근");
  list = list.map((m) => (m.id === "e" ? { ...m, requestId: "r1" } : m.id === "b" ? { ...m, hidden: true } : m));
  assert.deepEqual(topAgreed(list).map((m) => m.id), ["d", "c"]);
});
