import { test } from "node:test";
import assert from "node:assert/strict";
import { appIdOf, defaultModules, diagnose, checklistProgress, launchChecklist, launchIssue, stageNow, suggestAppId } from "./launch.ts";

const pkg = (deps: Record<string, string>) => JSON.stringify({ dependencies: deps });

test("진단: 문서뿐이면 구상, 빈 저장소도 구상", () => {
  const d = diagnose({ paths: ["README.md", "docs/기획.md", "docs/화면.png", "LICENSE"], files: {}, demoUrl: "" });
  assert.equal(d.stage, "idea");
  assert.deepEqual(d.docs, ["README.md", "docs/기획.md"]);
  assert.deepEqual(diagnose({ paths: [".claude/skills/a/SKILL.md", "notes/x.md", "PLAN.md", "docs/a.md", "README.md"], files: {}, demoUrl: "" }).docs, ["README.md", "docs/a.md", "PLAN.md", "notes/x.md"]);
  assert.equal(diagnose({ paths: [], files: {}, demoUrl: "" }).stage, "idea");
});

test("진단: 코드는 있고 배포가 없으면 제작 중, 배포가 있으면 웹만", () => {
  const paths = ["package.json", "next.config.ts", "src/app/page.tsx", "src/app/login/page.tsx", "src/app/api/stripe/route.ts", "src/lib/db.ts"];
  const files = { "package.json": pkg({ next: "16", react: "19", "react-dom": "19", stripe: "1" }) };
  const building = diagnose({ paths, files, demoUrl: "" });
  assert.equal(building.stage, "building");
  assert.deepEqual(building.stack, ["Next.js"]);
  assert.ok(building.has.includes("account"));
  assert.ok(building.has.includes("pay"));
  assert.ok(!building.has.includes("push"));
  assert.deepEqual(defaultModules(building), ["push"]);
  assert.equal(diagnose({ paths, files, demoUrl: "https://x.vercel.app" }).stage, "web");
  // 데모가 나중에 생기면 화면에서 바로 웹만으로
  assert.equal(stageNow(building, "https://x.vercel.app"), "web");
});

test("진단: Capacitor·Expo·Flutter·Android는 앱, 엔진 앱과 워크플로도 알아봄", () => {
  const cap = diagnose({
    paths: ["package.json", "capacitor.config.ts", "brand.config.ts", "packages/core/src/api.ts", "src/app/page.tsx", "src/app/privacy/page.tsx", "public/manifest.webmanifest", ".github/workflows/claude.yml"],
    files: { "package.json": pkg({ next: "16", "@capacitor/core": "7" }), "capacitor.config.ts": "const config = { appId: 'com.team.app', appName: '앱' }" },
    demoUrl: "",
  });
  assert.equal(cap.stage, "app");
  assert.equal(cap.native, "capacitor");
  assert.ok(cap.engine && cap.privacy && cap.pwa && cap.agent);
  assert.equal(cap.appId, "com.team.app");
  assert.equal(diagnose({ paths: ["package.json", "App.tsx", "a.ts", "b.ts"], files: { "package.json": pkg({ expo: "52", "react-native": "0.80" }) }, demoUrl: "" }).native, "expo");
  assert.equal(diagnose({ paths: ["pubspec.yaml", "lib/main.dart"], files: {}, demoUrl: "" }).stage, "app");
  assert.equal(diagnose({ paths: ["app/src/main/AndroidManifest.xml", "app/src/main/java/A.kt"], files: {}, demoUrl: "" }).native, "android");
  // node_modules 안의 것은 보지 않음
  assert.equal(diagnose({ paths: ["node_modules/x/capacitor.config.ts", "README.md"], files: {}, demoUrl: "" }).stage, "idea");
});

test("앱 id: 예시 값은 비우고, 없으면 저장소 이름으로 초안", () => {
  assert.equal(appIdOf({ "capacitor.config.json": '{"appId":"com.example.app"}' }), "");
  assert.equal(appIdOf({ "app.json": '{"expo":{"android":{"package":"kr.co.shop"}}}' }), "kr.co.shop");
  assert.equal(appIdOf({ "brand.config.ts": "export const brand = { name: \"mole\", appId: \"com.a.mole\" }" }), "com.a.mole");
  assert.equal(suggestAppId("Team-1/My_App"), "com.team1.myapp");
  assert.equal(suggestAppId("9lab/2go"), "com.a9lab.a2go");
});

test("@claude 이슈: 길마다 본문, 숨은 표시·모듈 경로·데모 주소", () => {
  const diag = diagnose({ paths: ["README.md", "docs/plan.md"], files: {}, demoUrl: "" });
  const input = { repo: "team/app", title: "학식 혼잡도", problem: "줄이 길다", diag, demoUrl: "", modules: ["account", "push"] };
  const scaffold = launchIssue("scaffold", input);
  assert.ok(scaffold.body.startsWith("@claude "));
  assert.ok(scaffold.body.includes("<!-- mole-launch:scaffold -->"));
  assert.ok(scaffold.body.includes("`docs/plan.md`"));
  assert.ok(scaffold.body.includes("packages/core/src/account/"));
  assert.ok(scaffold.body.includes("com.team.app"));
  assert.ok(scaffold.body.includes("/privacy"));
  const mods = launchIssue("modules", input);
  assert.equal(mods.title, "모듈 추가 — 로그인 · 알림");
  const wrap = launchIssue("wrap", { ...input, demoUrl: "https://app.vercel.app" });
  assert.ok(wrap.body.includes("`server.url` = `https://app.vercel.app`"));
  // GitHub 새 이슈 주소에 담기게 짧게
  for (const i of [scaffold, mods, wrap]) assert.ok(encodeURIComponent(i.body).length < 7000, i.title);
});

test("출시 체크리스트: 진단·방 상태로 자동, 사람 계정이 필요한 것은 링크", () => {
  const none = launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: diagnose({ paths: [], files: {}, demoUrl: "" }) });
  const byId = Object.fromEntries(none.map((i) => [i.id, i]));
  assert.equal(byId.repo.state, "done");
  assert.equal(byId.code.path, "scaffold");
  assert.equal(byId.login.path, "scaffold");
  assert.ok(byId.deploy.link.startsWith("https://vercel.com/new/import?s="));
  assert.equal(byId.store.by, "you");
  // API 키: 키 패널에서 Vercel·GitHub로 확인하기 전(또는 남은 게 있으면)은 남음
  assert.equal(byId.keys.state, "todo");
  assert.equal(launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: null, keys: { todo: 1, total: 2, known: true } }).find((i) => i.id === "keys")?.state, "todo");
  assert.equal(launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: null, keys: { todo: 0, total: 2, known: false } }).find((i) => i.id === "keys")?.state, "todo");
  const app = launchChecklist({
    repo: "team/app",
    repoOk: true,
    demoUrl: "https://a.app",
    hasStructure: true,
    diag: diagnose({ paths: ["capacitor.config.ts", "src/app/privacy/page.tsx", "src/app/login/page.tsx", "a.ts", "b.ts"], files: { "capacitor.config.ts": "appId: 'com.team.app'" }, demoUrl: "https://a.app" }),
    keys: { todo: 0, total: 3, known: true },
  });
  assert.deepEqual(app.filter((i) => i.state === "todo").map((i) => i.id), ["pay", "store"]);
  // 결제는 선택 줄 — 없어도 진행 수에서 남은 것으로 세지 않음
  assert.equal(app.find((i) => i.id === "pay")?.optional, true);
  assert.deepEqual(checklistProgress(app), { done: app.length - 2, total: app.length - 1 });
});

test("결제: PG(pay)와 스토어 결제(iap)를 따로 알아보고, 있으면 결제사 키 줄(사람)", () => {
  const web = diagnose({ paths: ["src/app/page.tsx", "src/app/checkout/page.tsx", "a.ts"], files: { "package.json": pkg({ next: "16", "@tosspayments/tosspayments-sdk": "2" }) }, demoUrl: "" });
  assert.deepEqual(web.has.filter((id) => id === "pay" || id === "iap"), ["pay"]);
  const store = diagnose({ paths: ["capacitor.config.ts", "a.ts", "b.ts", "c.ts"], files: { "package.json": pkg({ "@capacitor/core": "8", "@revenuecat/purchases-capacitor": "15" }) }, demoUrl: "" });
  assert.deepEqual(store.has.filter((id) => id === "pay" || id === "iap"), ["iap"]);
  const items = launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: store });
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  assert.equal(byId.pay.state, "done");
  assert.equal(byId.payKeys.by, "you");
  assert.equal(byId.payKeys.link, "https://app.revenuecat.com");
  // 결제가 없으면 키 줄도 없고, 결제 줄을 누르면 pay·iap 칩을 같이 켬
  const none = launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: web });
  assert.equal(none.find((i) => i.id === "payKeys")?.link, "https://admin.portone.io");
  const bare = launchChecklist({ repo: "team/app", repoOk: true, demoUrl: "", hasStructure: false, diag: diagnose({ paths: ["a.ts", "b.ts", "c.ts"], files: {}, demoUrl: "" }) });
  assert.equal(bare.some((i) => i.id === "payKeys"), false);
  assert.deepEqual(bare.find((i) => i.id === "pay")?.modules, ["pay", "iap"]);
});

test("결제를 고른 이슈엔 디지털(iap)·실물(pay) 고르기와 테스트 모드 줄", () => {
  const diag = diagnose({ paths: ["a.ts", "b.ts", "c.ts"], files: {}, demoUrl: "" });
  const body = launchIssue("modules", { repo: "team/app", title: "앱", problem: "", diag, demoUrl: "", modules: ["pay", "iap"] }).body;
  assert.ok(body.includes("src/lib/iap/"));
  assert.ok(body.includes("결제 고르기"));
  assert.ok(body.includes("RevenueCat Test Store"));
  assert.ok(!launchIssue("modules", { repo: "team/app", title: "앱", problem: "", diag, demoUrl: "", modules: ["push"] }).body.includes("결제 고르기"));
});
