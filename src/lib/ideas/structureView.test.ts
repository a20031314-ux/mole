import { test } from "node:test";
import assert from "node:assert/strict";
import { actionName, demoAddress, layoutMap, splitLabel } from "./structureView.ts";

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
  const layout = layoutMap([f("club", "동호회(게시판)", ["홈"], ["notify"]), f("ideas", "아이디어", ["아이디어"], ["notify", "account"]), f("pay", "회원 결제", [], ["notify"])], "mole");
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

test("기능 이름은 모듈 이름(화면 이름은 화면 구조도 몫)", async () => {
  const { featureName } = await import("./structureView.ts");
  assert.deepEqual(featureName({ label: "동호회(가입·공지·게시판)" }), { name: "동호회", sub: "가입·공지·게시판" });
  assert.deepEqual(featureName({ label: "회원 결제(청구)" }), { name: "회원 결제", sub: "청구" });
});

const screen = (id: string, actions: string[]) => ({ id, label: id, feature: null, image: "", parts: [{ id: `${id}.main`, label: id, path: "", actions }] });

test("전체 구조도: 화면 → 기능 → 함께 쓰는 기능, 고르면 이웃만", async () => {
  const { layoutWhole, neighbors, screenFeatures, screensUsing } = await import("./structureView.ts");
  const features = [f("club", "동호회(게시판)", ["홈"], ["notify"]), f("venture", "공동창업 프로젝트", ["프로젝트"], ["pay"]), f("pay", "회원 결제", [])];
  const screens = [screen("club", ["club.home", "club.post", "social.block"]), screen("venture", ["venture.home", "pay.confirm"])];
  assert.deepEqual(screenFeatures(screens[1], features), ["venture", "pay"], "구조도에 없는 social은 뺌");
  assert.deepEqual(screensUsing("pay.confirm", screens).map((x) => x.screen.id), ["venture"]);
  const layout = layoutWhole(screens, features);
  const kinds = Object.fromEntries(layout.nodes.map((n) => [n.id, n.kind]));
  assert.deepEqual(kinds, { "screen:club": "screen", "screen:venture": "screen", "feature:club": "feature", "feature:venture": "feature", "shared:pay": "shared", "shared:notify": "shared" });
  assert.equal(layout.edges.length, 5, "화면→기능 3 + 기능→공용 2");
  assert.deepEqual([...neighbors(layout.edges, "shared:pay")].sort(), ["feature:venture", "screen:venture", "shared:pay"]);
});

test("데모에서 화면 열기 주소: 가게 쿼리는 두고 탭만 덮어쓴다", () => {
  assert.equal(demoAddress("https://a.app/?t=shop", "?tab=ideas"), "https://a.app/?t=shop&tab=ideas");
  assert.equal(demoAddress("https://a.app/?tab=me", "?tab=venture"), "https://a.app/?tab=venture");
  assert.equal(demoAddress("https://a.app/?t=shop", "/settings"), "https://a.app/settings?t=shop");
  assert.equal(demoAddress("https://a.app/", "/m?x=1"), "https://a.app/m?x=1");
  assert.equal(demoAddress("https://a.app/x", ""), "https://a.app/x");
  assert.equal(demoAddress("이상한 주소", "?tab=me"), "이상한 주소");
});

test("구역 트리: 부모 밑에 자식, 깊이 우선", async () => {
  const { partTree } = await import("./structureView.ts");
  const p = (id: string, parent: string | null) => ({ id, label: id, path: "", actions: [], parent, kind: "part" as const });
  const tree = partTree([p("a", null), p("b", "a"), p("c", "a"), p("d", "b")]);
  assert.deepEqual(tree.map((t) => `${t.part.id}${t.depth}`), ["a0", "b1", "d2", "c1"]);
});
