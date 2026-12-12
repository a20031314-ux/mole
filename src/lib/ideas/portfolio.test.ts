import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanContact, cleanHandle, cleanSettings, defaultSettings, recordOf, rowChips, totalsChips } from "./portfolio.ts";
import { emptyRoom } from "./room.ts";
import type { IdeaCard } from "./rules.ts";
import type { MeetingRecord } from "./meeting.ts";

const card = (id: string, over: Partial<IdeaCard> = {}): IdeaCard => ({
  id,
  postId: null,
  creator: "a",
  title: `카드 ${id}`,
  problem: "",
  roles: [
    { id: "r1", name: "디자인", need: 1, members: ["a"] },
    { id: "r2", name: "개발", need: 2, members: ["b"] },
  ],
  status: "started",
  at: 1,
  until: 0,
  ...over,
});

test("주소 이름: 소문자·숫자·밑줄 3~20자, @ 떼고, 예약어는 막는다", () => {
  assert.deepEqual(cleanHandle("@MinJi_01"), { ok: true, value: "minji_01" });
  assert.deepEqual(cleanHandle(""), { ok: true, value: "" });
  assert.equal(cleanHandle("ab").ok, false);
  assert.equal(cleanHandle("_abc").ok, false);
  assert.equal(cleanHandle("민지").ok, false);
  assert.deepEqual(cleanHandle("admin"), { ok: false, error: "HANDLE_TAKEN" });
});

test("설정: 주소 이름이 없으면 웹 공개도 꺼진다", () => {
  const on = cleanSettings({ handle: "minji", web: true }, defaultSettings());
  assert.deepEqual(on, { ok: true, value: { handle: "minji", web: true, contact: true } });
  const off = cleanSettings({ handle: "" }, on.ok ? on.value : defaultSettings());
  assert.deepEqual(off, { ok: true, value: { handle: "", web: false, contact: true } });
  assert.equal(cleanSettings({ handle: "x" }, defaultSettings()).ok, false);
});

test("연락하기: 내용 필수, 연락처는 한 줄 80자", () => {
  assert.equal(cleanContact({ text: "  " }).ok, false);
  const ok = cleanContact({ text: "같이 일해요", reach: "a@b.c\n 010" });
  assert.deepEqual(ok, { ok: true, value: { text: "같이 일해요", reach: "a@b.c 010" } });
});

test("이력: 그 사람 것만 세고, 보관 카드는 빼고, 진행 중 먼저", () => {
  const room = { ...emptyRoom("c1", "s"), demoUrl: "self", web: true, owners: { "screen.home": "a", "screen.chat": "b", feature: "a" } };
  room.timeline = [
    { id: "1", kind: "merge", text: "", account: "a", at: 1 },
    { id: "2", kind: "merge", text: "", account: "b", at: 1 },
    { id: "3", kind: "task", text: "", account: "a", at: 1 },
    { id: "4", kind: "decision", text: "", account: "a", at: 1 },
  ];
  const meetings: MeetingRecord[] = [
    { id: "m1", title: "", startedAt: 0, endedAt: 0, summary: "", requests: 0, messages: 0, people: ["a", "b"] },
    { id: "m2", title: "", startedAt: 0, endedAt: 0, summary: "", requests: 0, messages: 0 },
  ];
  const cards = [card("c0", { status: "forming", at: 5, roles: [{ id: "r", name: "기획", need: 1, members: ["a"] }], creator: "z" }), card("c1"), card("c2", { status: "archived" })];
  const { rows, totals } = recordOf("a", cards, [null, room, null], [[], meetings, []], 2, (c) => c.status);
  assert.deepEqual(
    rows.map((r) => r.id),
    ["c1", "c0"],
  );
  assert.deepEqual(rows[0], {
    id: "c1",
    title: "카드 c1",
    status: "started",
    role: "디자인",
    made: true,
    screens: 1,
    merges: 1,
    tasks: 1,
    decisions: 1,
    meetings: 1,
    demo: true,
    structure: false,
    web: true,
    at: 1,
  });
  assert.equal(rows[1].made, false);
  assert.deepEqual(rowChips(rows[0]), ["화면 1", "PR 1", "할 일 1", "결정 1", "회의 1"]);
  assert.deepEqual(totals, { projects: 2, screens: 1, merges: 1, tasks: 1, decisions: 1, meetings: 1, demos: 1, ideas: 2 });
  assert.deepEqual(
    totalsChips(totals).map((c) => c.label),
    ["프로젝트", "데모", "화면", "합친 PR", "끝낸 할 일", "결정", "회의", "아이디어"],
  );
});
