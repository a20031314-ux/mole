import { test } from "node:test";
import assert from "node:assert/strict";
import { accountForLogin, branchFor, cleanLink, cleanPaths, cleanRepo, codeownersText, contributionsOf, taskForBranch, type RoomTask } from "./room.ts";

test("링크는 http(s)만, 이름이 비면 호스트", () => {
  assert.deepEqual(cleanLink({ url: "javascript:alert(1)" }), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanLink({ url: "https://figma.com/file/abc" }), { ok: true, value: { label: "figma.com", url: "https://figma.com/file/abc" } });
});

test("저장소: owner/name, GitHub 주소도 받아 줌", () => {
  assert.deepEqual(cleanRepo("https://github.com/gachi/everytime-alt.git"), { ok: true, value: "gachi/everytime-alt" });
  assert.deepEqual(cleanRepo("not a repo"), { ok: false, error: "BAD_REPO" });
  assert.deepEqual(cleanRepo(""), { ok: true, value: "" });
});

test("경로: 앞에 / 붙이고, 공백·.. 금지", () => {
  assert.deepEqual(cleanPaths("src/brand.css\n/brand.config.ts, src/brand.css"), { ok: true, value: ["/src/brand.css", "/brand.config.ts"] });
  assert.deepEqual(cleanPaths("../etc"), { ok: false, error: "BAD_PATH" });
});

test("브랜치 이름 ↔ 할 일", () => {
  const task = { id: "a1b2c3d4e5f6", title: "Timetable 공유" } as RoomTask;
  assert.equal(branchFor(task), "t/a1b2c3-timetable");
  assert.equal(taskForBranch([task], "t/a1b2c3-whatever")?.id, task.id);
  assert.equal(taskForBranch([task], "main"), null);
});

test("CODEOWNERS: 영역 경로 × 멤버 GitHub 아이디, 아이디 없으면 주석", () => {
  const text = codeownersText(
    [
      { id: "design", name: "디자인", members: ["d"] },
      { id: "dev", name: "기능", members: ["x"] },
    ],
    { paths: { design: ["/src/brand.css"], dev: ["/src/lib/timetable/"] }, github: { lead: "lead-gh", d: "designer" } },
    "lead",
  );
  assert.ok(text.includes("* @lead-gh"));
  assert.ok(text.includes("/src/brand.css @designer"));
  assert.ok(text.includes("# /src/lib/timetable/ (GitHub 아이디 없음)"));
});

test("기여 세기, GitHub 아이디로 멤버 찾기(대소문자 무시)", () => {
  const c = contributionsOf([
    { id: "1", kind: "merge", text: "", account: "a", at: 0 },
    { id: "2", kind: "task", text: "", account: "a", at: 0 },
    { id: "3", kind: "merge", text: "", account: null, at: 0 },
    { id: "4", kind: "start", text: "", account: "a", at: 0 },
  ]);
  assert.deepEqual(c, { a: { merge: 1, task: 1, decision: 0 } });
  assert.equal(accountForLogin({ github: { a: "Octo" } }, "octo"), "a");
});

test("구조도 주소: self 또는 raw.githubusercontent.com의 .json만", async () => {
  const { cleanStructureUrl, cleanStructure } = await import("./room.ts");
  assert.deepEqual(cleanStructureUrl("self"), { ok: true, value: "self" });
  assert.equal(cleanStructureUrl("https://raw.githubusercontent.com/a/b/main/public/structure.json").ok, true);
  assert.deepEqual(cleanStructureUrl("http://169.254.169.254/latest.json"), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanStructureUrl("https://evil.example/structure.json"), { ok: false, error: "BAD_URL" });
  assert.equal(cleanStructure({ nope: 1 }), null);
  const cleaned = cleanStructure({ features: [{ id: "Bad Id" }, { id: "ideas", label: "아이디어", actions: [{ id: "ideas.post", name: "post", admin: true }], extra: 1 }] });
  assert.equal(cleaned?.length, 1);
  assert.equal(cleaned?.[0].actions[0].admin, true);
});

test("구조도 화면: 모양대로 거르고 캡처 경로는 structure/screens/*.png만", async () => {
  const { cleanScreens, cleanRef, cleanDemoUrl } = await import("./room.ts");
  assert.deepEqual(cleanScreens({}), []);
  const [s] = cleanScreens({
    screens: [{ id: "club", label: "홈", feature: "club", image: "../../etc/passwd", parts: [{ id: "club.club", label: "홈", actions: ["club.post", 3, "Bad Id"] }] }, { id: "Bad" }],
  });
  assert.equal(s.image, "");
  assert.deepEqual(s.parts[0].actions, ["club.post"]);
  assert.equal(cleanScreens({ screens: [{ id: "me", image: "structure/screens/me.png", feature: null }] })[0].image, "structure/screens/me.png");
  assert.equal(s.open, "");
  assert.equal(cleanScreens({ screens: [{ id: "me", open: "?tab=me" }] })[0].open, "?tab=me");
  assert.equal(cleanScreens({ screens: [{ id: "me", open: "https://evil.example/?tab=me" }] })[0].open, "");
  assert.equal(cleanRef({ kind: "action", id: "ideas.card.start", label: "프로젝트 만들기" })?.kind, "action");
  assert.equal(cleanRef({ kind: "action", id: "<script>", label: "x" }), null);
  assert.deepEqual(cleanDemoUrl("javascript:alert(1)"), { ok: false, error: "BAD_URL" });
  assert.deepEqual(cleanDemoUrl(""), { ok: true, value: "" });
});
