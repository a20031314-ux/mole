import type { NextConfig } from "next";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots.js";

/** `scripts/build-capacitor.mjs`가 켠다 — 앱(Capacitor)에 싣는 정적 화면만 만들 때. */
const capacitorStatic = process.env.CAPACITOR_STATIC === "1";

const nextConfig: NextConfig = {
  ...(capacitorStatic ? { output: "export" as const } : {}),
  images: { unoptimized: true },
  // 공용 코어는 TypeScript 원본 그대로(packages/core) — Next가 같이 컴파일한다.
  transpilePackages: ["@community/core"],
  // 웹 공개 페이지(/w)의 제목·설명을 <head>에 담아 보낼 봇: Next 기본 목록 + 카카오톡·다음 미리보기.
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|kakaotalk-scrap|Daumoa`, "i"),
  // 웹 공개 프로필 짧은 주소 /@이름 → /w/u/이름(앱 빌드는 정적이라 rewrites 없음).
  ...(capacitorStatic ? {} : { rewrites: async () => [{ source: "/@:handle", destination: "/w/u/:handle" }] }),
};

export default nextConfig;
