import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addReport,
  cardStatusAt,
  cleanCardInput,
  cleanPostInput,
  cleanTags,
  durationLabel,
  emptyReacts,
  joinCard,
  leaveCard,
  matchTargets,
  toggleReact,
  weekKeyOf,
  type IdeaCard,
  type IdeaPost,
  type SkillProfile,
} from "./rules.ts";

const post = (over: Partial<IdeaPost> = {}): IdeaPost => ({
  id: "p",
  kind: "call",
  author: "me",
  text: "구동부 설계 가능한 분?",
  tags: ["기계설계"],
  at: 0,
  reacts: emptyReacts(),
  comments: 0,
  answers: 0,
  firstAnswerMs: null,
  notified: 0,
  reports: [],
  hidden: false,
  cards: [],
  ...over,
});
const skill = (tags: string[], over: Partial<SkillProfile> = {}): SkillProfile => ({ tags, open: false, notify: true, at: 0, ...over });

test("태그: #·공백 빼고 소문자, 중복 없이 5개까지", () => {
  assert.deepEqual(cleanTags("#기계설계, #모터 제어 #React #react"), ["기계설계", "모터제어", "react"]);
  assert.equal(cleanTags("a b c d e f g".split(" ")).length, 5);
});

test("글: 종류·내용 필수, 사람 찾기 글은 태그가 있어야", () => {
  assert.deepEqual(cleanPostInput({ kind: "x", text: "가" }), { ok: false, error: "BAD_KIND" });
  assert.deepEqual(cleanPostInput({ kind: "idea", text: "  " }), { ok: false, error: "EMPTY_TEXT" });
  assert.deepEqual(cleanPostInput({ kind: "call", text: "설계 가능한 분?" }), { ok: false, error: "NEED_TAG" });
  assert.ok(cleanPostInput({ kind: "idea", text: "이런 거 어때?" }).ok, "아이디어 글은 태그 없어도 됨");
});

test("반응은 누르면 켜지고 다시 누르면 꺼진다", () => {
  const on = toggleReact(post(), "want", "a");
  assert.deepEqual(on.reacts.want, ["a"]);
  assert.deepEqual(toggleReact(on, "want", "a").reacts.want, []);
});

test("신고: 같은 사람은 한 번, 3명이면 숨김", () => {
  let p = addReport(post(), "a");
  p = addReport(p, "a");
  assert.equal(p.reports.length, 1);
  p = addReport(addReport(p, "b"), "c");
  assert.equal(p.hidden, true);
});

test("알림 대상: 알림 켠 사람 중 태그 겹치는 사람, 여유 있음 먼저, 글쓴이·한도 넘은 사람·차단 제외", () => {
  const rows = [
    { account: "me", skill: skill(["기계설계"]), weekCount: 0 },
    { account: "busy", skill: skill(["기계설계"]), weekCount: 10 },
    { account: "off", skill: skill(["기계설계"], { notify: false }), weekCount: 0 },
    { account: "other", skill: skill(["영상편집"]), weekCount: 0 },
    { account: "late", skill: skill(["기계설계"], { at: 1 }), weekCount: 0 },
    { account: "free", skill: skill(["기계설계"], { open: true }), weekCount: 0 },
    { account: "blocker", skill: skill(["기계설계"]), weekCount: 0 },
  ];
  assert.deepEqual(
    matchTargets(post(), rows, (a) => a === "blocker"),
    ["free", "late"],
  );
});

test("카드: 역할 1~8개·정원 1~5, 같은 이름은 하나로", () => {
  assert.deepEqual(cleanCardInput({ title: "가", roles: [] }), { ok: false, error: "BAD_ROLES" });
  assert.deepEqual(cleanCardInput({ title: "가", roles: [{ name: "개발", need: 9 }] }), { ok: false, error: "BAD_NEED" });
  const ok = cleanCardInput({
    title: " PPT  대체 툴 ",
    roles: [
      { name: "개발", need: 2 },
      { name: "개발", need: 1 },
      { name: "디자인", need: 1 },
    ],
  });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.title, "PPT 대체 툴");
    assert.equal(ok.value.roles.length, 2);
  }
});

test("카드 합류: 자리 옮기기, 정원, 다 차면 시작, 기간 지나면 보관", () => {
  const card: IdeaCard = {
    id: "c",
    postId: null,
    creator: "me",
    title: "툴",
    problem: "",
    roles: [
      { id: "dev", name: "개발", need: 1, members: ["me"] },
      { id: "design", name: "디자인", need: 1, members: [] },
    ],
    status: "forming",
    at: 0,
    until: 1000,
  };
  assert.deepEqual(joinCard(card, "dev", "a", 10), { ok: false, error: "SEAT_FULL" });
  const moved = joinCard(card, "design", "me", 10);
  assert.ok(moved.ok && moved.value.roles[0].members.length === 0 && moved.value.status === "forming", "다른 자리로 옮김");
  const full = joinCard(card, "design", "a", 10);
  assert.ok(full.ok && full.value.status === "started");
  if (full.ok) assert.deepEqual(leaveCard(full.value, "a", 10), { ok: false, error: "CARD_CLOSED" }, "시작하면 못 빠짐");
  assert.equal(cardStatusAt(card, 2000), "archived");
  assert.deepEqual(joinCard(card, "design", "a", 2000), { ok: false, error: "CARD_CLOSED" });
});

test("주 키는 한국 월요일, 걸린 시간 글자", () => {
  // 2026-12-07(월) 00:30 KST = 2026-12-06 15:30 UTC
  assert.equal(weekKeyOf(Date.UTC(2026, 11, 6, 15, 30)), "20261207");
  assert.equal(weekKeyOf(Date.UTC(2026, 11, 6, 14, 30)), "20261130", "일요일 밤은 지난주");
  assert.equal(durationLabel(30_000), "1분");
  assert.equal(durationLabel(3 * 3600_000), "3시간");
});
