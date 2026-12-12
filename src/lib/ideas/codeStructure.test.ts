import { test } from "node:test";
import assert from "node:assert/strict";
import { apiRouteOf, buildStructure, collectFacts, pageRouteOf, parseFile, parseRoutes, parseTabs } from "./codeStructure.ts";

test("파일 경로 → 화면·API 주소(Next app·pages, SvelteKit, Expo, 경로 묶음·비공개 폴더 빼고)", () => {
  assert.equal(pageRouteOf("src/app/page.tsx", ""), "/");
  assert.equal(pageRouteOf("src/app/(shop)/menu/[id]/page.tsx", ""), "/menu/[id]");
  assert.equal(pageRouteOf("app/_parts/x/page.tsx", ""), "");
  assert.equal(pageRouteOf("pages/settings/index.tsx", ""), "/settings");
  assert.equal(pageRouteOf("pages/_app.tsx", ""), "");
  assert.equal(pageRouteOf("pages/api/x.ts", ""), "");
  assert.equal(pageRouteOf("src/routes/about/+page.svelte", ""), "/about");
  assert.equal(pageRouteOf("app/(tabs)/home.tsx", `"expo-router"`), "/home");
  assert.equal(pageRouteOf("app/_layout.tsx", `"expo-router"`), "");
  assert.equal(apiRouteOf("src/app/api/shop/order/route.ts"), "/api/shop/order");
  assert.equal(apiRouteOf("pages/api/users/index.ts"), "/api/users");
  assert.equal(apiRouteOf("server/api/items.get.ts"), "/api/items");
});

test("탭 전환: 상태 값 → 컴포넌트, 주소 쿼리 이름, 탭 목록의 label", () => {
  const tabs = parseTabs(`
    const tab = params.get("screen");
    const items = [{ id: "chat", label: ui.tabChat }, { id: "map" as const, label: "지도" }];
    <div className={tab === "chat" ? "a" : "b"}><ChatWindow visible={tab === "chat"} /></div>
    {tab === "map" ? <StudyMap /> : null}
    <Rooms visible={tab === "rooms"} />
    const n = useState<AppTab>(tab === "x" ? 1 : 2);
  `)!;
  assert.equal(tabs.param, "screen");
  assert.deepEqual(tabs.cases, [
    { value: "chat", comp: "ChatWindow" },
    { value: "map", comp: "StudyMap" },
    { value: "rooms", comp: "Rooms" },
  ]);
  assert.equal(tabs.labels.chat, "ui.tabChat");
  assert.equal(tabs.labels.map, `"지도"`);
  assert.equal(parseTabs(`a === "x" ? <Box/> : a === "y" ? <Box/> : null`), null);
});

test("라우터 설정: React Router(JSX·객체), Vue Router(지연 import·name)", () => {
  const all = new Set(["src/views/Home.vue", "src/views/Login.vue"]);
  assert.deepEqual(parseRoutes("src/App.jsx", `import { Route } from "react-router-dom";\n<Route exact path="/" component={Home}/>\n<Route path="/login" element={<Login />} />`, all), [
    { path: "/", comp: "Home" },
    { path: "/login", comp: "Login" },
  ]);
  assert.deepEqual(parseRoutes("src/router/index.js", `import { createRouter } from "vue-router";\nroutes: [{ name: "home", path: "/", component: () => import("@/views/Home") }, { path: "/login", name: "로그인", component: () => import("../views/Login.vue") }]`, all), [
    { path: "/", comp: "file:src/views/Home.vue", name: "home" },
    { path: "/login", comp: "file:src/views/Login.vue", name: "로그인" },
  ]);
});

test("Android: manifest activity·navigation fragment·Compose 경로(웹 화면이 없을 때)", async () => {
  const texts: Record<string, string> = {
    "app/src/main/AndroidManifest.xml": `<activity android:name=".MainActivity" android:label="메인">`,
    "app/src/main/res/navigation/nav.xml": `<fragment android:id="@+id/homeFragment" android:label="홈" /><fragment android:id="@+id/detailFragment" />`,
    "app/src/main/java/x/AppNav.kt": `composable("profile/{id}") { } composable(route = Screen.Gallery.route) { }`,
  };
  const blobs = Object.keys(texts).map((path) => ({ path }));
  const { facts, pkg } = await collectFacts(blobs, async (paths) => new Map(paths.map((p) => [p, texts[p] ?? ""])));
  const s = buildStructure(Object.keys(texts), facts, pkg)!;
  assert.deepEqual(s.screens.map((x) => [x.id, x.label]), [
    ["home", "홈"],
    ["detail", "detail"],
    ["profile", "profile"],
    ["gallery", "Gallery"],
  ]);
});

test("모아서: 화면 → 구역(공통 UI 빼고) → API 동작, 기능 = API 첫 마디, 화면이 부르는 다른 기능은 links", async () => {
  const texts: Record<string, string> = {
    "package.json": "{}",
    "src/app/page.tsx": `import { Feed } from "@/components/Feed";\nimport { Nav } from "@/components/Nav";\nexport default function P() { return <><Nav/><Feed/></>; }`,
    "src/app/me/page.tsx": `import { Nav } from "@/components/Nav";\nimport { Card } from "@/components/Card";\nexport default function P() { return <h1>내 정보</h1>; }`,
    "src/app/shop/page.tsx": `import { Nav } from "@/components/Nav";\nexport default function P() { fetch("/api/shop"); return null; }`,
    "src/components/Feed.tsx": `export function Feed() { fetch("/api/posts/list?x=1"); fetch(\`/api/account/me\`); }`,
    "src/components/Card.tsx": `export function Card() { fetch("/api/account/me"); }`,
    "src/components/Nav.tsx": `export function Nav() { fetch("/api/account/me"); }`,
    "src/app/api/posts/list/route.ts": `/** 글 목록 — 최근 순 */\nexport const GET = () => null;`,
    "src/app/api/account/me/route.ts": `export async function GET() {}`,
    "src/app/api/shop/route.ts": `/** 가게 */\nexport async function GET() {}`,
  };
  const blobs = Object.keys(texts).map((path) => ({ path, sha: path }));
  const reads: string[] = [];
  const read = async (paths: string[]) => (reads.push(...paths), new Map(paths.map((p) => [p, texts[p] ?? ""])));
  const got = await collectFacts(blobs, read);
  const s = buildStructure(Object.keys(texts), got.facts, got.pkg)!;
  const home = s.screens.find((x) => x.id === "home")!;
  assert.deepEqual(home.parts.map((p) => [p.label, p.actions]), [["Feed", ["posts.list", "account.me"]]]);
  assert.equal(home.feature, "posts");
  assert.equal(s.screens.find((x) => x.id === "me")?.label, "내 정보");
  const posts = s.features.find((f) => f.id === "posts")!;
  assert.deepEqual(posts.actions.map((a) => [a.id, a.label, a.name]), [["posts.list", "글 목록", "GET"]]);
  assert.deepEqual(posts.links, [{ to: "account", kind: "shared", label: "account" }]);
  assert.equal(s.features.find((f) => f.id === "shop")?.label, "가게");

  // 다시: sha가 같으면 읽지 않음
  reads.length = 0;
  const again = await collectFacts(blobs, read, got.cache);
  assert.deepEqual(reads, ["package.json"]);
  assert.equal(again.facts.size, got.facts.size);
});

test("파일 사실: import 이름, /api 주소, 메서드, 제목", () => {
  const all = new Set(["src/components/A.tsx", "src/lib/b.ts"]);
  const f = parseFile("src/app/x/page.tsx", `import A, { B as C } from "@/components/A";\nimport { d } from "../../lib/b";\nexport const metadata = { title: "설정 | 앱" };\nfetch("/api/x/y/");`, all);
  assert.deepEqual(f.imports, ["src/components/A.tsx", "src/lib/b.ts"]);
  assert.equal(f.names.A, "src/components/A.tsx");
  assert.equal(f.names.C, "src/components/A.tsx");
  assert.deepEqual(f.api, ["/api/x/y"]);
  assert.equal(f.title, "설정");
});

test("구역 트리: 화면 → 컴포넌트 → 그 안 컴포넌트(parent), 하위가 부르는 것은 하위에만", async () => {
  const texts: Record<string, string> = {
    "src/app/page.tsx": `import { Feed } from "@/components/Feed";\nexport default function P() { return <Feed/>; }`,
    "src/components/Feed.tsx": `import { Item } from "./Item";\nexport function Feed() { fetch("/api/posts"); return <Item/>; }`,
    "src/components/Item.tsx": `export function Item() { fetch("/api/likes"); }`,
    "src/app/api/posts/route.ts": `export async function GET() {}`,
    "src/app/api/likes/route.ts": `export async function POST() {}`,
  };
  const blobs = Object.keys(texts).map((path) => ({ path }));
  const got = await collectFacts(blobs, async (paths) => new Map(paths.map((p) => [p, texts[p] ?? ""])));
  const home = buildStructure(Object.keys(texts), got.facts, got.pkg)!.screens[0];
  assert.deepEqual(home.parts.map((p) => [p.id, p.parent, p.actions]), [
    ["home.feed", null, ["posts"]],
    ["home.item", "home.feed", ["likes"]],
  ]);
});
