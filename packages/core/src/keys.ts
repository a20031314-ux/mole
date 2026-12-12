/**
 * 키 명세 — 서버·앱이 읽는 환경 변수 하나 = 줄 하나.
 *
 * 왜: 키를 여기저기 돌아다니며 따로 만들고 넣지 않게, "키 시트"(발급 링크·입력칸·확인·저장 위치를 한 화면에)
 * 가 읽을 원본을 코드 옆에 둔다. 코드가 읽는 환경 변수가 여기 없으면 테스트가 실패한다(src/lib/keys/keys.test.ts).
 * `.env.example`과 `docs/KEYS.md`는 이 표에서 만든다(`npm run keys`) — 손으로 고치지 않는다.
 *
 * 코어는 앱 코드를 가져오지 않으므로 코어가 읽는 키만 여기(CORE_KEYS), 앱이 읽는 키는 src/lib/keys/appKeys.ts.
 * 어느 모듈이 어떤 키를 쓰는지는 앱의 ModuleDef.keys가 정한다(모듈에 안 묶인 키 = 모든 앱의 기본).
 */

/**
 * 종류 — 키 시트에서 어떻게 받는지를 정한다.
 * - secret:    직접 발급하는 비밀(서버에만). 입력칸 + 형식 검사.
 * - public:    직접 발급하지만 앱에 실려도 되는 값(NEXT_PUBLIC_*, OAuth 클라이언트 id 등).
 * - linked:    Vercel 연동 버튼으로 자동으로 들어오는 값(입력 없음).
 * - generated: 무작위로 만들어 넣으면 되는 비밀(사람이 볼 필요 없음).
 * - setting:   키가 아니라 스위치·숫자·주소·이름.
 * - dev:       로컬 확인 전용(가짜 서버 주소 등). 운영에서는 비운다.
 */
export type KeyKind = "secret" | "public" | "linked" | "generated" | "setting" | "dev";

/** core: 없으면 앱이 제대로 안 돈다 · feature: 없으면 그 기능만 꺼진다 · optional: 대체 수단이 있거나 선택. */
export type KeyNeed = "core" | "feature" | "optional";

export type KeySpec = {
  name: string;
  kind: KeyKind;
  need: KeyNeed;
  /** 키 시트·문서에서 묶는 이름(저장소, 로그인, 본인인증…). */
  group: string;
  /** 계정을 만들어야 하는 외부 서비스(Upstash, Resend, 포트원…). 없으면 이 앱 안에서 정하는 값. 조합 화면이 서비스별로 묶는다. */
  service?: string;
  /** 무엇에 쓰나(한 줄). */
  purpose: string;
  /** 비워 두면 어떻게 되나(한 줄). */
  without: string;
  /** 어디서 발급하나. url은 발급 화면(또는 대시보드) 주소. */
  issue?: { how: string; url?: string };
  /** 사람에게 보이는 형식 힌트(예: "re_…"). */
  format?: string;
  /** 형식 검사 정규식(키 시트 입력칸이 씀). 확실한 것만. */
  pattern?: string;
  /** generated: 만들 무작위 바이트 수. */
  generateBytes?: number;
  /** generated: 무작위 바이트가 아니라 스크립트로 만드는 것(키 쌍 등) — 그 명령. */
  generateWith?: string;
  /** 같은 역할을 하는 다른 이름(둘 중 하나만 넣음). */
  alt?: string;
  /** .env.example에 미리 채울 값(스위치 기본값 등). 비밀은 넣지 않는다. */
  example?: string;
  /** 바꾸면 생기는 일 등 주의. */
  note?: string;
  /**
   * 어디에 넣나. env(기본): Vercel 환경 변수 — 넣은 뒤 다시 배포해야 적용.
   * vault: 키 시트에서 넣으면 저장소에 암호화해 두고 바로 적용(server/keyVault.ts). 서버만 읽는 키만 된다 —
   * NEXT_PUBLIC_(빌드 때 박힘)·저장소 접속·열쇠 자체(VAULT_DENY)는 안 됨.
   */
  storeIn?: "env" | "vault";
  /** 발급할 때 줄 권한(최소한으로). */
  permission?: string;
  /** 요금 — 확인된 사실만(어림은 근거와 함께). */
  cost?: string;
  /** 넣을 때 실제로 불러 보는 확인(server/keyCheck.ts의 이름). 없으면 형식만 본다. */
  check?: "resend" | "anthropic" | "stripe";
};

/** 플랫폼·빌드 도구가 넣는 값 — 명세에 적지 않는다(키 시트에 안 나옴). */
export const SYSTEM_ENV: readonly string[] = ["NODE_ENV", "VERCEL_URL", "CAPACITOR_STATIC", "CAPACITOR_DEV_SERVER_URL"];

/** 키 시트(저장소)에 둘 수 없는 키 — 저장소 접속·열쇠·운영자 열쇠·Vercel이 직접 쓰는 값. */
export const VAULT_DENY: readonly string[] = [
  "KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN",
  "KEYS_SECRET", "PAY_KEYS_SECRET", "AUTH_SECRET", "OPS_KEY", "CRON_SECRET",
];

const VERCEL_STORAGE = "https://vercel.com/dashboard";
const PORTONE_ADMIN = "https://admin.portone.io";

export const CORE_KEYS: readonly KeySpec[] = [
  // ── 저장소 ─────────────────────────────
  {
    name: "KV_REST_API_URL", kind: "linked", need: "core", group: "저장소", service: "Upstash",
    purpose: "모든 서버 데이터(계정·대화·가게·모듈 기록)를 담는 Upstash Redis 주소",
    without: "메모리에 저장 — 서버가 다시 뜨면 전부 사라짐(개발용)",
    issue: { how: "Vercel 프로젝트 → Storage → Upstash(Redis) 연결", url: VERCEL_STORAGE },
    format: "https://…upstash.io", pattern: "^https://.+\\.upstash\\.io/?$", alt: "UPSTASH_REDIS_REST_URL",
  },
  {
    name: "KV_REST_API_TOKEN", kind: "linked", need: "core", group: "저장소", service: "Upstash",
    purpose: "위 저장소 접근 토큰", without: "메모리에 저장(개발용)",
    issue: { how: "KV_REST_API_URL과 같이 자동으로 들어옴" }, alt: "UPSTASH_REDIS_REST_TOKEN",
  },
  {
    name: "UPSTASH_REDIS_REST_URL", kind: "secret", need: "optional", group: "저장소", service: "Upstash",
    purpose: "KV_REST_API_URL 대신 — Upstash 콘솔에서 직접 만든 DB를 쓸 때", without: "KV_* 쌍이 있으면 필요 없음",
    issue: { how: "Upstash 콘솔 → Redis DB → REST API", url: "https://console.upstash.com" },
    format: "https://…upstash.io", pattern: "^https://.+\\.upstash\\.io/?$", alt: "KV_REST_API_URL",
  },
  {
    name: "UPSTASH_REDIS_REST_TOKEN", kind: "secret", need: "optional", group: "저장소", service: "Upstash",
    purpose: "위 DB 토큰", without: "KV_* 쌍이 있으면 필요 없음",
    issue: { how: "Upstash 콘솔 → Redis DB → REST API" }, alt: "KV_REST_API_TOKEN",
  },

  // ── 로그인 ─────────────────────────────
  {
    name: "AUTH_SECRET", kind: "generated", need: "core", group: "로그인",
    purpose: "로그인 토큰 서명 비밀", without: "KV 토큰에서 만들어 씀",
    generateBytes: 32, note: "바꾸면 모두 로그아웃된다 — 한 번 정하면 그대로",
  },
  {
    name: "GOOGLE_WEB_CLIENT_ID", kind: "public", need: "feature", group: "로그인", service: "Google Cloud",
    purpose: "Google 로그인(웹 애플리케이션 OAuth 클라이언트 id, 쉼표로 여러 개)", without: "Google 로그인 버튼이 안 보임",
    issue: { how: "Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)", url: "https://console.cloud.google.com/apis/credentials" },
    format: "…apps.googleusercontent.com",
    storeIn: "vault", cost: "무료",
  },
  {
    name: "RESEND_API_KEY", kind: "secret", need: "feature", group: "로그인", service: "Resend",
    purpose: "이메일 코드 로그인 메일 발송(Resend)", without: "이메일 로그인 불가",
    issue: { how: "Resend → API Keys → Create(보내기 권한만)", url: "https://resend.com/api-keys" },
    format: "re_…", pattern: "^re_",
    storeIn: "vault", check: "resend", permission: "Sending access(보내기만)", cost: "Resend 요금제(무료 한도 있음) — 구매자 계정",
  },
  {
    name: "AUTH_EMAIL_FROM", kind: "setting", need: "feature", group: "로그인", service: "Resend",
    purpose: "로그인 메일 보내는 주소(Resend에서 인증한 도메인)", without: "이메일 로그인 불가",
    issue: { how: "Resend → Domains에서 도메인 인증 후 그 도메인 주소" }, format: "이름 <no-reply@도메인>",
    storeIn: "vault",
  },
  {
    name: "PASSKEY_RP_ID", kind: "setting", need: "optional", group: "로그인",
    purpose: "패스키가 묶일 도메인(예: mole.app). 하위 도메인(가게 주소)끼리 패스키를 나누려면 뿌리 도메인",
    without: "요청이 들어온 호스트 — 도메인을 바꾸면 그전 패스키는 못 씀",
    note: "한 번 정하면 바꾸지 않는다(바꾸면 등록된 패스키가 모두 안 맞음)", storeIn: "vault",
  },
  {
    name: "PASSKEY_ORIGINS", kind: "setting", need: "optional", group: "로그인",
    purpose: "패스키를 받을 다른 웹 주소(쉼표로 여러 개, https://…)", without: "RP ID 안의 https 주소만", storeIn: "vault",
  },
  {
    name: "ANDROID_CERT_SHA256", kind: "public", need: "optional", group: "로그인", service: "Google Play",
    purpose: "안드로이드 앱 서명 인증서 SHA-256 지문(쉼표로 여러 개) — 앱에서 패스키, /.well-known/assetlinks.json",
    without: "안드로이드 앱 안에서 패스키가 안 됨(웹은 됨)",
    issue: { how: "Play Console → 앱 → 테스트 및 출시 → 앱 무결성 → 앱 서명 키 인증서의 SHA-256(업로드 키 것도 넣으면 직접 설치한 APK도 됨)", url: "https://play.google.com/console" },
    format: "AB:CD:…(32바이트)", pattern: "^([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}(,\\s*([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})*$",
    storeIn: "vault", cost: "무료",
  },
  {
    name: "APPLE_CLIENT_ID", kind: "public", need: "feature", group: "로그인", service: "Apple Developer",
    purpose: "Apple로 로그인(웹) — Services ID(예: com.회사.앱.web)", without: "Apple 버튼이 안 보임",
    issue: { how: "Apple Developer → Certificates, Identifiers & Profiles → Identifiers → + → Services IDs → Sign in with Apple 켜고 Configure에 도메인·Return URL(<사이트>/api/account/oauth/apple)", url: "https://developer.apple.com/account/resources/identifiers/list/serviceId" },
    format: "com.….web", storeIn: "vault", cost: "Apple Developer 멤버십(연 99달러)에 포함",
    note: "id_token만 확인하므로 비밀 키(.p8)는 필요 없다",
  },
  {
    name: "KAKAO_REST_API_KEY", kind: "public", need: "feature", group: "로그인", service: "Kakao Developers",
    purpose: "카카오 로그인(웹) — 앱 키의 REST API 키", without: "카카오 버튼이 안 보임",
    issue: { how: "카카오 디벨로퍼스 → 내 애플리케이션 → 앱 추가 → 앱 키의 REST API 키. 카카오 로그인 켜기 + Redirect URI(<사이트>/api/account/oauth/kakao) + 플랫폼 Web 사이트 도메인", url: "https://developers.kakao.com/console/app" },
    format: "32자 영숫자", pattern: "^[0-9a-f]{32}$", storeIn: "vault", cost: "무료",
  },
  {
    name: "KAKAO_CLIENT_SECRET", kind: "secret", need: "optional", group: "로그인", service: "Kakao Developers",
    purpose: "카카오 로그인 Client Secret(콘솔에서 켰을 때만)", without: "Client Secret을 켜지 않았으면 필요 없음",
    issue: { how: "카카오 디벨로퍼스 → 앱 → 카카오 로그인 → 보안 → Client Secret 코드 생성·활성화" }, storeIn: "vault",
  },
  {
    name: "GITHUB_CLIENT_ID", kind: "public", need: "optional", group: "로그인", service: "GitHub",
    purpose: "GitHub 연결(예비 로그인) — OAuth App Client ID", without: "GitHub 연결이 안 보임",
    issue: { how: "GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. Authorization callback URL = <사이트>/api/account/oauth/github", url: "https://github.com/settings/developers" },
    format: "Ov23…", storeIn: "vault", cost: "무료",
  },
  {
    name: "GITHUB_CLIENT_SECRET", kind: "secret", need: "optional", group: "로그인", service: "GitHub",
    purpose: "위 OAuth App의 Client Secret", without: "GitHub 연결이 안 보임",
    issue: { how: "같은 OAuth App → Generate a new client secret" }, storeIn: "vault",
  },
  {
    name: "AUTH_EMAIL_LOG_ONLY", kind: "dev", need: "optional", group: "로그인",
    purpose: "1이면 메일을 보내지 않고 서버 로그에 코드 출력", without: "메일로 보냄",
  },
  {
    name: "APP_NAME", kind: "setting", need: "optional", group: "로그인",
    purpose: "로그인 메일 제목의 앱 이름(brand.config.ts의 name과 같게)", without: "기본 이름으로 나감",
    storeIn: "vault",
  },

  // ── 본인인증 · 랜덤 연결 ─────────────────────────────
  {
    name: "ADULT_VERIFY_REQUIRED", kind: "setting", need: "optional", group: "본인인증",
    purpose: "1이면 본인인증한 사람끼리만 추천·좋아요", without: "본인인증 없이도 됨", example: "0",
    storeIn: "vault",
  },
  {
    name: "PORTONE_API_SECRET", kind: "secret", need: "feature", group: "본인인증", service: "포트원",
    purpose: "본인인증 결과 조회 + 사장님 월 요금 결제(포트원 V2, 서버에만)", without: "본인인증·월 요금 결제 불가",
    issue: { how: "포트원 관리자 콘솔 → 결제 연동 → 연동 정보 → V2 API Secret", url: PORTONE_ADMIN },
    storeIn: "vault", cost: "포트원 계약·PG 수수료 — 구매자 계약",
  },
  {
    name: "NEXT_PUBLIC_PORTONE_STORE_ID", kind: "public", need: "feature", group: "본인인증", service: "포트원",
    purpose: "포트원 상점 id(본인인증·카드 등록 창이 같이 씀)", without: "본인인증·카드 등록 불가",
    issue: { how: "포트원 관리자 콘솔 → 연동 정보 → 상점 아이디", url: PORTONE_ADMIN }, format: "store-…", pattern: "^store-",
  },
  {
    name: "NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY", kind: "public", need: "feature", group: "본인인증", service: "포트원",
    purpose: "본인인증 채널 키", without: "본인인증 불가",
    issue: { how: "포트원 관리자 콘솔 → 결제 연동 → 채널 관리 → 본인인증 채널", url: PORTONE_ADMIN }, format: "channel-key-…", pattern: "^channel-key-",
  },
  {
    name: "RANDOM_ENABLED", kind: "setting", need: "optional", group: "본인인증",
    purpose: "1이면 랜덤 연결이 돈다(성인인증 계약·법률 확인 뒤)", without: "랜덤 연결 꺼짐",
    storeIn: "vault",
  },

  // ── 사장님 월 요금(가게 → 운영자) ─────────────────────────────
  {
    name: "NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY", kind: "public", need: "feature", group: "사장님 월 요금", service: "포트원",
    purpose: "가게 관리자 카드 등록(빌링키 발급) 채널 — 처음엔 테스트 채널", without: "카드 등록·월 요금 자동 결제 불가",
    issue: { how: "포트원 관리자 콘솔 → 결제 연동 → 채널 관리 → 빌링키 채널", url: PORTONE_ADMIN }, format: "channel-key-…", pattern: "^channel-key-",
    note: "서버는 PORTONE_API_SECRET을 같이 씀",
  },

  // ── 회원 결제(가게 → 회원) ─────────────────────────────
  {
    name: "PAY_KEYS_SECRET", kind: "generated", need: "feature", group: "회원 결제",
    purpose: "가게별 PG 비밀 키를 저장소에 암호화해 두는 열쇠(32자 이상)", without: "가게 PG 키 저장 불가",
    generateBytes: 32, note: "바꾸면 저장해 둔 가게 키를 다시 넣어야 한다",
  },
  {
    name: "PAY_PORTONE_API_SECRET", kind: "secret", need: "optional", group: "회원 결제", service: "포트원",
    purpose: "납품형(한 서버 = 한 가게)에서 환경 변수로 넣는 포트원 결제 비밀", without: "운영자 화면에서 가게 키를 넣어 씀",
    issue: { how: "구매자 포트원 관리자 콘솔 → 연동 정보 → V2 API Secret", url: PORTONE_ADMIN },
    storeIn: "vault", cost: "PG 수수료 — 구매자 계약",
  },
  {
    name: "NEXT_PUBLIC_PAY_PORTONE_STORE_ID", kind: "public", need: "optional", group: "회원 결제", service: "포트원",
    purpose: "위 결제의 포트원 상점 id", without: "운영자 화면에서 가게 키를 넣어 씀",
    issue: { how: "구매자 포트원 관리자 콘솔 → 연동 정보 → 상점 아이디", url: PORTONE_ADMIN }, format: "store-…", pattern: "^store-",
  },
  {
    name: "NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY", kind: "public", need: "optional", group: "회원 결제", service: "포트원",
    purpose: "위 결제의 결제 채널 키(테스트 채널이면 돈이 안 나감)", without: "운영자 화면에서 가게 키를 넣어 씀",
    issue: { how: "구매자 포트원 관리자 콘솔 → 채널 관리 → 결제 채널", url: PORTONE_ADMIN }, format: "channel-key-…", pattern: "^channel-key-",
  },
  {
    name: "PAY_ENV_ALL_TENANTS", kind: "setting", need: "optional", group: "회원 결제",
    purpose: "1이면 환경 변수 결제 키를 모든 가게가 씀(아니면 main 가게만)", without: "main 가게만",
    storeIn: "vault",
  },
  {
    name: "PAY_STRIPE_SECRET_KEY", kind: "secret", need: "optional", group: "회원 결제", service: "Stripe",
    purpose: "해외 납품형: 포트원이 없을 때 쓰는 Stripe 비밀 키", without: "Stripe 결제 없음",
    issue: { how: "구매자 Stripe 대시보드 → 개발자 → API 키 → 비밀 키", url: "https://dashboard.stripe.com/apikeys" },
    format: "sk_test_… / sk_live_…", pattern: "^sk_(test|live)_", note: "테스트 키(sk_test_)면 돈이 안 나감",
    storeIn: "vault", check: "stripe", permission: "제한 키를 쓴다면 Checkout Sessions·Refunds 쓰기 + Balance 읽기(넣을 때 확인용)", cost: "Stripe 결제 수수료 — 구매자 계정",
  },
  {
    name: "PAY_STRIPE_WEBHOOK_SECRET", kind: "secret", need: "optional", group: "회원 결제", service: "Stripe",
    purpose: "Stripe 웹훅 서명 확인 값", without: "웹훅 없이 결제 후 조회로만 확인",
    issue: { how: "구매자 Stripe 대시보드 → 개발자 → 웹훅 → 엔드포인트 추가 → 서명 비밀", url: "https://dashboard.stripe.com/webhooks" },
    format: "whsec_…", pattern: "^whsec_",
    storeIn: "vault",
  },
  {
    name: "PAY_STRIPE_CURRENCY", kind: "setting", need: "optional", group: "회원 결제", service: "Stripe",
    purpose: "Stripe 결제 통화", without: "usd",
    storeIn: "vault",
  },
  {
    name: "PAY_PORTONE_API_BASE", kind: "dev", need: "optional", group: "회원 결제",
    purpose: "가짜 포트원 주소(scripts/fake-portone.py)", without: "실제 포트원",
  },
  {
    name: "PAY_STRIPE_API_BASE", kind: "dev", need: "optional", group: "회원 결제",
    purpose: "가짜 Stripe 주소(scripts/fake-stripe.py)", without: "실제 Stripe",
  },

  // ── 알림 ─────────────────────────────
  {
    name: "VAPID_PUBLIC_KEY", kind: "generated", need: "feature", group: "알림",
    purpose: "웹 푸시 공개 키(비밀 키와 쌍)", without: "알림 줄·보내기가 숨음",
    generateWith: "node scripts/vapid-keys.mjs",
    note: "바꾸면 기존 구독은 다시 켜야 함",
  },
  {
    name: "VAPID_PRIVATE_KEY", kind: "generated", need: "feature", group: "알림",
    purpose: "웹 푸시 비밀 키(서버에만, 공개 키와 쌍)", without: "알림 꺼짐",
    generateWith: "node scripts/vapid-keys.mjs",
  },
  {
    name: "VAPID_SUBJECT", kind: "setting", need: "feature", group: "알림",
    purpose: "푸시 보낸 쪽 연락처", without: "알림 꺼짐", format: "mailto:…", pattern: "^(mailto:|https://)",
  },

  // ── 무통장입금 충전 ─────────────────────────────
  {
    name: "DEPOSIT_ACCOUNT", kind: "setting", need: "feature", group: "무통장입금",
    purpose: "크레딧 충전 이체를 받을 통장(은행·계좌번호·예금주, 화면에 그대로 보임)", without: "충전 신청이 꺼짐",
    format: "국민은행 123456-01-234567 (주)회사", storeIn: "vault", cost: "무료",
  },
  {
    name: "DEPOSIT_HOOK_KEY", kind: "generated", need: "optional", group: "무통장입금",
    purpose: "입금 알림(알림 서비스 웹훅·휴대폰 알림 전달)이 /api/deposit에 붙여 보낼 열쇠", without: "입금 자동 확인이 꺼짐(운영자 화면에서 손으로 확인)",
    generateBytes: 24, storeIn: "vault",
    note: "헤더 x-deposit-key 또는 주소 ?key= 로 보낸다",
  },

  // ── 서버 · 운영 ─────────────────────────────
  {
    name: "ALLOWED_ORIGINS", kind: "setting", need: "optional", group: "서버",
    purpose: "CORS 허용 웹 주소(쉼표로 여러 개)", without: "기본 주소만",
  },
  {
    name: "NEXT_PUBLIC_API_BASE", kind: "setting", need: "core", group: "서버",
    purpose: "앱(Capacitor) 빌드가 부를 서버 주소", without: "앱이 서버를 못 찾음", format: "https://…", pattern: "^https://",
  },
  {
    name: "TENANT_ROOT_DOMAIN", kind: "setting", need: "optional", group: "서버",
    purpose: "가게별 주소(club.example.com → 가게 club)의 뿌리 도메인", without: "주소 ?t= 또는 헤더로 가게를 정함",
  },
  {
    name: "NEXT_PUBLIC_TENANT", kind: "setting", need: "optional", group: "서버",
    purpose: "가게 하나만 쓰는 배포·앱 빌드의 가게 id(그 배포의 /·/w가 이 가게)", without: "주소 ?t= 또는 서버가 정함",
  },
  {
    name: "KEYS_SECRET", kind: "generated", need: "feature", group: "서버",
    purpose: "키 시트에서 넣은 키를 저장소에 암호화해 두는 열쇠(32자 이상)", without: "키 시트에서 키를 넣을 수 없음(환경 변수로만)",
    generateBytes: 32, note: "바꾸면 키 시트로 넣은 키를 다시 넣어야 한다",
  },
  {
    name: "OPS_KEY", kind: "generated", need: "feature", group: "서버",
    purpose: "운영자 화면(/ops) 열쇠", without: "운영자 기능이 닫힘", generateBytes: 24,
  },
  {
    name: "CRON_SECRET", kind: "generated", need: "core", group: "서버",
    purpose: "예약 작업(지운 계정 정리·월 요금 결제)을 Vercel만 부르게", without: "예약 작업이 돌지 않음",
    generateBytes: 32, note: "Vercel이 예약 호출에 Authorization: Bearer 값으로 붙여 보낸다",
  },
];
