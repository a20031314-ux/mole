import type { CapacitorConfig } from "@capacitor/cli";
import { brand } from "./brand.config";

/**
 * 앱 id는 Play에 한 번 올리면 바꿀 수 없다 — 첫 업로드 전에 정한다(README "출시 전 확인").
 * 라이브 리로드: CAPACITOR_DEV_SERVER_URL=http://<PC IP>:3000
 */
const devServerUrl = process.env.CAPACITOR_DEV_SERVER_URL?.trim();
/**
 * 패스키를 앱과 웹이 나눌 사이트(서버 주소의 도메인 = 서버의 PASSKEY_RP_ID).
 * `npx cap sync` 때 @capgo/capacitor-passkey가 안드로이드 asset_statements·iOS associated domains를 넣는다.
 * 사이트는 /.well-known/assetlinks.json(ANDROID_CERT_SHA256)·apple-app-site-association(APPLE_TEAM_ID)을 낸다.
 */
const passkeySite = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_BASE ?? "").origin;
  } catch {
    return null;
  }
})();

const config: CapacitorConfig = {
  appId: brand.appId,
  appName: brand.name,
  webDir: "www",
  android: { allowMixedContent: false },
  plugins: {
    CapacitorHttp: { enabled: true },
    // Google 로그인만(원본과 같음).
    SocialLogin: { providers: { google: true, facebook: false, apple: false, twitter: false } },
    ...(passkeySite ? { CapacitorPasskey: { origin: passkeySite, domains: [new URL(passkeySite).hostname] } } : {}),
  },
  ...(devServerUrl
    ? { server: { url: devServerUrl, cleartext: devServerUrl.startsWith("http://"), androidScheme: "https" } }
    : {}),
};

export default config;
