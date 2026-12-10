import type { KeySpec } from "@community/core/keys.ts";

/**
 * 이 앱(코어 밖)이 읽는 환경 변수. 형식·종류는 core/keys.ts 머리말.
 * 모듈에 묶는 것은 src/lib/modules.ts의 MODULES[].keys.
 */
export const APP_KEYS: readonly KeySpec[] = [
  {
    name: "APPLE_TEAM_ID", kind: "public", need: "optional", group: "로그인", service: "Apple Developer",
    purpose: "iOS 앱에서 패스키(/.well-known/apple-app-site-association의 팀 id + brand.appId)",
    without: "iOS 앱 안에서 패스키가 안 됨(웹은 됨)",
    issue: { how: "Apple Developer → Membership details → Team ID", url: "https://developer.apple.com/account" },
    format: "영대문자·숫자 10자", pattern: "^[A-Z0-9]{10}$", cost: "무료",
  },
  {
    name: "ANTHROPIC_API_KEY", kind: "secret", need: "feature", group: "학습 AI", service: "Anthropic",
    purpose: "학습 📷 사진 질문·📘 사진으로 문제·정답 넣기(사진 읽기). 구매자 키, 사용료 구매자 부담",
    without: "그 버튼들이 숨음(교재 회독 자체는 키 없이 됨)",
    issue: { how: "Claude Console → API Keys", url: "https://console.anthropic.com" },
    format: "sk-ant-…", pattern: "^sk-ant-",
    storeIn: "vault", check: "anthropic",
    cost: "사용한 만큼(토큰) — 사진 한 장에 입력 약 2~3천 토큰, 출력 수백~2천 토큰(learnAi.ts 기준)",
  },
  {
    name: "LEARN_AI_MODEL", kind: "setting", need: "optional", group: "학습 AI", service: "Anthropic",
    purpose: "사진 읽기에 쓰는 모델", without: "claude-sonnet-5-5",
    storeIn: "vault",
  },
  {
    name: "ANTHROPIC_API_BASE", kind: "dev", need: "optional", group: "학습 AI",
    purpose: "가짜 Anthropic 서버 주소(scripts/fake-anthropic.py)", without: "실제 API",
  },
  {
    name: "NEXT_PUBLIC_SERVICE", kind: "setting", need: "optional", group: "서버",
    purpose: "혼자 쓰기 서비스 배포의 서비스 id(src/services.ts, 예: exam-book)", without: "가게 서버로 동작",
  },
];
