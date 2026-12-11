import type { KeySpec } from "@community/core/keys.ts";

/**
 * 이 앱(코어 밖)이 읽는 환경 변수. 형식·종류는 core/keys.ts 머리말.
 * 모듈에 묶는 것은 src/lib/modules.ts의 MODULES[].keys.
 */
export const APP_KEYS: readonly KeySpec[] = [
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
    name: "AGENT_KEYS_SECRET", kind: "generated", need: "feature", group: "에이전트 채팅",
    purpose: "프로젝트 방 에이전트 채팅에 사람이 넣은 Claude 키·GitHub 토큰을 저장소에 암호화해 두는 열쇠(32자 이상)",
    without: "에이전트 채팅 연결이 안 됨(연결 버튼이 오류)", generateBytes: 32,
    note: "바꾸면 사람들이 키를 다시 넣어야 한다",
  },
  {
    name: "GITHUB_APP_ID", kind: "secret", need: "optional", group: "에이전트 채팅", service: "GitHub",
    purpose: "mole이 맡는 저장소: 서비스 GitHub 조직에 프로젝트 저장소를 만들고 읽고 쓰는 GitHub App의 id",
    without: "\"mole에 저장소 만들기\"가 숨고 내 GitHub 저장소(토큰)만 이음",
    issue: { how: "GitHub 조직 Settings → Developer settings → GitHub Apps → New(권한 Administration·Contents·Pull requests 쓰기) → 조직에 설치", url: "https://github.com/settings/apps/new" },
    format: "숫자", pattern: "^[0-9]+$",
  },
  {
    name: "GITHUB_APP_PRIVATE_KEY", kind: "secret", need: "optional", group: "에이전트 채팅", service: "GitHub",
    purpose: "그 GitHub App의 비밀 키(PEM — 줄바꿈은 \\n으로 적어도 됨)", without: "GITHUB_APP_ID와 같음",
    issue: { how: "GitHub App 화면 → Private keys → Generate" },
    format: "-----BEGIN RSA PRIVATE KEY-----…",
  },
  {
    name: "GITHUB_APP_ORG", kind: "setting", need: "optional", group: "에이전트 채팅", service: "GitHub",
    purpose: "mole이 맡는 저장소를 둘 GitHub 조직 이름(앱을 이 조직에 설치)", without: "GITHUB_APP_ID와 같음",
  },
  {
    name: "VERCEL", kind: "linked", need: "optional", group: "에이전트 채팅", service: "Vercel",
    purpose: "Vercel에서 돌고 있다는 표시 — 에이전트 작업 공간(Vercel Sandbox)을 OIDC로 켬", without: "VERCEL_OIDC_TOKEN이 없으면 작업 공간을 못 켬",
  },
  {
    name: "VERCEL_OIDC_TOKEN", kind: "linked", need: "optional", group: "에이전트 채팅", service: "Vercel",
    purpose: "로컬에서 에이전트 작업 공간(Vercel Sandbox)을 켤 때(vercel env pull로 받음)", without: "로컬에서 에이전트 채팅 연결이 안 됨(배포에서는 저절로)",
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
