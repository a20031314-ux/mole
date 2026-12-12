# 키 명세

> 자동 생성 — 손으로 고치지 마세요. 원본은 `packages/core/src/keys.ts`(코어가 읽는 키)와 `src/lib/keys/appKeys.ts`(앱이 읽는 키),
> 모듈과의 연결은 `src/lib/modules.ts`의 `keys`. 고친 뒤 `npm run keys`. 코드가 읽는 환경 변수가 명세에 없으면 `npm test`가 실패합니다.

넣는 곳: **키 시트** = 운영자 화면(/ops) "키"에서 넣으면 저장소에 암호화해 두고 바로 적용(KEYS_SECRET 필요, 환경 변수가 있으면 그것이 이김) · **환경 변수** = Vercel에 넣고 다시 배포.

종류: **직접 발급(비밀)** 서버에만 · **직접 발급(공개)** 앱에 실려도 됨 · **연결 버튼** Vercel 연동이 자동으로 넣음 · **자동 생성** 무작위로 만들어 넣음 · **설정값** 스위치·주소·이름 · **로컬 확인 전용** 운영에서는 비움.

## 저장소

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `KV_REST_API_URL` | 연결 버튼 | 핵심 | 기본 | 환경 변수 | 모든 서버 데이터(계정·대화·가게·모듈 기록)를 담는 Upstash Redis 주소 | 메모리에 저장 — 서버가 다시 뜨면 전부 사라짐(개발용) | [Vercel 프로젝트 → Storage → Upstash(Redis) 연결](https://vercel.com/dashboard) · `https://…upstash.io` · 또는 `UPSTASH_REDIS_REST_URL` |
| `KV_REST_API_TOKEN` | 연결 버튼 | 핵심 | 기본 | 환경 변수 | 위 저장소 접근 토큰 | 메모리에 저장(개발용) | KV_REST_API_URL과 같이 자동으로 들어옴 · 또는 `UPSTASH_REDIS_REST_TOKEN` |
| `UPSTASH_REDIS_REST_URL` | 직접 발급(비밀) | 선택 | 기본 | 환경 변수 | KV_REST_API_URL 대신 — Upstash 콘솔에서 직접 만든 DB를 쓸 때 | KV_* 쌍이 있으면 필요 없음 | [Upstash 콘솔 → Redis DB → REST API](https://console.upstash.com) · `https://…upstash.io` · 또는 `KV_REST_API_URL` |
| `UPSTASH_REDIS_REST_TOKEN` | 직접 발급(비밀) | 선택 | 기본 | 환경 변수 | 위 DB 토큰 | KV_* 쌍이 있으면 필요 없음 | Upstash 콘솔 → Redis DB → REST API · 또는 `KV_REST_API_TOKEN` |

## 로그인

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `AUTH_SECRET` | 자동 생성 | 핵심 | 기본 | 환경 변수 | 로그인 토큰 서명 비밀 | KV 토큰에서 만들어 씀 | 무작위 32바이트 · 바꾸면 모두 로그아웃된다 — 한 번 정하면 그대로 |
| `GOOGLE_WEB_CLIENT_ID` | 직접 발급(공개) | 기능 | 기본 | 키 시트·환경 변수 | Google 로그인(웹 애플리케이션 OAuth 클라이언트 id, 쉼표로 여러 개) | Google 로그인 버튼이 안 보임 | [Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)](https://console.cloud.google.com/apis/credentials) · `…apps.googleusercontent.com` · 비용: 무료 |
| `RESEND_API_KEY` | 직접 발급(비밀) | 기능 | 기본 | 키 시트·환경 변수 | 이메일 코드 로그인 메일 발송(Resend) | 이메일 로그인 불가 | [Resend → API Keys → Create(보내기 권한만)](https://resend.com/api-keys) · `re_…` · 권한: Sending access(보내기만) · 비용: Resend 요금제(무료 한도 있음) — 구매자 계정 · 넣을 때 확인(resend) |
| `AUTH_EMAIL_FROM` | 설정값 | 기능 | 기본 | 키 시트·환경 변수 | 로그인 메일 보내는 주소(Resend에서 인증한 도메인) | 이메일 로그인 불가 | Resend → Domains에서 도메인 인증 후 그 도메인 주소 · `이름 <no-reply@도메인>` |
| `PASSKEY_RP_ID` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 패스키가 묶일 도메인(예: mole.app). 하위 도메인(가게 주소)끼리 패스키를 나누려면 뿌리 도메인 | 요청이 들어온 호스트 — 도메인을 바꾸면 그전 패스키는 못 씀 | 한 번 정하면 바꾸지 않는다(바꾸면 등록된 패스키가 모두 안 맞음) |
| `PASSKEY_ORIGINS` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 패스키를 받을 다른 웹 주소(쉼표로 여러 개, https://…) | RP ID 안의 https 주소만 |  |
| `ANDROID_CERT_SHA256` | 직접 발급(공개) | 선택 | 기본 | 키 시트·환경 변수 | 안드로이드 앱 서명 인증서 SHA-256 지문(쉼표로 여러 개) — 앱에서 패스키, /.well-known/assetlinks.json | 안드로이드 앱 안에서 패스키가 안 됨(웹은 됨) | [Play Console → 앱 → 테스트 및 출시 → 앱 무결성 → 앱 서명 키 인증서의 SHA-256(업로드 키 것도 넣으면 직접 설치한 APK도 됨)](https://play.google.com/console) · `AB:CD:…(32바이트)` · 비용: 무료 |
| `APPLE_CLIENT_ID` | 직접 발급(공개) | 기능 | 기본 | 키 시트·환경 변수 | Apple로 로그인(웹) — Services ID(예: com.회사.앱.web) | Apple 버튼이 안 보임 | [Apple Developer → Certificates, Identifiers & Profiles → Identifiers → + → Services IDs → Sign in with Apple 켜고 Configure에 도메인·Return URL(<사이트>/api/account/oauth/apple)](https://developer.apple.com/account/resources/identifiers/list/serviceId) · `com.….web` · 비용: Apple Developer 멤버십(연 99달러)에 포함 · id_token만 확인하므로 비밀 키(.p8)는 필요 없다 |
| `KAKAO_REST_API_KEY` | 직접 발급(공개) | 기능 | 기본 | 키 시트·환경 변수 | 카카오 로그인(웹) — 앱 키의 REST API 키 | 카카오 버튼이 안 보임 | [카카오 디벨로퍼스 → 내 애플리케이션 → 앱 추가 → 앱 키의 REST API 키. 카카오 로그인 켜기 + Redirect URI(<사이트>/api/account/oauth/kakao) + 플랫폼 Web 사이트 도메인](https://developers.kakao.com/console/app) · `32자 영숫자` · 비용: 무료 |
| `KAKAO_CLIENT_SECRET` | 직접 발급(비밀) | 선택 | 기본 | 키 시트·환경 변수 | 카카오 로그인 Client Secret(콘솔에서 켰을 때만) | Client Secret을 켜지 않았으면 필요 없음 | 카카오 디벨로퍼스 → 앱 → 카카오 로그인 → 보안 → Client Secret 코드 생성·활성화 |
| `GITHUB_CLIENT_ID` | 직접 발급(공개) | 선택 | 기본 | 키 시트·환경 변수 | GitHub 연결(예비 로그인) — OAuth App Client ID | GitHub 연결이 안 보임 | [GitHub → Settings → Developer settings → OAuth Apps → New OAuth App. Authorization callback URL = <사이트>/api/account/oauth/github](https://github.com/settings/developers) · `Ov23…` · 비용: 무료 |
| `GITHUB_CLIENT_SECRET` | 직접 발급(비밀) | 선택 | 기본 | 키 시트·환경 변수 | 위 OAuth App의 Client Secret | GitHub 연결이 안 보임 | 같은 OAuth App → Generate a new client secret |
| `AUTH_EMAIL_LOG_ONLY` | 로컬 확인 전용 | 선택 | 기본 | 환경 변수 | 1이면 메일을 보내지 않고 서버 로그에 코드 출력 | 메일로 보냄 |  |
| `APP_NAME` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 로그인 메일 제목의 앱 이름(brand.config.ts의 name과 같게) | 기본 이름으로 나감 |  |
| `APPLE_TEAM_ID` | 직접 발급(공개) | 선택 | 기본 | 환경 변수 | iOS 앱에서 패스키(/.well-known/apple-app-site-association의 팀 id + brand.appId) | iOS 앱 안에서 패스키가 안 됨(웹은 됨) | [Apple Developer → Membership details → Team ID](https://developer.apple.com/account) · `영대문자·숫자 10자` · 비용: 무료 |
| `GUEST_LOGIN` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 로그인 끄기(손님 모드): 1이면 로그인 화면 없이 기기마다 손님 계정을 자동으로, 0이면 로그인 — 비우면 brand.config.ts guestLogin | brand.config.ts의 guestLogin 값 |  |

## 본인인증

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `ADULT_VERIFY_REQUIRED` | 설정값 | 선택 | 모듈 dating | 키 시트·환경 변수 | 1이면 본인인증한 사람끼리만 추천·좋아요 | 본인인증 없이도 됨 |  |
| `PORTONE_API_SECRET` | 직접 발급(비밀) | 기능 | 기본 | 키 시트·환경 변수 | 본인인증 결과 조회 + 사장님 월 요금 결제(포트원 V2, 서버에만) | 본인인증·월 요금 결제 불가 | [포트원 관리자 콘솔 → 결제 연동 → 연동 정보 → V2 API Secret](https://admin.portone.io) · 비용: 포트원 계약·PG 수수료 — 구매자 계약 |
| `NEXT_PUBLIC_PORTONE_STORE_ID` | 직접 발급(공개) | 기능 | 기본 | 환경 변수 | 포트원 상점 id(본인인증·카드 등록 창이 같이 씀) | 본인인증·카드 등록 불가 | [포트원 관리자 콘솔 → 연동 정보 → 상점 아이디](https://admin.portone.io) · `store-…` |
| `NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY` | 직접 발급(공개) | 기능 | 기본 | 환경 변수 | 본인인증 채널 키 | 본인인증 불가 | [포트원 관리자 콘솔 → 결제 연동 → 채널 관리 → 본인인증 채널](https://admin.portone.io) · `channel-key-…` |
| `RANDOM_ENABLED` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 1이면 랜덤 연결이 돈다(성인인증 계약·법률 확인 뒤) | 랜덤 연결 꺼짐 |  |

## 사장님 월 요금

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY` | 직접 발급(공개) | 기능 | 기본 | 환경 변수 | 가게 관리자 카드 등록(빌링키 발급) 채널 — 처음엔 테스트 채널 | 카드 등록·월 요금 자동 결제 불가 | [포트원 관리자 콘솔 → 결제 연동 → 채널 관리 → 빌링키 채널](https://admin.portone.io) · `channel-key-…` · 서버는 PORTONE_API_SECRET을 같이 씀 |

## 회원 결제

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `PAY_KEYS_SECRET` | 자동 생성 | 기능 | 모듈 pay | 환경 변수 | 가게별 PG 비밀 키를 저장소에 암호화해 두는 열쇠(32자 이상) | 가게 PG 키 저장 불가 | 무작위 32바이트 · 바꾸면 저장해 둔 가게 키를 다시 넣어야 한다 |
| `PAY_PORTONE_API_SECRET` | 직접 발급(비밀) | 선택 | 모듈 pay | 키 시트·환경 변수 | 납품형(한 서버 = 한 가게)에서 환경 변수로 넣는 포트원 결제 비밀 | 운영자 화면에서 가게 키를 넣어 씀 | [구매자 포트원 관리자 콘솔 → 연동 정보 → V2 API Secret](https://admin.portone.io) · 비용: PG 수수료 — 구매자 계약 |
| `NEXT_PUBLIC_PAY_PORTONE_STORE_ID` | 직접 발급(공개) | 선택 | 모듈 pay | 환경 변수 | 위 결제의 포트원 상점 id | 운영자 화면에서 가게 키를 넣어 씀 | [구매자 포트원 관리자 콘솔 → 연동 정보 → 상점 아이디](https://admin.portone.io) · `store-…` |
| `NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY` | 직접 발급(공개) | 선택 | 모듈 pay | 환경 변수 | 위 결제의 결제 채널 키(테스트 채널이면 돈이 안 나감) | 운영자 화면에서 가게 키를 넣어 씀 | [구매자 포트원 관리자 콘솔 → 채널 관리 → 결제 채널](https://admin.portone.io) · `channel-key-…` |
| `PAY_ENV_ALL_TENANTS` | 설정값 | 선택 | 모듈 pay | 키 시트·환경 변수 | 1이면 환경 변수 결제 키를 모든 가게가 씀(아니면 main 가게만) | main 가게만 |  |
| `PAY_STRIPE_SECRET_KEY` | 직접 발급(비밀) | 선택 | 모듈 pay | 키 시트·환경 변수 | 해외 납품형: 포트원이 없을 때 쓰는 Stripe 비밀 키 | Stripe 결제 없음 | [구매자 Stripe 대시보드 → 개발자 → API 키 → 비밀 키](https://dashboard.stripe.com/apikeys) · `sk_test_… / sk_live_…` · 권한: 제한 키를 쓴다면 Checkout Sessions·Refunds 쓰기 + Balance 읽기(넣을 때 확인용) · 비용: Stripe 결제 수수료 — 구매자 계정 · 넣을 때 확인(stripe) · 테스트 키(sk_test_)면 돈이 안 나감 |
| `PAY_STRIPE_WEBHOOK_SECRET` | 직접 발급(비밀) | 선택 | 모듈 pay | 키 시트·환경 변수 | Stripe 웹훅 서명 확인 값 | 웹훅 없이 결제 후 조회로만 확인 | [구매자 Stripe 대시보드 → 개발자 → 웹훅 → 엔드포인트 추가 → 서명 비밀](https://dashboard.stripe.com/webhooks) · `whsec_…` |
| `PAY_STRIPE_CURRENCY` | 설정값 | 선택 | 모듈 pay | 키 시트·환경 변수 | Stripe 결제 통화 | usd |  |
| `PAY_PORTONE_API_BASE` | 로컬 확인 전용 | 선택 | 모듈 pay | 환경 변수 | 가짜 포트원 주소(scripts/fake-portone.py) | 실제 포트원 |  |
| `PAY_STRIPE_API_BASE` | 로컬 확인 전용 | 선택 | 모듈 pay | 환경 변수 | 가짜 Stripe 주소(scripts/fake-stripe.py) | 실제 Stripe |  |

## 알림

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `VAPID_PUBLIC_KEY` | 자동 생성 | 기능 | 기본 | 환경 변수 | 웹 푸시 공개 키(비밀 키와 쌍) | 알림 줄·보내기가 숨음 | `node scripts/vapid-keys.mjs`로 만듦 · 바꾸면 기존 구독은 다시 켜야 함 |
| `VAPID_PRIVATE_KEY` | 자동 생성 | 기능 | 기본 | 환경 변수 | 웹 푸시 비밀 키(서버에만, 공개 키와 쌍) | 알림 꺼짐 | `node scripts/vapid-keys.mjs`로 만듦 |
| `VAPID_SUBJECT` | 설정값 | 기능 | 기본 | 환경 변수 | 푸시 보낸 쪽 연락처 | 알림 꺼짐 | `mailto:…` |

## 무통장입금

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `DEPOSIT_ACCOUNT` | 설정값 | 기능 | 기본 | 키 시트·환경 변수 | 크레딧 충전 이체를 받을 통장(은행·계좌번호·예금주, 화면에 그대로 보임) | 충전 신청이 꺼짐 | `국민은행 123456-01-234567 (주)회사` · 비용: 무료 |
| `DEPOSIT_HOOK_KEY` | 자동 생성 | 선택 | 기본 | 키 시트·환경 변수 | 입금 알림(알림 서비스 웹훅·휴대폰 알림 전달)이 /api/deposit에 붙여 보낼 열쇠 | 입금 자동 확인이 꺼짐(운영자 화면에서 손으로 확인) | 무작위 24바이트 · 헤더 x-deposit-key 또는 주소 ?key= 로 보낸다 |

## 서버

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `ALLOWED_ORIGINS` | 설정값 | 선택 | 기본 | 환경 변수 | CORS 허용 웹 주소(쉼표로 여러 개) | 기본 주소만 |  |
| `NEXT_PUBLIC_API_BASE` | 설정값 | 핵심 | 기본 | 환경 변수 | 앱(Capacitor) 빌드가 부를 서버 주소 | 앱이 서버를 못 찾음 | `https://…` |
| `TENANT_ROOT_DOMAIN` | 설정값 | 선택 | 기본 | 환경 변수 | 가게별 주소(club.example.com → 가게 club)의 뿌리 도메인 | 주소 ?t= 또는 헤더로 가게를 정함 |  |
| `NEXT_PUBLIC_TENANT` | 설정값 | 선택 | 기본 | 환경 변수 | 가게 하나만 쓰는 배포·앱 빌드의 가게 id(그 배포의 /·/w가 이 가게) | 주소 ?t= 또는 서버가 정함 |  |
| `KEYS_SECRET` | 자동 생성 | 기능 | 기본 | 환경 변수 | 키 시트에서 넣은 키를 저장소에 암호화해 두는 열쇠(32자 이상) | 키 시트에서 키를 넣을 수 없음(환경 변수로만) | 무작위 32바이트 · 바꾸면 키 시트로 넣은 키를 다시 넣어야 한다 |
| `OPS_KEY` | 자동 생성 | 기능 | 기본 | 환경 변수 | 운영자 화면(/ops) 열쇠 | 운영자 기능이 닫힘 | 무작위 24바이트 |
| `CRON_SECRET` | 자동 생성 | 핵심 | 기본 | 환경 변수 | 예약 작업(지운 계정 정리·월 요금 결제)을 Vercel만 부르게 | 예약 작업이 돌지 않음 | 무작위 32바이트 · Vercel이 예약 호출에 Authorization: Bearer 값으로 붙여 보낸다 |
| `NEXT_PUBLIC_SERVICE` | 설정값 | 선택 | 기본 | 환경 변수 | 혼자 쓰기 서비스 배포의 서비스 id(src/services.ts, 예: exam-book) | 가게 서버로 동작 |  |

## 학습 AI

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | 직접 발급(비밀) | 기능 | 모듈 learn·ideas·agents·navi | 키 시트·환경 변수 | 학습 📷 사진 질문·📘 사진으로 문제·정답 넣기(사진 읽기), 아이디어 요청 묶음 제안·회의 요청 초안·회의 요약(글 정리). 구매자 키, 사용료 구매자 부담 | 그 버튼들이 숨음(교재 회독·요청 묶기·회의 요약은 손으로 됨) | [Claude Console → API Keys](https://console.anthropic.com) · `sk-ant-…` · 비용: 사용한 만큼(토큰) — 사진 한 장에 입력 약 2~3천 토큰, 출력 수백~2천 토큰(learnAi.ts 기준) · 넣을 때 확인(anthropic) |
| `LEARN_AI_MODEL` | 설정값 | 선택 | 모듈 learn | 키 시트·환경 변수 | 사진 읽기에 쓰는 모델 | claude-sonnet-5-5 |  |
| `IDEAS_AI_MODEL` | 설정값 | 선택 | 모듈 ideas·agents | 키 시트·환경 변수 | 아이디어 모듈 글 정리(요청 묶음·회의 초안·요약)에 쓰는 모델 | claude-haiku-5-5 |  |
| `IDEAS_STRUCT_MODEL` | 설정값 | 선택 | 모듈 ideas | 키 시트·환경 변수 | 아이디어 프로젝트 방이 저장소 코드를 읽어 구조도를 만들 때 쓰는 모델(structure.json이 없는 저장소) | claude-sonnet-5-5 |  |
| `ANTHROPIC_API_BASE` | 로컬 확인 전용 | 선택 | 모듈 learn·ideas·agents·navi | 환경 변수 | 가짜 Anthropic 서버 주소(scripts/fake-anthropic.py) | 실제 API |  |

## mole(기여 지분)

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `MOLE_CASH_PAYOUT` | 설정값 | 선택 | 기본 | 키 시트·환경 변수 | 프로젝트 mole 정산을 현금(사업소득 3.3% 원천징수 계산, 돈은 프로젝트 계좌에서 보냄)으로도 고를 수 있게 — 1이면 켬. 켜기 전에 약관 법률 검토·본인 확인·지급 정보 수집을 먼저 | 정산은 크레딧으로만 |  |

## GitHub

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `GITHUB_TOKEN` | 직접 발급(비밀) | 선택 | 모듈 ideas | 키 시트·환경 변수 | 아이디어 프로젝트 방 저장소 자동 준비(데모 주소 찾기·구조도 만들기)에서 비공개 저장소 읽기. 읽기 전용 토큰 | 공개 저장소만 읽음(시간당 60번), 비공개 저장소는 "저장소를 읽을 수 없음" | [GitHub → Settings → Developer settings → Fine-grained tokens(Contents·Metadata·Deployments 읽기)](https://github.com/settings/personal-access-tokens/new) · `github_pat_… 또는 ghp_…` |

## 에이전트 채팅

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `AGENT_KEYS_SECRET` | 자동 생성 | 기능 | 모듈 ideas | 환경 변수 | 프로젝트 방 에이전트 채팅에 사람이 넣은 Claude 키·GitHub 토큰을 저장소에 암호화해 두는 열쇠(32자 이상) | 에이전트 채팅 연결이 안 됨(연결 버튼이 오류) | 무작위 32바이트 · 바꾸면 사람들이 키를 다시 넣어야 한다 |
| `GITHUB_APP_ID` | 직접 발급(비밀) | 선택 | 모듈 ideas | 환경 변수 | mole이 맡는 저장소: 서비스 GitHub 조직에 프로젝트 저장소를 만들고 읽고 쓰는 GitHub App의 id | "mole에 저장소 만들기"가 숨고 내 GitHub 저장소(토큰)만 이음 | [GitHub 조직 Settings → Developer settings → GitHub Apps → New(권한 Administration·Contents·Pull requests 쓰기) → 조직에 설치](https://github.com/settings/apps/new) · `숫자` |
| `GITHUB_APP_PRIVATE_KEY` | 직접 발급(비밀) | 선택 | 모듈 ideas | 환경 변수 | 그 GitHub App의 비밀 키(PEM — 줄바꿈은 \n으로 적어도 됨) | GITHUB_APP_ID와 같음 | GitHub App 화면 → Private keys → Generate · `-----BEGIN RSA PRIVATE KEY-----…` |
| `GITHUB_APP_ORG` | 설정값 | 선택 | 모듈 ideas | 환경 변수 | mole이 맡는 저장소를 둘 GitHub 조직 이름(앱을 이 조직에 설치) | GITHUB_APP_ID와 같음 |  |
| `VERCEL` | 연결 버튼 | 선택 | 모듈 ideas | 환경 변수 | Vercel에서 돌고 있다는 표시 — 에이전트 작업 공간(Vercel Sandbox)을 OIDC로 켬 | VERCEL_OIDC_TOKEN이 없으면 작업 공간을 못 켬 |  |
| `VERCEL_OIDC_TOKEN` | 연결 버튼 | 선택 | 모듈 ideas | 환경 변수 | 로컬에서 에이전트 작업 공간(Vercel Sandbox)을 켤 때(vercel env pull로 받음) | 로컬에서 에이전트 채팅 연결이 안 됨(배포에서는 저절로) |  |

## 앱 안 결제

| 키 | 종류 | 필요 | 모듈 | 넣는 곳 | 용도 | 없으면 | 발급 · 형식 · 권한 · 비용 |
|---|---|---|---|---|---|---|---|
| `IAP_REVENUECAT_SECRET_KEY` | 직접 발급(비밀) | 기능 | 모듈 iap | 키 시트·환경 변수 | 앱 안 결제(iap 모듈): 서버가 RevenueCat에서 계정의 구독 권한·한 번 산 것을 직접 확인하는 비밀 키 | 앱 안 결제 권한을 알 수 없음(아무것도 지급하지 않음) | [RevenueCat 대시보드 → Project settings → API keys → Secret API key(v1)](https://app.revenuecat.com) · `sk_…` · 비용: RevenueCat 요금(revenuecat.com/pricing — 작은 매출까지 무료, 넘으면 매출 비율, 구매자 계정) + 스토어 수수료(Play·App Store) |
| `IAP_REVENUECAT_WEBHOOK_AUTH` | 자동 생성 | 선택 | 모듈 iap | 키 시트·환경 변수 | RevenueCat 웹훅(/api/iap/webhook) Authorization 헤더 값 — 대시보드 웹훅 설정에 같은 값 | 웹훅을 받지 않음(권한 캐시 5분 뒤 새로 읽음) | 무작위 24바이트 |
| `NEXT_PUBLIC_IAP_REVENUECAT_ANDROID_KEY` | 직접 발급(공개) | 기능 | 모듈 iap | 환경 변수 | 안드로이드 앱에 싣는 RevenueCat 공개 SDK 키(Test Store 키 test_…면 가짜 결제) | 안드로이드 앱 안 결제 숨김 | [RevenueCat 대시보드 → Apps → Play Store 앱(또는 Test Store) → Public API key](https://app.revenuecat.com) · `goog_… / test_…` · 빌드 때 앱에 박힘 — 바꾸면 앱을 다시 빌드 |
| `NEXT_PUBLIC_IAP_REVENUECAT_IOS_KEY` | 직접 발급(공개) | 선택 | 모듈 iap | 환경 변수 | iOS 앱에 싣는 RevenueCat 공개 SDK 키(Test Store 키 test_…면 가짜 결제) | iOS 앱 안 결제 숨김 | [RevenueCat 대시보드 → Apps → App Store 앱(또는 Test Store) → Public API key](https://app.revenuecat.com) · `appl_… / test_…` · 빌드 때 앱에 박힘 — 바꾸면 앱을 다시 빌드 |
| `IAP_REVENUECAT_API_BASE` | 로컬 확인 전용 | 선택 | 모듈 iap | 환경 변수 | 가짜 RevenueCat 서버 주소 | 실제 API |  |
