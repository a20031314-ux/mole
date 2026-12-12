import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPlaces, openHref, withHelpWords, type Access } from "./places.ts";
import { matchPlaces, SURE_SCORE } from "./match.ts";
import { naviPrompt, parseAnswer } from "../server/naviAsk.ts";

const structure = {
  screens: [
    {
      id: "ideas",
      label: "아이디어",
      open: "?tab=ideas",
      feature: "ideas",
      parts: [
        { id: "ideas.ideas", label: "아이디어", parent: null },
        { id: "ideas.room", label: "프로젝트 방", parent: "ideas.ideas" },
        { id: "ideas.meeting", label: "회의", parent: "ideas.room" },
      ],
    },
    { id: "me", label: "내 정보", open: "?tab=me", feature: null, parts: [{ id: "me.mypage", label: "내 정보", parent: null }] },
    { id: "book", label: "예약", open: "?tab=book", feature: "book", parts: [] },
  ],
};

const member: Access = { screens: ["ideas", "me"], admin: [], ops: false };
const operator: Access = { screens: ["ideas", "me"], admin: ["brand", "people"], ops: true };

test("지도: 열 수 있는 화면·구역만, 구역은 위 이름까지 경로로", () => {
  const places = buildPlaces(structure, member);
  assert.deepEqual(
    places.map((p) => p.id),
    ["ideas", "ideas.room", "ideas.meeting", "me"],
  );
  const meeting = places.find((p) => p.id === "ideas.meeting")!;
  assert.deepEqual(meeting.path, ["아이디어", "프로젝트 방", "회의"]);
  assert.equal(meeting.open, "/?tab=ideas");
  assert.ok(!places.some((p) => p.where !== "app"));
});

test("지도: 관리자 탭은 역할로 받은 것만, 운영자 칸은 ops일 때만", () => {
  const places = buildPlaces(structure, operator);
  assert.ok(places.some((p) => p.id === "admin.brand" && p.open === "/admin?tab=brand"));
  assert.ok(!places.some((p) => p.id === "admin.staff"));
  assert.ok(places.some((p) => p.id === "ops.keys" && p.focus === "ops.keys"));
});

test("열 주소: 가게를 이어 붙이고, 운영자 화면은 가게 없이", () => {
  const places = buildPlaces(structure, operator);
  assert.equal(openHref(places.find((p) => p.id === "admin.brand")!, "gym1"), "/admin?tab=brand&t=gym1");
  assert.equal(openHref(places.find((p) => p.id === "ideas")!, "gym1"), "/?tab=ideas&t=gym1");
  assert.equal(openHref(places.find((p) => p.id === "ops.keys")!, "gym1"), "/ops");
});

test("낱말 찾기: API 키 입력창 → 운영자 키, 띄어쓰기·꼬리 무시", () => {
  const places = buildPlaces(structure, operator);
  for (const q of ["API 키 입력창 어디야?", "api키 어디", "환경 변수 넣는 곳"]) {
    const hits = matchPlaces(q, places);
    assert.equal(hits[0]?.place.id, "ops.keys", q);
    assert.ok(hits[0].score >= SURE_SCORE, q);
  }
});

test("낱말 찾기: 권한 없는 사람에게는 운영자 칸을 내놓지 않는다", () => {
  const hits = matchPlaces("API 키 입력창 어디야?", buildPlaces(structure, member));
  assert.ok(!hits.some((h) => h.place.where === "ops"));
});

test("낱말 찾기: 구역 이름·도움말 소제목", () => {
  const places = withHelpWords(buildPlaces(structure, member), { "ideas.room": ["할 일", "웹훅"] });
  assert.equal(matchPlaces("회의 어디서 열어?", places)[0]?.place.id, "ideas.meeting");
  assert.equal(matchPlaces("웹훅 설정", places)[0]?.place.id, "ideas.room");
  assert.equal(matchPlaces("ㅁㄴㅇㄹ", places).length, 0);
});

test("AI 답: 지도에 없는 id는 버리고, JSON이 아니면 글 그대로", () => {
  const allowed = new Set(["ops.keys", "me"]);
  assert.deepEqual(parseAnswer('좋아요 {"answer":"키 시트에 있어요","places":["ops.keys","admin.staff","ops.keys"]}', allowed), { answer: "키 시트에 있어요", places: ["ops.keys"] });
  assert.deepEqual(parseAnswer("모르겠어요", allowed), { answer: "모르겠어요", places: [] });
});

test("AI 지도 글: 자리 id·경로·찾는 말, 지금 화면", () => {
  const text = naviPrompt("키 어디", buildPlaces(structure, operator), "ideas", { ideas: ["카드"] });
  assert.match(text, /ops\.keys \| 운영자 > 키 \| API 키/);
  assert.match(text, /ideas \| 아이디어 \| 카드/);
  assert.match(text, /지금 보는 화면: ideas/);
});
