import { test } from "node:test";
import assert from "node:assert/strict";
import { actionName, layoutMap, splitLabel } from "./structureView.ts";

const f = (id: string, label: string, tabs: string[], links: string[] = []) => ({
  id,
  label,
  summary: "",
  description: "",
  tabs: tabs.map((t) => ({ id: t, label: t })),
  actions: [],
  links: links.map((to) => ({ to, kind: "shared", label: to })),
  files: [],
});

test("이름 나누기·동작의 읽는 이름", () => {
  assert.deepEqual(splitLabel("동호회(가입·공지·게시판)"), { name: "동호회", sub: "가입·공지·게시판" });
  assert.equal(actionName({ name: "post", note: "글쓰기(하루 5개). 알림" }), "글쓰기");
  assert.equal(actionName({ name: "room.get", note: "" }), "room.get");
});

test("지도: 탭 있는 기능은 층 1(좌우), 탭 없는 기능·공용은 층 2, 연결은 곡선", () => {
  const layout = layoutMap([f("club", "동호회(게시판)", ["홈"], ["notify"]), f("ideas", "아이디어", ["아이디어"], ["notify", "account"]), f("pay", "회원 결제", [], ["notify"])], "같이창업");
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  assert.equal(byId.get("club")?.layer, 1);
  assert.equal(byId.get("shared:pay")?.layer, 2);
  assert.equal(byId.get("shared:notify")?.layer, 2);
  assert.ok((byId.get("club")?.x ?? 0) < (byId.get("ideas")?.x ?? 0), "좌우로 갈라짐");
  assert.equal(layout.edges.filter((e) => e.kind === "link").length, 3, "층 2끼리는 잇지 않음");
  assert.ok(layout.height > (byId.get("shared:pay")?.y ?? 0));
});

test("동작 묶기: 앞마디로, 하나뿐인 묶음은 기본으로", async () => {
  const { groupActions } = await import("./structureView.ts");
  const groups = groupActions([{ name: "home" }, { name: "card.start" }, { name: "card.join" }, { name: "skill.save" }]);
  assert.deepEqual(groups.map((g) => [g.label, g.list.length]), [["기본", 2], ["프로젝트 카드", 2]]);
});

test("보이는 이름: 탭이 하나면 탭 이름, 아래에 모듈 이름", async () => {
  const { featureName } = await import("./structureView.ts");
  assert.deepEqual(featureName({ label: "동호회(가입·공지·게시판)", tabs: [{ label: "홈" }] }), { name: "홈", sub: "동호회 · 가입·공지·게시판" });
  assert.deepEqual(featureName({ label: "아이디어·사람 찾기", tabs: [{ label: "아이디어" }] }), { name: "아이디어", sub: "아이디어·사람 찾기" });
  assert.deepEqual(featureName({ label: "회원 결제(청구)", tabs: [] }), { name: "회원 결제", sub: "청구" });
});
