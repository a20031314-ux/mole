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
    purpose: "학습 📷 사진 질문·📘 사진으로 문제·정답 넣기(사진 읽기), 아이디어 요청 묶음 제안·회의 요청 초안·회의 요약(글 정리). 구매자 키, 사용료 구매자 부담",
    without: "그 버튼들이 숨음(교재 회독·요청 묶기·회의 요약은 손으로 됨)",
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
    name: "GUEST_LOGIN", kind: "setting", need: "optional", group: "로그인", service: "",
    purpose: "로그인 끄기(손님 모드): 1이면 로그인 화면 없이 기기마다 손님 계정을 자동으로, 0이면 로그인 — 비우면 brand.config.ts guestLogin",
    without: "brand.config.ts의 guestLogin 값",
    storeIn: "vault",
  },
  {
    name: "IDEAS_AI_MODEL", kind: "setting", need: "optional", group: "학습 AI", service: "Anthropic",
    purpose: "아이디어 모듈 글 정리(요청 묶음·회의 초안·요약)에 쓰는 모델", without: "claude-haiku-5-5",
    storeIn: "vault",
  },
  {
    name: "IDEAS_STRUCT_MODEL", kind: "setting", need: "optional", group: "학습 AI", service: "Anthropic",
    purpose: "아이디어 프로젝트 방이 저장소 코드를 읽어 구조도를 만들 때 쓰는 모델(structure.json이 없는 저장소)", without: "claude-sonnet-5-5",
    storeIn: "vault",
  },
  {
    name: "GITHUB_TOKEN", kind: "secret", need: "optional", group: "GitHub", service: "GitHub",
    purpose: "아이디어 프로젝트 방 저장소 자동 준비(데모 주소 찾기·구조도 만들기)에서 비공개 저장소 읽기. 읽기 전용 토큰",
    without: "공개 저장소만 읽음(시간당 60번), 비공개 저장소는 \"저장소를 읽을 수 없음\"",
    issue: { how: "GitHub → Settings → Developer settings → Fine-grained tokens(Contents·Metadata·Deployments 읽기)", url: "https://github.com/settings/personal-access-tokens/new" },
    format: "github_pat_… 또는 ghp_…", pattern: "^(github_pat_|ghp_)",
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
