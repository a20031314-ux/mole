import { test } from "node:test";
import assert from "node:assert/strict";
import { browserKind, buildManifest, escapeUrl, iconInitial, iconPath, installPath, manifestPath } from "./install.ts";
import { publicConfigOf } from "./server/tenantConfig.ts";

const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const IOS_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ANDROID_NAVER = `${ANDROID_CHROME} NAVER(inapp; search; 2000; 12.6.1)`;
const IOS_NAVER = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 NAVER(inapp; search; 2000; 12.6.1)";
const IOS_KAKAO = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.0";

test("주소: 가게가 있으면 ?t=, 없으면 그대로", () => {
  assert.equal(manifestPath("run-club"), "/api/tenant/manifest?t=run-club");
  assert.equal(manifestPath(null), "/api/tenant/manifest");
  assert.equal(iconPath("run-club", 123, 192), "/api/tenant/icon?t=run-club&s=192&v=123");
  assert.equal(iconPath(null, null, 512), "/api/tenant/icon?s=512");
  assert.equal(installPath("run-club"), "/install?t=run-club");
});

test("설치 설정: 가게 이름·색·시작 주소·아이콘", () => {
  const config = publicConfigOf("run-club", {
    id: "run-club",
    brand: { name: "Run Club Seoul Gangnam", themeColor: "#112233", colors: { night: "#000000" } },
    modules: {},
    settings: {},
    owners: [],
    createdAt: 1,
    updatedAt: 1,
    iconAt: 9,
  });
  const manifest = buildManifest(config, "run-club");
  assert.equal(manifest.name, "Run Club Seoul Gangnam");
  assert.equal(manifest.short_name, "Run Club Seo");
  assert.equal(manifest.start_url, "/?t=run-club");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#112233");
  assert.equal(manifest.background_color, "#000000");
  assert.deepEqual(manifest.icons.map((icon) => icon.src), ["/api/tenant/icon?t=run-club&s=192&v=9", "/api/tenant/icon?t=run-club&s=512&v=9"]);
  assert.equal(manifest.icons[0].purpose, "any");
  // 서브도메인·기본 가게는 시작 주소가 "/", 기본 아이콘은 maskable.
  const plain = buildManifest(publicConfigOf("main", null), null);
  assert.equal(plain.start_url, "/");
  assert.equal(plain.icons[0].purpose, "any maskable");
});

test("기본 아이콘 글자: 영문·숫자만", () => {
  assert.equal(iconInitial("run club"), "R");
  assert.equal(iconInitial("7979 크루"), "7");
  assert.equal(iconInitial("러닝 크루"), null);
  assert.equal(iconInitial(""), null);
});

test("앱 안 브라우저 판별과 바깥으로 열기", () => {
  assert.deepEqual(browserKind(ANDROID_CHROME), { kind: "browser", os: "android" });
  assert.deepEqual(browserKind(IOS_SAFARI), { kind: "browser", os: "ios" });
  assert.deepEqual(browserKind(ANDROID_NAVER), { kind: "inapp", app: "naver", os: "android" });
  assert.deepEqual(browserKind(IOS_KAKAO), { kind: "inapp", app: "kakao", os: "ios" });

  const href = "https://app.example.com/install?t=run-club";
  assert.equal(escapeUrl(browserKind(ANDROID_CHROME), href), null);
  assert.equal(
    escapeUrl(browserKind(ANDROID_NAVER), href),
    "intent://app.example.com/install?t=run-club#Intent;scheme=https;package=com.android.chrome;end",
  );
  assert.equal(escapeUrl(browserKind(IOS_KAKAO), href), `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`);
  // iOS 네이버 앱은 바깥으로 여는 주소가 없다 → 안내만.
  assert.equal(escapeUrl(browserKind(IOS_NAVER), href), null);
});
