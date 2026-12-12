import { test } from "node:test";
import assert from "node:assert/strict";
import { actionInfo, matchActions, namesIn, parseClock, parseDayOffset, parseMinutes, soundsLikeDo, SURE_ACTION, type NaviAction } from "./actions.ts";
import { currentSubject, dropSubject, pushSubject } from "./context.ts";
import { naviPrompt, parseAnswer } from "../server/naviAsk.ts";
import { blockOf, meetingTitle, pickSlots } from "../ideas/naviParse.ts";

const noop = async () => ({ text: "" });
const actions: NaviAction[] = [
  { id: "meeting.plan", label: "회의 잡기", words: ["회의 잡", "회의 예약", "회의", "미팅"], describe: "회의", needs: "room", run: noop },
  { id: "space.add", label: "공간에 블록 추가", words: ["보이스룸", "블록", "추가"], describe: "블록", needs: "room", run: noop },
  { id: "launch.status", label: "출시 체크리스트", words: ["출시", "체크리스트", "뭐 남았"], describe: "출시", needs: "room", run: noop },
];
const room = { kind: "room", id: "c1", label: "mole", section: "tasks", targets: [{ id: "launch", label: "출시" }] };

test("비서: 길이·날·시각 읽기(한국어·영어)", () => {
  assert.equal(parseMinutes("민수랑 내일 30분 회의"), 30);
  assert.equal(parseMinutes("한 시간 반"), 90);
  assert.equal(parseMinutes("1시간"), 60);
  assert.equal(parseMinutes("45 min sync"), 45);
  assert.equal(parseMinutes("회의 잡아줘"), null);
  // 오늘이 수요일(3)
  assert.equal(parseDayOffset("내일", 3), 1);
  assert.equal(parseDayOffset("모레 오후", 3), 2);
  assert.equal(parseDayOffset("금요일에", 3), 2);
  assert.equal(parseDayOffset("다음 주 월요일", 3), 5);
  assert.equal(parseDayOffset("tomorrow", 3), 1);
  assert.equal(parseDayOffset("회의", 3), null);
  assert.equal(parseClock("오후 3시"), 15 * 60);
  assert.equal(parseClock("3시 반"), 15 * 60 + 30);
  assert.equal(parseClock("오전 10시"), 10 * 60);
  assert.equal(parseClock("11:30am"), 11 * 60 + 30);
  assert.equal(parseClock("내일"), null);
});

test("비서: 이름은 두 글자 이상, 조사가 붙어도", () => {
  assert.deepEqual(namesIn("민수랑 지은님하고 회의", ["민수", "지은", "A", "도윤"]), ["민수", "지은"]);
  assert.deepEqual(namesIn("하린이랑 회의", ["최하린 · 전자공학", "강민서 · 경영"]), ["최하린 · 전자공학"]);
  assert.deepEqual(namesIn("meet with Alex", ["Alex Kim", "Bo"]), ["Alex Kim"]);
});

test("비서: 시키는 말이면 동작, 묻는 말은 자리 찾기로", () => {
  assert.ok(soundsLikeDo("민수랑 내일 30분 회의 잡아줘"));
  assert.ok(!soundsLikeDo("회의 어디서 해?"));
  const hits = matchActions("민수랑 내일 30분 회의 잡아줘", actions, room);
  assert.equal(hits[0].action.id, "meeting.plan");
  assert.ok(hits[0].score >= SURE_ACTION);
  assert.equal(matchActions("여기 보이스룸 하나 추가해줘", actions, room)[0].action.id, "space.add");
  assert.equal(matchActions("출시 체크리스트 뭐 남았어?", actions, room)[0].action.id, "launch.status");
  // 방 밖이면 점수 반(고를 수는 있음).
  assert.ok(matchActions("출시 체크리스트 뭐 남았어?", actions, null)[0].score < matchActions("출시 체크리스트 뭐 남았어?", actions, room)[0].score);
  // 일본어·스페인어 말에는 맞는 동작이 없다(낱말 길) → AI로.
  assert.equal(matchActions("明日ミンスと会議", actions, room).length, 0);
  assert.equal(matchActions("agenda una reunión mañana", actions, room).length, 0);
});

test("비서: 지금 화면은 가장 위에 올린 것, 내리면 아래 것", () => {
  const a = Symbol("a");
  const b = Symbol("b");
  pushSubject(a, { kind: "room", id: "c1", label: "첫 방" });
  pushSubject(b, { kind: "profile", id: "u1", label: "민수" });
  assert.equal(currentSubject()?.kind, "profile");
  dropSubject(b);
  assert.equal(currentSubject()?.label, "첫 방");
  dropSubject(a);
  assert.equal(currentSubject(), null);
});

test("비서 AI: 동작 목록·지금 대상을 글로, 목록에 없는 동작은 버림", () => {
  const text = naviPrompt("내일 회의", [], "ideas", {}, { actions: actionInfo(actions), subject: { kind: "room", label: "mole", section: "tasks", targets: ["launch"] }, today: "2026-12-12 (토)" });
  assert.match(text, /meeting\.plan \| 회의 잡기 \| 회의 \(대상: room\)/);
  assert.match(text, /지금 대상\(여기\): room "mole", 칸 tasks, 열 수 있는 칸 launch/);
  assert.match(text, /오늘: 2026-12-12/);
  const allowed = new Set(["meeting.plan"]);
  assert.deepEqual(parseAnswer('{"answer":"잡을게요","places":[],"action":{"id":"meeting.plan","args":{"minutes":30,"people":["민수"],"bad key":1,"x":{"y":1}}}}', new Set(), allowed), {
    answer: "잡을게요",
    places: [],
    action: { id: "meeting.plan", args: { minutes: 30, people: ["민수"] } },
  });
  assert.equal(parseAnswer('{"answer":"","places":[],"action":{"id":"deploy.prod","args":{}}}', new Set(), allowed).action, undefined);
});

test("회의: 그날 시각만, 원하는 시각에 가까운 것, 모두 되는 것 먼저", () => {
  const now = new Date(2026, 11, 12, 9, 0).getTime(); // 12/12 9:00
  const at = (d: number, h: number, missing: string[] = []) => ({ start: new Date(2026, 11, d, h).getTime(), end: new Date(2026, 11, d, h, 30).getTime(), missing });
  const slots = [at(12, 14), at(13, 10), at(13, 15, ["지은"]), at(13, 16), at(14, 11)];
  assert.deepEqual(pickSlots(slots, now, 1, null).map((s) => new Date(s.start).getHours()), [10, 16, 15]);
  assert.deepEqual(pickSlots(slots, now, 1, 15 * 60).map((s) => new Date(s.start).getHours()), [16, 10, 15]);
  assert.equal(pickSlots(slots, now, null, null, 2).length, 2);
});

test("회의 제목·블록 종류 읽기", () => {
  assert.equal(meetingTitle("민수랑 내일 30분 회의 잡아줘"), "회의");
  assert.equal(meetingTitle("‘디자인 리뷰’ 내일 잡아줘"), "디자인 리뷰");
  assert.equal(meetingTitle("스프린트 회의 잡아줘"), "스프린트 회의");
  assert.equal(blockOf("여기 보이스룸 하나 추가해줘")?.kind, "voice");
  assert.equal(blockOf("체크리스트 넣어줘")?.kind, "checklist");
  assert.equal(blockOf("뭔가 넣어줘"), null);
});
