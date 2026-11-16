# dating-app

서로 좋아요를 누르면 대화가 열리는 데이팅 앱 + 지역 번개 모임입니다. 영어 학습 앱 [english-chat-mvp-android](https://github.com/a20031314-ux/english-chat-mvp-android)의 **커뮤니티 기능(계정·1:1 메시지·차단·신고·성인 본인인증)** 을 그대로 가져와 그 위에 데이팅 기능(프로필·추천·좋아요·매칭)과 지역 모임(모집글 + 단체방)을 얹었습니다.

> 앱 이름은 아직 정하지 않았습니다. 이름을 정하면 `brand.config.ts`(이름·앱 id·문구)와 환경 변수 `APP_NAME`을 바꾸세요. **`appId`는 Play에 한 번 올리면 바꿀 수 없습니다.**

지금 배포: https://dating-amber-nine.vercel.app (Vercel 프로젝트 `dating`, 서버·Redis `dating-redis` 모두 도쿄)

## 할 수 있는 것

| 화면 | 하는 일 |
|---|---|
| 로그인 | 아이디·비밀번호, 이메일 코드, Google (서버에 켠 방식만 보임) |
| 처음 시작 | 닉네임·소개·성별·태어난 해·지역·만나고 싶은 사람(성별·나이·지역) → 사진 1장 이상 |
| 추천 | 서로 조건이 맞는 사람을 한 명씩. 같은 지역 먼저, 그다음 최근 접속 순. ✕ 패스 / ♥ 좋아요 |
| 받은 좋아요 | 나를 좋아요한 사람. ♥를 누르면 바로 매칭 |
| 매칭 | 서로 좋아요하면 그 자리에서 "연결됐어요" → 대화 시작 |
| 모임 | 지역별 모집글(가까운 시각 순) · ＋ 모집하기 · 내 모임. 자세히 → 참가 신청 / (방장) 수락·거절·내보내기·모집 닫기 / 참가자끼리 단체방 채팅 |
| 대화 | 새 매칭(사진 줄) + 대화 중인 사람(마지막 말·안 읽은 수). 3초마다 새 메시지, 읽음 표시 |
| 대화 메뉴 | 매칭 끊기 · 신고하기(이유 고르기 + 상대 최근 메시지 5줄 첨부 + 자동 차단) · 차단하기 |
| 내 정보 | 본인인증 · 사진 6장까지(대표 사진 바꾸기) · 프로필·조건 고치기 · 추천에 보이기 끄기 · 차단 풀기 · 로그아웃 · 계정 지우기 |

규칙
- **만 19세(연 나이) 미만은 가입 불가** — 태어난 해 기준. 실제 확인은 본인인증이 맡습니다.
- **매칭된 사람끼리만 메시지** — 원본의 "메시지 요청" 단계는 쓰지 않습니다.
- **하루 좋아요 50번**(도배 방지, `DAILY_LIKES`).
- 차단하면 매칭·대화가 끊기고 추천에 다시 나오지 않습니다.
- **모임**: 신청 → 방장 수락 → 단체방. 목록엔 동네까지만, **정확한 장소는 참가자에게만**. 인원은 나 포함 2~10명, 성비(남 n·여 n)는 선택. 비용은 **N빵 / 각자 계산 / 주최자가 냄** 중 하나만 — 금액·성별 조건은 받지 않고, 글에 금액(…원)이나 유료 만남 표현이 있으면 올라가지 않습니다(`lib/meet/rules.ts` `hasBlockedText`). 모임 시각은 지금부터 7일 안, 시각 2시간 뒤 목록에서 빠짐. 방장은 동시에 3개, 신청은 하루 10번. 거절·내보내기 당하면 그 모임에 다시 신청 불가.
- `ADULT_VERIFY_REQUIRED=1`이면 **본인인증한 사람끼리만** 추천·좋아요가 됩니다. 같은 사람(CI)은 한 계정만.

## 원본에서 가져온 것

원본 커밋 `51fbf4b`(2026-11-06) 기준. "그대로"는 파일을 복사만 했고, "고침"은 학습·결제 연결을 끊은 것입니다.

> 2026-11-13부터 아래 공용 모듈은 **`packages/core/src/`** 아래에 있습니다(표의 `lib/…` 경로는 그 안의 같은 경로, `app/api/…` 라우트 몸통은 `routes/…`). 앱마다 다른 규칙은 연결 지점(hooks)으로 넘깁니다 — [docs/CORE.md](docs/CORE.md).

| 기능 | 이 레포 | 원본 | 상태 |
|---|---|---|---|
| 저장소(Upstash Redis REST, 없으면 메모리) | `lib/server/kv.ts` | 같은 경로 | 그대로 |
| 로그인 토큰 서명 | `lib/server/authToken.ts` | 같은 경로 | 그대로 |
| 계정 저장(아이디·이메일·Google·프로필) | `lib/server/accountStore.ts` | 같은 경로 | 고침 — 계정 삭제 때 지우는 목록을 데이팅용으로 |
| 계정 API 11개 | `app/api/account/**` | 같은 경로 | 고침 — 결제·초대 보상 연결 뺌 |
| 계정 화면 쪽 요청·세션 | `lib/account/client.ts`·`session.ts`·`shared.ts` | 같은 경로 | 고침 — RevenueCat 연결 뺌 |
| 단체방 저장(초대·참여·나가기·내보내기·읽음·30일) | `lib/server/groupStore.ts`, `lib/rooms/group.ts` | 같은 경로 | 그대로 — 모임 채팅으로 씀(승인 = 방장 초대 + 바로 참여) |
| 1:1 메시지 저장(30일, 읽음·지우기·숨기기) | `lib/server/dmStore.ts`, `lib/rooms/dm.ts`·`quote.ts` | 같은 경로 | 그대로 |
| 1:1 메시지 API | `app/api/dm/route.ts` | `app/api/dm/route.ts` | 고침 — 매칭된 사람만, 통화·아이콘·방 인용 뺌 |
| 차단·신고 저장 | `lib/server/socialStore.ts` | 같은 경로 | 그대로 |
| 차단·신고 API | `app/api/social/route.ts` | `app/api/social/route.ts` | 고침 — 팔로우·사람 목록·게시판 뺌, 차단 시 매칭 끊기 더함 |
| 성인 본인인증(포트원 V2, CI 한 계정) | `lib/server/identityVerify.ts`·`randomStore.ts`, `lib/verify/client.ts` | `lib/server/…`, `lib/random/client.ts` | 그대로(인증 창은 돌아올 화면만 바꿈) |
| 성인인증 API | `app/api/verify/route.ts` | `app/api/random/route.ts`의 verify | 떼어 옴 |
| 운영자 이용 정지 | `lib/server/banStore.ts`·`suspension.ts` | `lib/server/opsStore.ts`·`suspension.ts` | 정지 부분만 |
| 요청자 확인 | `lib/server/request.ts` | `lib/server/premiumRequest.ts` | 고침 — 구독 판단 뺌 |
| CORS | `lib/server/cors.ts` | 같은 경로 | 고침 — 창구·앱 버전 신호 뺌 |
| 앱(Capacitor) 정적 빌드 | `scripts/build-capacitor.mjs` | 같은 경로 | 고침 — 창구·운영 페이지 처리 뺌 |

원본 테스트도 함께 옮겨 통과를 확인했습니다(`kv`·`account`·`dmStore`·`groupStore`·`socialStore`·`presenceStore`·`profileFacts`·`countries`·`dmSeen`).

**가져오지 않은 것:** 학습 기능 전부(채팅 튜터·통화·커리큘럼·영상), 결제(RevenueCat)·포인트·광고, 말하는 방(Room)·게시판·팔로우, 단체방의 팀·워크스페이스 화면, 화면 컴포넌트(`components/rooms/*` — 학습 기능과 얽혀 있어 새로 만들었습니다).

## 새로 만든 것

| 파일 | 하는 일 |
|---|---|
| `lib/dating/rules.ts` | 프로필·조건 모양, 연 나이, 서로 조건 맞추기(`mutualFit`), 추천 순서, 사진 검사 — 앱·서버 공용 |
| `lib/server/datingStore.ts` | 프로필·사진·추천 후보·좋아요·패스·매칭·하루 한도. 매칭 순간 원본 `dmStore.openThreadDirect`로 대화를 엶 |
| `lib/server/datingCards.ts` | 계정 + 데이팅 프로필 → 화면 카드(아이디·이메일·출생 연도 원값은 안 나감) |
| `app/api/dating/route.ts` | 데이팅 API(아래) |
| `app/api/dating/photo/route.ts` | 사진 파일 |
| `lib/meet/rules.ts` | 모임 모양, 자리(성비) 계산, 모집 중인지, 모집글 검사·금지 표현 — 앱·서버 공용 |
| `lib/server/meetStore.ts` | 모집글·신청·승인·나가기·내보내기·닫기·한도. 채팅은 원본 `groupStore` |
| `app/api/meet/route.ts` | 모임 API(아래) |
| `components/*` | 화면 전부 |

### 저장하는 것 (KV 키)

| 키 | 내용 | 수명 |
|---|---|---|
| `dating:v1:profile:<계정>` | 성별·태어난 해·지역·조건·사진 목록·보이기 | 계정 삭제까지 |
| `dating:v1:photo:<계정>:<버전>` | 사진(data URL, 최대 16만 자) | 지울 때까지 |
| `dating:v1:active` | 추천 후보(점수 = 마지막 접속) | — |
| `dating:v1:like:<보낸>:<받은>` | 좋아요 | 90일 |
| `dating:v1:seen:<계정>` | 좋아요·패스한 사람(추천에서 뺌) | — |
| `dating:v1:likedby:<계정>` | 받은 좋아요 | — |
| `dating:v1:matches:<계정>` | 매칭 | — |
| `dating:v1:likes:<계정>:<날짜>` | 그날 보낸 좋아요 수 | 2일 |

| `meet:v1:m:<모임>` | 모집글(지역·동네·장소·시각·자리·비용·소개·단체방 id) | 모임 시각 + 30일 |
| `meet:v1:apps:<모임>` | 신청(계정·성별·상태) | 모임 시각 + 30일 |
| `meet:v1:region:<지역>` / `meet:v1:host:<계정>` / `meet:v1:mine:<계정>` | 지역별·내가 연·내가 신청한 모임 | — |
| `meet:v1:applies:<계정>:<날짜>` | 그날 보낸 신청 수 | 2일 |

원본 키(`account:v1:*`, `dm:*`, `grp:v1:*`, `social:v1:*`, `random:v1:*`, `ops:v1:ban:*`)는 원본과 같은 모양입니다. 계정을 지우면 `accountStore.deleteAccount`가 그 계정이 쓴 **모든 가게**에서 위 데이팅 키를 지우고 연 모임은 닫고 모임 단체방에서 나간 뒤, 성인인증·정지 기록을 지웁니다.

### 가게(테넌트)

한 서버·한 저장소 안에서 고객사(가게)마다 데이터를 나눕니다. 자세한 구조는 [docs/CORE.md](docs/CORE.md) "가게(테넌트)".

- **가게마다 따로**: `dating:*` · `meet:*` · `dm:*` · `grp:*` · `club:*` · `learn:*` · `record:*` · `tban:*` · `social:v1:reports` — 실제 키 앞에 `t:<가게>:`가 붙음(`core/server/kv.ts`가 자동으로).
- **서비스 전체에 하나**: 계정(`account:*`) · 차단(`social:v1:block` 등) · 본인인증(`random:*`) · 이용 정지(`ops:*`) · 가게 목록(`tenant:*`).
- **기본 가게 `main`**은 접두어가 없어 지금까지의 데이터를 그대로 씁니다.
- 요청의 가게: 헤더 `x-tenant` → 쿼리 `t` → 서브도메인(`<가게>.TENANT_ROOT_DOMAIN`) → `main`. 없는 가게·멈춘 가게는 404 `TENANT_NOT_FOUND`.
- 앱은 주소의 `?t=<가게>` 또는 빌드 때 `NEXT_PUBLIC_TENANT`로 가게를 정해 헤더·사진 주소에 싣습니다(`core/tenantClient.ts`).
- **모듈**: 가게마다 켜고 끄는 기능 묶음(`src/lib/modules.ts` — `dating`·`meet`·`club`·`learn`·`record`·`book`·`pay`). 기본값은 `brand.config.ts`의 `features`, 가게 설정이 덮음. 꺼진 모듈의 탭은 사라지고 API는 403 `MODULE_OFF`(데이팅은 추천·좋아요·매칭 동작만 — 프로필은 모임도 쓰니 늘 열림).
- **홈 화면 설치(웹앱)**: 화면이 가게 설정을 받으면 `<link rel="manifest">`·`apple-touch-icon`을 그 가게 주소로 걸고 `public/sw.js`(캐시 없는 최소 서비스 워커, 운영 빌드에서만)를 등록 → 안드로이드 크롬은 "앱 설치", 아이폰은 홈 화면에 추가하면 가게 이름·아이콘으로 설치(`src/lib/install.ts`). **`/install?t=<가게>`**는 네이버 플레이스·카톡·매장 QR에 거는 설치 안내: 앱 안 브라우저(네이버·카톡 등)면 바깥 브라우저로 다시 열기(안드로이드 크롬 intent·카톡 openExternal, iOS 네이버는 링크 복사 + Safari로 열기 단계), 크롬은 설치 버튼, Safari는 공유 → 홈 화면에 추가 단계. 앱(Capacitor) 안에서는 하지 않고, `/install`은 앱 빌드에서 뺌.
- **가게 화면 설정**: 앱은 처음에 `GET /api/tenant`로 이름·문구·색·켠 모듈을 받아 입힘(`src/lib/tenant/client.ts`). 색은 `brand.css` 토큰 이름(`night`·`surface`·`line`·`ink`·`muted`·`marigold`·`rose`)만 바꿀 수 있음.

| 키 | 내용 | 수명 |
|---|---|---|
| `tenant:v1:<가게>` | 가게 설정(브랜드·켤 모듈·모듈 설정·관리자·멈춤) | 지울 때까지 |
| `tenant:v1:index` | 가게 목록(점수 = 만든 시각) | — |
| `tenant:v1:member:<계정>` | 이 계정이 쓴 가게(계정 삭제 때 가게마다 정리) | 계정 삭제까지 |
| `tenant:v1:members:<가게>` | 이 가게를 쓴 계정(가게 관리자 회원 목록, 점수 = 마지막 사용) | 계정 삭제까지 |
| `tenant:v1:icon:<가게>` | 홈 화면 앱 아이콘(png·jpeg·webp data URL, 약 150KB 이하). 버전은 가게 설정의 `iconAt` | 지울 때까지 |
| `club:v1:members` · `club:v1:pending` (가게별) | 동호회 회원·가입 신청(점수 = 시각). 관리자(가게 owners)는 늘 회원 | 계정 삭제까지 |
| `club:v1:posts` · `club:v1:notices` · `club:v1:p:<글>` (가게별) | 게시판·공지 목록과 글 한 줄(게시판은 최근 500개) | 지울 때까지 |
| `learn:v1:units` (가게별) | 학습 단원 → 개념(순서 그대로, 한 덩어리) | 지울 때까지 |
| `learn:v1:q:<문제>` · `learn:v1:c:<개념>` · `learn:v1:counts` (가게별) | 문제 한 줄(난이도·정답·보기·힌트 3단계·해설 단계·출처·연결 열쇠), 개념별 문제 목록, 개념별 문제 수 | 지울 때까지 |
| `learn:v1:classes` · `learn:v1:students` · `learn:v1:code:<코드>` (가게별) | 반, 학생 명단(이름 대신 번호·별명 가능), 입장 코드 → 학생 | 지울 때까지 |
| `learn:v1:a:<학생>` (가게별) | 풀이 기록(문제·개념·맞음·힌트 단계·걸린 시간·회차·시각, 최근 3,000개) | 학생을 지울 때까지 |
| `learn:v1:sheets` · `learn:v1:sheet:<시험지>` (가게별) | 시험지 목록(최근 2,000장)과 한 장(이름=채점 회차, 학생 또는 반 공통, 묶음, 비율, 진도, 문항 = 문제·몫·난이도·고른 이유) | 지울 때까지 / 2,000장 넘으면 오래된 것부터 |
| `learn:v1:reveal` (가게별) | 힌트·해설 공개 설정(힌트: 바로·한 번 틀린 뒤·강사 허용, 답 기회 1·2번, 해설 다 푼 뒤·안 보임, 해설 숫자 가리기) | 지울 때까지 |
| `learn:v1:tok:<열쇠>` · `learn:v1:login:<IP 해시>:<시>` (가게별) | 학생 로그인 열쇠(학생·입장 코드 — 코드를 바꾸면 못 씀), 입장 코드 시도 수(한 시간 20번) | 180일 / 2시간 |
| `learn:v1:p:<학생>:<시험지>` · `learn:v1:practice:<학생>:<날>` (가게별) | 학생 풀기 진행(문제마다 연 힌트·낸 답·끝남), 스스로 만든 연습 수(하루 3장) | 180일 / 2일 |
| `learn:v1:snap:<id>` · `learn:v1:snaps` · `learn:v1:snapday:<학생\|all>:<날>` (가게별) | 📷 사진 질문(사진 data URL·AI가 읽은 문제·힌트·풀이·정답·학생 질문·강사 답장), 목록(최근 300개, 사진 없이), 하루 찍은 수(학생 5장·가게 150장). 학생을 지우면 같이 지움 | 30일 / 지울 때까지 / 2일 |
| `learn:v1:books` · `learn:v1:bp:<교재>:<학생>` (가게별) | 📘 교재(이름·쓰는 반·묶음 번호 범위·개념·정답표 — 교재 글·그림은 저장 안 함), 학생 회독 기록(회독마다 번호별 맞음·틀림·넣은 답, ★다시 볼). 교재·학생을 지우면 같이 지움 | 지울 때까지 |
| `t:s-<해시>:…` · `solo:v1:day:<서비스>:<동작>:<공간\|all>:<날>` | 혼자 쓰기 서비스(`src/services.ts`)의 계정 × 서비스 개인 공간(모듈 키 그대로, 공간 id = sha256(서비스:계정) 앞 24자), AI 동작 하루 수(사람별·서비스 전체). 계정을 지우면 공간째 지움(`hooks.onAccountDelete`) | 지울 때까지 / 2일 |
| `learn:v1:asks` · `learn:v1:askday:<학생>:<날>` (가게별) | 학생 질문(문제 또는 해설 단계 주석·상태·강사 답, 최근 3,000개, 학생을 지우면 같이 지움), 하루 질문 수(20개) | 지울 때까지 / 2일 |
| `learn:v1:share:<열쇠>` · `learn:v1:shareOf:<학생>` (가게별) | 학부모 리포트 링크 → 학생, 학생의 지금 링크(새로 만들거나 끊으면 옛 링크는 안 열림, 학생을 지우면 같이 지움) | 180일 |
| `record:v1:events` · `record:v1:standards` (가게별) | 기록 종목(이름·단위·좋은 방향·소수 자리, 순서 그대로), 기준표(종목별 "값 → 점수" 줄, 좋은 쪽부터) | 지울 때까지 |
| `record:v1:m:<학생>` (가게별) | 기록(종목·회차·값·시각, 최근 3,000개, 같은 종목·회차는 바꿔 씀) | 학생을 지울 때까지 |
| `record:v1:targets` · `record:v1:notes` (가게별) | 학생별 목표 기준표, 코치 한 줄(학부모 리포트에 보임) | 학생을 지울 때까지 |
| `record:v1:share:<열쇠>` · `record:v1:shareOf:<학생>` (가게별) | 기록 학부모 리포트 링크 | 180일 |
| `usage:v1:<가게>:<YYYY-MM>` | 가게별 달마다 사용량(해시: `dm`·`group`·`meet`·`apply`·`post`·`like`·`match`·`report`), 한국 시간 기준 | 400일 |
| `tenant:v1:billing:<가게>` | 월 요금·상태(`none`·`active`·`past_due`·`canceled`)·빌링키·다음 결제일·최근 결제 12건 | 지울 때까지 |
| `push:v1:subs:<계정>` (가게별) | 알림 받는 기기(웹 푸시 구독: 주소·키, 최근 5대). 보내다가 끊긴(404·410) 구독은 지움 | 계정 삭제까지 |
| `push:v1:log` · `push:v1:day:<YYYYMMDD>` (가게별) | 관리자가 직접 보낸 알림(최근 30개), 하루 보낸 횟수(한국 날짜, 20번) | 400일 / 2일 |
| `book:v1:products` · `book:v1:slots` · `book:v1:settings` (가게별) | 이용권 종류(횟수권 N회·D일 / 기간권 D일, 가격 표시), 주간 시간표(요일·시작·길이·정원·강사·켜짐), 취소 마감 시간·예약 받는 날·대기 | 지울 때까지 |
| `book:v1:passes:<계정>` · `book:v1:holders` (가게별) | 회원 이용권(최근 30개: 남은 횟수·시작·끝·발급한 사람·메모), 이용권을 받은 계정(점수 = 마지막 발급) | 계정 삭제까지 |
| `book:v1:s:<시간표>.<YYYYMMDD>` · `book:v1:mine:<계정>` (가게별) | 회차 예약(계정·시각·쓴 이용권·출석 시각)·대기(순서대로), 내가 예약·대기한 회차(점수 = 시작) | 회차 뒤 120일 / 계정 삭제까지 |
| `book:v1:visits:<YYYYMM>` · `book:v1:in:<계정>:<날>` · `book:v1:desk` · `book:v1:lock` (가게별) | 출석 기록(계정·시각·회차 또는 자유 이용·이용권·QR/직접), 그날 출석했는지, 매장 출석 QR 키, 예약·취소·출석을 하나씩 처리하는 잠금 | 400일 / 2일 / 바꿀 때까지 / 5초 |
| `role:v1:staff` (가게별) | 직원 역할 `{id, role: manager \| staff, at, by}` 최대 100명(관리자는 가게 설정 `owners`) | 지울 때까지 |
| `pay:v1:i:<청구>` · `pay:v1:all` · `pay:v1:mine:<계정>` · `pay:v1:lock:<청구>` (가게별) | 청구서(받는 사람·항목·금액·상태 open/paid/canceled/refunded·기한·이용권 종류·발급한 이용권·결제 시도 paymentId 10개·결제 시각·카드), 전체·내 청구 목록(점수 = 만든 시각), 결제 확인·환불 잠금 | 지울 때까지 / 10초 |
| `paykeys:v1:<가게>` | 회원 결제용 가게 PG 키(상점 아이디·채널 키·**암호화한** API 비밀 키) — 운영자만 | 지울 때까지 |
| `tban:v1:<계정>` (가게별) | 가게 관리자가 그 가게에서만 정지 `{at, until, note}` | 정지 끝까지 |

**운영자 화면 `/ops`**(키 `OPS_KEY`): 가게 만들기·고치기·멈추기, 모듈 켜기, 관리자 지정(아이디·이메일·계정 id), 가게별 회원·신고, 서비스 전체 정지.
**가게 관리자 화면 `/admin?t=<가게>`**(그 가게 `owners`로 로그인): 학습(학습 모듈이 켜진 가게), 가게 꾸미기(이름·문구·색, 홈 화면 아이콘, 설치 주소 복사), 회원·가게 안 정지, 알림 보내기, 신고 보기. 모듈은 요금과 묶여 운영자만 바꿈.
**알림(웹 푸시)**(`core/server/webPush.ts`·`pushStore.ts`, 의존성 없음): 내 정보 화면 "알림 켜기" → 브라우저 허락 → 기기 구독을 그 가게·계정에 저장(`/api/push`). 아이폰·아이패드는 홈 화면에 추가한 앱에서만 되므로 Safari에서는 "설치 안내"(`/install`)로 보냄. 앱(Capacitor) 안·서버 키가 없으면 줄을 숨김. 보내는 때: 동호회 공지(회원 전체), 가입 신청(관리자), 가입 승인(그 사람), 모임 참가 신청(방장), 모임 참가 확정(그 사람), 가게 관리자 "알림" 탭에서 직접(이 가게를 쓴 사람 최근 2,000명, 하루 20번). 앱 사건 알림은 응답 뒤(`after`) 보내서 실패해도 원래 동작은 그대로(`src/lib/server/notify.ts`). 누르면 그 가게 앱이 열림(`public/sw.js`). 로그아웃하면 그 기기 구독을 끊음. 푸시 주소는 브라우저 회사 서버(FCM·모질라·WNS·애플)만 받음.
**예약·이용권·출석 모듈(`book`, 헬스장·PT·필라테스·클래스)**: 회원 "예약" 탭 — 내 이용권(남은 횟수·끝 날짜), 내 예약, 날짜 → 그날 수업(남은 자리, 예약 / 자리 없으면 대기 / 취소). 예약하면 횟수권 1회 차감(기간권은 그대로), 취소 마감(기본 시작 3시간 전) 전에 취소하면 돌려받고 그 뒤면 묻고 안 돌려줌, 노쇼는 그대로. 빈자리가 나면 대기 앞 사람부터 쓸 수 있는 이용권으로 자동 예약 + 알림. 예약은 오늘부터 정한 날 수(기본 7일)까지. 출석: 매장에 붙인 QR(`/checkin?t=<가게>&k=<키>`)을 휴대폰 카메라로 → 지금(시작 1시간 전~끝) 내 예약 수업이면 그 수업 출석, 아니면 자유 이용으로 1회 차감(기간권은 그대로), 하루 한 번. 로그인 전에 찍으면 로그인·시작 화면 뒤 30분 안에 다시 출석 화면으로. 가게 관리자 "예약" 탭: 오늘(날짜 넘기기, 수업별 예약·대기 명단, 출석 표시, 관리자 취소 = 늘 1회 돌려줌 + 알림, 그날 출석 기록), 회원 이용권(이름 찾기, 발급 → 알림, 남은 횟수·끝 날짜 고치기, 지우기), 시간표(요일·시작·길이·정원·강사, 켜기/끄기 — 앞으로 예약이 있으면 못 지움), 이용권 종류(판매 중/꺼짐), 출석 QR(인쇄·주소 복사·QR 바꾸기 = 옛 QR 무효), 설정. 결제는 이 모듈이 하지 않음(이용권은 관리자가 발급). 예약·취소·출석은 가게 단위 잠금으로 하나씩 처리해 마지막 자리가 겹쳐 빠지지 않음. 규칙 `src/lib/book/rules.ts`, 저장 `src/lib/server/bookStore.ts`.
**역할·권한**(`core/server/staffStore.ts` 누가 무슨 역할, `src/lib/roles.ts` 무엇을 할 수 있는지): 관리자(가게 `owners`, 운영자가 정함) · 매니저 · 강사·코치. 관리자가 `/admin` "직원" 탭에서 아이디·이메일로 매니저·강사를 정함. 매니저 = 직원 정하기·결제·가게 꾸미기 빼고 전부(회원 정지·신고·사용량·알림·학습·기록·예약 관리), 동호회 운영진(공지·가입 승인)도 됨. 강사·코치 = 학습·기록 전부, 예약은 오늘 명단·출석 표시·회원 이용권 보기·출석 QR 보기, 회원 목록 보기(정지 못 함). 관리자 화면은 역할에 맞는 탭만 보이고, 서버도 동작마다 막음(403 `NOT_ALLOWED`). 지점 구분은 아직 없음(지점마다 가게).
**회원 결제 모듈(`pay`)**(`core/server/memberPay.ts` PG 키·포트원 확인·환불, `src/lib/server/payStore.ts` 청구): 회원이 **가게 명의 PG**로 가게에 돈을 냄(사장님 월 요금의 운영자 PG와 따로). 가게 관리자·매니저 "청구" 탭 — 합계(결제 전·미납·이번 달 결제), 청구 만들기(고른 사람 또는 회원 전체 = 이 가게 앱을 쓴 사람, 관리자·직원 빼고 / 이용권 종류를 고르면 결제될 때 이용권 자동 발급 / 항목·금액·기한), 목록(결제 전·미납·결제됨·전체, 다시 알림·링크 복사·결제 확인·취소·전액 환불). 청구하면 그 사람에게 알림(누르면 `/pay`). 회원 `/pay?t=<가게>&i=<청구>`(내 정보 "결제", 예약 탭 "이용권 사기"에서도) — 결제 전 청구(기한 지나면 빨갛게), 판매 중인 이용권 직접 사기, 지난 내역. 결제: 서버가 결제 시도마다 paymentId를 만들고 → 포트원 결제 창 → **서버가 포트원에서 그 결제를 직접 읽어** PAID·금액·KRW가 청구와 같을 때만 결제됨(화면이 보낸 값은 안 믿음) → 이용권 발급. 모바일은 결제 뒤 돌아온 주소에서 확인, 창을 닫아 버렸으면 "결제 확인"으로 최근 시도를 다시 확인. 환불은 포트원 전액 취소 + 안 쓴 이용권은 지움(쓴 것은 관리자가 고침). **PG 키**: 운영자 화면 가게 "돈" 칸에 상점 아이디·채널 키·API 비밀 키(비밀 키는 `PAY_KEYS_SECRET`으로 AES-256-GCM 암호화, 다시 안 보여 줌). 없으면 환경 변수 `PAY_PORTONE_API_SECRET`·`NEXT_PUBLIC_PAY_PORTONE_STORE_ID`·`NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY`(납품형) — 여러 가게가 같이 쓰는 서버에서는 기본 가게(main)만, `PAY_ENV_ALL_TENANTS=1`이면 전부. 키가 없으면 "결제 준비 중". 채널을 테스트 채널로 두면 돈이 안 나감. `/pay`는 웹 전용(앱에서는 브라우저로). 포트원 웹훅은 아직 없음(돌아온 주소·"결제 확인"으로 맞춤).
두 화면은 웹 전용 — 앱(APK)에는 싣지 않음(`scripts/build-capacitor.mjs`).

**동호회 모듈(`club`)**: 가게 하나 = 동호회 하나. 홈 탭에 가입(바로 가입/승인제), 공지(관리자), 게시판, 회원 목록·내보내기, 관리자에게 가입 신청 수락. 일정은 모임 모듈(`meet`)을 같이 켜서 씀. 동호회가 켜진 가게는 홈 탭 제목이 가게 이름, 모임 탭 이름이 "일정".
**학습 모듈(`learn`, 학원)**: 관리자 화면 "학습" 탭 — ① 문제은행: 단원 → 개념 → 문제(난이도 기본·중간·심화, 정답, 보기, 힌트 3단계, 해설 단계, 출처). 문제가 남은 단원·개념은 지우지 않음. ② 가져오기: 엑셀에서 복사해 붙여넣기(탭) 또는 CSV 파일, 머리줄 이름으로 칸을 찾음(`단원·개념·난이도·문제·정답·보기·힌트1~3·해설·출처·그래프`, 보기·해설은 `|`로 나눔). 미리 보기 → 넣기, 오류 줄은 줄 번호와 함께 건너뜀, 없는 단원·개념은 새로 만듦. "양식 받기"로 CSV 양식. ③ 반·학생: 명단 붙여넣기(`이름` 또는 `이름, 반`, 없는 반은 만듦), 학생마다 6자리 입장 코드(헷갈리는 글자 뺌, 바꾸면 옛 코드는 바로 못 씀), 코드 목록 복사. ④ 반(처음 화면): 반 카드(학생 수·채점한 학생·반 평균·가장 낮은 개념, 반 없는 학생 묶음 포함) → 반을 누르면 학생 프로필 카드(평균 숙달도·첫 회차 대비 변화·가장 낮은 개념·마지막 회차·입장 코드), "표"로 학생 × 개념 숙달도 표(부족할수록 강조색 진함, 개념별 반 평균) → 학생을 누르면 리포트(문장 한 줄, 풀이 수·정답률, 회차별 평균 추이, 개념 × 회차 숙달도, 70 미만 약점과 반 평균)와 회차별 채점 기록(칸을 누르면 그 자리에서 O ↔ X). 반 화면의 "채점하기": 개념·회차(비우면 오늘 날짜)를 고르면 그 반 학생 × 문제 표, 칸을 눌러 O → X → 비움, 바뀐 칸만 저장(같은 회차·문제는 바꿔 씀). 학습 모듈이 켜진 가게는 관리자 화면이 "학습" 탭부터 열리고 화면이 넓어짐(PC). ⑤ 시험지(자동 조합): 반 화면 "시험지 만들기"(학생마다 각자 / 반 공통 한 장), 학생 화면 "맞춤 시험지". 유형(보충형 50·20·20·10 / 내신 대비형 25·15·50·10 / 상위권형 20·10·40·30, 취약·복습·진도·도전 %) 또는 직접 비율, 문항 수(3~40), 이번 진도 개념. 취약 = 숙달도 70 미만 개념을 부족한 만큼 더, 복습 = 익힌 개념을 오래 안 본 것부터, 도전 = 강한 개념의 심화. 난이도는 숙달도로(45 미만 기본·70 미만 중간·그 위 심화), 14일 안에 푼 문제는 되도록 빼고, 모자란 몫은 다른 몫으로(`src/lib/learn/compose.ts`, 같은 시드면 같은 시험지). 시험지 보기: 문항마다 몫·난이도·고른 이유·정답, 그 자리 채점(O/X → 회차 = 시험지 이름으로 풀이 기록에). 인쇄: `/learn/print?t=<가게>&ids=…` 또는 `&batch=<묶음>`(반 전체 한 번에), `&answers=1`이면 정답·해설 쪽 추가, A4·학생마다 쪽 나눔, 브라우저 인쇄로 PDF 저장. 숙달도 = 그 개념 최근 풀이 20개를 새것일수록 무겁게(0.8배씩) 평균, 맞음은 힌트를 덜 볼수록 높게(없음 1 · 1단계 0.85 · 2단계 0.7 · 3단계 0.55 · 해설 0.3), 틀림 0(`src/lib/learn/diagnose.ts`). ⑥ 풀이(공개 설정): 학생 화면 주소 복사, 힌트(바로 / 한 번 틀린 뒤 / 강사 허용 — 시험지 화면 "힌트 허용" 칩), 답 기회 1·2번, 해설(다 푼 뒤 단계별 / 안 보임), 해설 숫자 가리기. ⑦ 학생 화면 `/learn?t=<가게>`: 계정 없이 6자리 입장 코드(열쇠는 그 기기 브라우저에만), 내 시험지 + 반 공통(진행 막대), "맞춤 연습"(보충형 10문제, 하루 3장), 한 문제씩: 객관식 보기 또는 답 칸, 힌트 단계 열기, 틀리면 남은 기회, 다 풀면 정답·내 답·해설 한 단계씩(숫자는 눌러야 보임). 정답·힌트·해설은 연 만큼만 서버가 보냄. 다 푼 문제는 시험지 이름을 회차로 풀이 기록에 들어감(힌트 값 = 본 힌트 수 + 다시 풀어 맞혔으면 1, 걸린 시간 포함) — 관리자 화면 리포트·채점 기록에 그대로. ⑧ 학부모 리포트: 학생 화면 "학부모 리포트"에서 링크 만들기·복사·새 링크·끊기 → `/learn/report?t=<가게>&k=<열쇠>`(로그인 없음): 문장 리포트, 회차 추이, 보충할 개념(반 평균), 개념별 숙달도, 회차별 맞힌 수. 문제 본문·답은 없음. **그래프**: 문제마다 글로 적은 그림 설명(줄마다 하나 — `범위 x -1~5, y -4~4` · `곡선 y = x² - 4x + 1` · `직선 y = -x + 1 : 이름`(": "만 쓰면 이름 없음) · `곡선 … [0~3]`(구간만) · `점 A(0, 1) B(3, -2)` · `선분 A B` · `점선 P → x축`·`점선 A B`·`점선 y = …` · `다각형 A B C` · `원 (0, 0) 2` · `색칠 0~3`(처음 두 그래프 사이, `1 3`처럼 번호 또는 `x축`) · `색칠 다각형 A B C` · `글자 (2, 3) S` · `눈금 없음`)을 좌표평면 SVG로 그림(`src/lib/learn/graph.ts` — 식은 자체 파서, eval 없음, 원이 없으면 세로가 길 때 y만 줄임 / `components/learn/GraphView.tsx` — 글자색만 써서 인쇄는 검정). 문제은행·문제 고치기(미리 보기, 못 읽는 줄 번호)·시험지 보기·학생 화면·인쇄에 같은 그림. 못 읽는 줄이 있으면 저장 안 됨(`BAD_GRAPH`). 그림 파일은 저장하지 않음(문제의 `graph` 글만). **그래프 도구**(`components/learn/GraphTool.tsx`, 계산 `src/lib/learn/graphTool.ts`): 끌어서 이동·두 손가락/휠/＋－ 확대(0.5~200 폭), 점(격자 반 칸 맞춤), 잇기(두 점 → 기울기·식, 시작 그림의 점에 붙음), 식 입력해 그리기(6개까지), 찾기(교점·꼭짓점·x절편, 수치로 찾아 분수로 표시), ↺ 처음으로. 학생이 그린 것은 강조색, 저장하지 않음. 학생 화면은 그래프가 있는 문제에서 이 도구로 보이고, 강사가 `눈금 없음`으로 둔 그래프는 다 풀기 전까지 좌표·기울기·찾기를 숨김. 관리자 '학습 → 그래프' 탭과 `/learn/graph`(수업 화면용, 로그인 없음). **📷 사진 질문**(`src/lib/learn/snap.ts` 지시·응답 읽기, `server/learnAi.ts` Anthropic 호출(fetch, 의존성 없음), `server/learnSnap.ts` 저장): 학생 화면 "📷 모르는 문제 찍기 n/5" — 종이로 풀다 막힌 문제만 찍음(화면에서 긴 변 1600px JPEG로 줄여 보냄) → AI가 문제 글(수식은 평문)·좌표 그래프(그래프 줄 형식, 못 읽으면 버림)·개념(그 학원 문제은행 개념 중에서)·난이도·정답 없는 힌트 3단계·풀이·정답을 읽음 → 학생은 사진·읽은 문제·그래프 도구·힌트 한 단계씩, "선생님께 질문"(정답·풀이는 학생에게 안 감). 못 읽은 사진은 하루 수에 안 셈. 관리자 '학습 → 📷 질문' 탭: 반별, 질문 먼저, 개념별 수, 사진·읽은 문제·힌트·풀이·정답, 답장 / 수업에서 다룸 / 문제은행에 넣기(개념 골라 문제 고치기 칸에 채워 줌). 문제은행 개념 화면 "📷 사진으로": 강사가 수업 문제를 찍으면 같은 인식으로 문제 고치기 칸을 채움(저장 전 확인). 사진은 그 질문에만 쓰고 30일 뒤 지워짐, 공용 문제은행에는 강사가 넣을 때만 글로. 키가 없으면 버튼이 숨음. 로컬 장면 캡처는 `scripts/fake-anthropic.py`(가짜 AI)·`scripts/learn-demo-photos.py`(직접 만든 가상 문제 사진). **📘 교재 회독**(`src/lib/learn/book.ts` 순수 규칙, `server/learnBook.ts` 저장): 학원이 쓰는 종이 교재를 번호로만 등록 — 관리자 '학습 → 📘 교재': 이름, 쓰는 반, 묶음(줄마다 `이차방정식 1~48`, 단원마다 1번부터여도 됨, 개념을 이으면 진단에 반영), 정답표(묶음마다 `1 ③` 한 줄씩, 비우면 학생이 직접 맞음·틀림). "📷 정답 사진": 교재 뒤 빠른 정답 쪽을 찍으면 AI가 묶음별 번호·답을 읽어 정답표에 합침(맞는 묶음이 없으면 묶음까지 만듦, 저장은 확인 뒤, 사진 질문과 같은 가게 하루 150장 한도). "회독 보기": 반 학생마다 회독·진행·맞음 %·다시 볼 수(누르면 묶음별 번호 목록·복사), 반에서 많이 틀린 번호(목록 복사 = 번호로 만든 오답 목록). 학생 화면: 홈에 내 반 교재(회독·진행·★ 수) → 번호 칸(맞음 강조색·틀림 줄긋기·★) → 번호를 누르면 답 넣기(정답표가 있으면 저절로 채점하고 정답 보여 줌) 또는 맞음/틀림, ☆ 다시 볼, 잘못 누르면 지우기. "n회독 시작": 지난 회독에서 틀린 것과 ★만(없으면 전부, 9회독까지). 개념이 이어진 묶음의 채점은 풀이 기록(문제 `bk:<교재>:<묶음>:<번호>`, 회차 "<교재> n회독")에 들어가 숙달도·리포트·맞춤 시험지에 반영(채점 기록 표에는 안 나옴). **혼자 쓰기 서비스**(모듈 → 서비스, `docs/CORE.md` "혼자 쓰기"): 📘 교재 회독을 학원 없이 수험생이 쓰는 웹앱 `exam-book`(이름 "회독노트"는 임시) — 로그인(코어 계정) → 내 교재(+ 교재: 이름·묶음·정답표, 📷 정답 사진은 사람당 하루 3장·서비스 전체 300장) → 같은 번호 칸·회독 화면 → 다시 볼 목록 복사, 계정 지우기. 가게 서버에서는 `/solo/exam-book`, 따로 낼 때는 Vercel 프로젝트를 하나 더 만들어 `NEXT_PUBLIC_SERVICE=exam-book`(그 배포의 `/`가 서비스 화면, 다른 서비스 요청은 막음). API `/api/solo`(`{ service, action, … }`, 로그인 필요). ⑨ 질문·피드백: 학생이 문제 아래 "질문 남기기"(문제 또는 연 해설 단계를 골라 한 줄, 하루 20개) → 관리자 반 화면 "질문"에 문제별로 모임(같은 문제를 묻는 학생 수, 해설 단계 표시, 반 카드에 처리 전 질문 수) → 묶음째 "수업에서 다룸"(수업 메모) 또는 "답장"(글 필수), 되돌리기 → 학생 화면 문제 옆에 상태와 메모. 학생·학부모 화면도 가게 색·이름. 판매용 가상 데이터: `scripts/learn-demo-seed.py`(고1 수학 이차방정식·이차함수 문제 45개 — 그래프 문제 10개·학생 11명·가상 교재 1권과 학생 회독·`FAKE_AI`가 있으면 사진 질문 3개·지난 회차 4번·시험지·질문·학부모 링크, 끝에 입장 코드 등을 JSON으로), 장면 스크린샷: `scripts/learn-demo-shots.py`(순서는 파일 머리 주석). 규칙은 `src/lib/learn/rules.ts`·`solve.ts`(공개 규칙), 저장은 `src/lib/server/learnStore.ts`·`learnPlay.ts`(학생 풀기·링크).
**기록 모듈(`record`, 체대입시·유소년 스포츠·태권도)**: 관리자 화면 "기록" 탭(기록 모듈이 켜진 가게는 이 탭부터, PC에서 넓게) — ① 반(처음 화면): 반 카드(학생 수·기록 있는 학생·마지막 회차·종목별 반 평균) → 학생 카드(목표 기준표 점수·가장 많이 좋아진 종목·마지막 회차), "표"로 학생 × 종목 최근 값(반 평균보다 좋으면 강조색)과 평균 줄 → 학생: 문장 한 줄, 목표 점수(종목별 점수 막대, 다음 점수 줄까지 남은 값, 집중 종목 2개 = 잃은 점수가 크고 다음 줄에 가까운 것), 종목별 추이(좋은 방향이 위 — 작을수록 좋은 종목은 축을 뒤집음, 반 평균·목표 점선), 목표 고르기, 코치 한 줄, 학부모 링크(`/record/report?t=<가게>&k=<열쇠>`, 로그인 없음, 다른 학생 이름·기준표 원본은 안 보냄), 회차별 기록 표. ② 기록 입력: 반 × 종목 표에 회차(비우면 오늘 "11/15", 최근 회차 칩)를 골라 숫자 입력, 바꾼 칸만 저장(빈칸 = 지우기, 숫자가 아니면 하나도 저장 안 함). ③ 종목·기준표: 종목(단위·클수록/작을수록 좋음·소수 자리, 순서·지우기 — 지워도 기록은 남음), 기준표(이름 + 종목마다 "값 점수" 줄). ④ 명단: 학습 모듈과 같은 반·학생 명단(`learn:v1:classes`·`students`, 입장 코드는 안 보임). 학생을 지우면(학습·기록 어느 쪽에서든) 기록·목표·메모·링크도 같이 지움. 규칙은 `src/lib/record/rules.ts`, 저장은 `src/lib/server/recordStore.ts`. 업종 템플릿 "체대입시·유소년 스포츠"(`sports`: 동호회 공지 + 기록).
데이팅이 꺼진 가게(동호회·모임만)에서는 프로필에 "만나고 싶은 사람"·추천 보이기·본인인증 줄을 숨깁니다(성별·태어난 해·지역은 모임 자리·목록에 써서 남김).

**업종 템플릿**(`src/lib/templates.ts`): 동호회·러닝 크루·스터디·학원(동호회 공지 + 학습)·체대입시·유소년 스포츠(동호회 공지 + 기록)·헬스장·PT(동호회 공지 + 예약, 바로 가입)·지역 번개·소개팅. `/ops`에서 새 가게를 만들 때 고르면 모듈·이름·설명·문구·색·설정이 채워짐(직접 적은 칸이 우선).

**가게 안 프로필**: 데이팅 프로필(성별·지역·사진)도 가게마다 따로입니다 — 같은 계정이라도 가게에 처음 들어오면 프로필부터 만듭니다(가게끼리 사진·나이가 새지 않게).

**처음부터 끝까지 확인**: `scripts/e2e-tenant.py`(로컬 서버) — 가게 만들기부터 모임·단체방·신고·정지·사용량·결제 화면 값까지.

**체대입시 장면 스크린샷**(판매 사이트 `/demo/sports`용, 로컬 서버 전용): `scripts/sports-demo-seed.py`가 가상 학원 `sports-shots`(종목 6개, 입시 A반 12명·B반 8명, 매주 토요일 8회차, **가상** 기준표 3개 — 실제 대학 배점표 아님, 목표·코치 한 줄·학부모 링크)를 만들고 `scripts/sports-demo-shots.py`가 장면을 찍습니다. 회차 시각은 `scripts/demo-clock.cjs`로 서버 시계를 과거로 옮겨서(시계를 옮긴 뒤엔 다시 로그인). 순서는 두 파일 머리 주석.

**판매용 데모 가게**: `BASE=<배포 주소> OPS_KEY=<운영자 키> python3 scripts/demo-seed.py` — `demo-club`(동호회 "마포 클라이밍 클럽": 바로 가입·공지·게시글·일정 2개)과 `demo-date`(소개팅 "오늘의 인연": 추천에 나올 데모 회원 8명)를 채웁니다. 체험 주소는 `<배포 주소>/?t=demo-club`·`/?t=demo-date`, 방문자는 직접 가입해서 씁니다. 다시 돌려도 됨(있는 건 두고 지난 일정만 새로 — 일정은 7일 안이라 **주 1회** 돌림). 먼저 운영자 키를 확인하고 틀리면 아무것도 만들지 않음. 데모 계정은 `demo_<4자>_`로 시작하고 4자·비밀번호는 `OPS_KEY`에서 만들어짐(키를 바꾸면 새 묶음). 동호회 관리자(`demo_<4자>_owner`) 로그인은 끝에 찍힘. 데모 소개팅에서 추천을 보려면 `ADULT_VERIFY_REQUIRED`가 꺼져 있어야 함.

**헬스장 장면 스크린샷**(판매 사이트 `software-market` `/demo/gym`용, 로컬 서버 전용): `scripts/fake-portone.py`(가짜 포트원, 결제됨 장면용) + 시계 옮기기 서버 → `scripts/gym-demo-seed.py`(가상 헬스장 `gym-shots` "모아 피트니스": 이용권 4종·시간표 6개·관리자/매니저/코치·회원 24명, 가장 최근 평일 하루의 예약·QR 출석·코치 출석 표시를 그날 시계로, 앞으로 수업 예약(정원 찬 수업 대기), 청구 결제됨·결제 전·기한 지남) → `scripts/gym-demo-shots.py`(장면 `book-*`·`checkin-*`·`pay-*`·`manage-*`). 예약·결제·역할 모듈이 다 들어간 코드로 찍는다. 순서는 파일 머리 주석.
**동호회 장면 스크린샷**(판매 사이트 `software-market` `/demo/club`용, 로컬 서버 전용): `scripts/club-demo-seed.py`가 가상 동호회 `club-shots`(승인제, 운영진 2·회원 18·가입 신청 3·방문자 1, 공지 2·게시글 8, 다가오는 정모 3개와 단체방 대화)를 만들고 `scripts/club-demo-shots.py`가 장면(`join-*`·`meet-*`·`board-*`·`admin-*`)을 찍습니다. 글·채팅 시각이 모두 "방금"이 되지 않게 서버를 `NODE_OPTIONS="--require ./scripts/demo-clock.cjs"`·`DEMO_CLOCK_FILE`로 띄우고, 스크립트가 글마다 서버 시계를 과거로 옮겨 놓고 씁니다(배포 서버에서는 쓰지 않음). 순서는 두 파일 머리 주석.

**사장님 월 요금**(`core/server/billing.ts`, 포트원 V2 빌링키): 운영자가 가게 월 요금을 정함 → 가게 관리자가 `/admin` "결제"에서 카드 등록 → 서버가 포트원에서 빌링키를 확인하고 바로 첫 달 결제 → 매일 크론(`/api/billing/cron`)이 결제일이 된 가게를 결제. 실패하면 다음 날 다시(최대 3번), 그 뒤엔 `past_due`로 두고 운영자가 판단(가게를 자동으로 멈추지 않음). 해지하면 포트원 빌링키도 지움. **결제 채널을 테스트 채널로 두면 돈이 나가지 않음.**

### API

모두 `POST {action, ...}`, 헤더 `x-auth-token`(로그인 토큰), 가게가 있으면 `x-tenant`.

| 경로 | action |
|---|---|
| `/api/dating` | `me` · `save` · `photoAdd` · `photoRemove` · `photoOrder` · `discover` · `like` · `pass` · `likedMe` · `matches` · `unmatch` |
| `/api/meet` | `list` · `mine` · `get` · `create` · `apply` · `cancel` · `leave` · `approve` · `reject` · `kick` · `close` · `chat` · `send` |
| `/api/dm` | `inbox` · `open` · `poll` · `send` · `unsend` · `hide` |
| `/api/social` | `blocked` · `block` · `unblock` · `report` |
| `/api/verify` | `status` · `verify` |
| `/api/book` | 회원: `home` · `book` · `cancel` · `checkin` · `visits` / 가게 관리자: `board` · `slots` · `slot.save/remove` · `products` · `product.save/remove` · `people` · `passes` · `pass.issue/adjust/remove` · `attend` · `kick` · `settings`/`settings.save` · `desk`/`desk.rotate` · `visits.all` (예약 모듈) |
| `/api/pay` | 회원: `home` · `buy` · `start` · `confirm` · `cancel` / 관리자·매니저: `list` · `create` · `cancel.any` · `refund` · `remind` · `check` (회원 결제 모듈) |
| `/api/push` | `key`(로그인 없이) · `subscribe` · `unsubscribe` · `status` (알림 받기) |
| `/api/account/*` | 원본과 같음 |
| `GET /api/dating/photo?u=<계정>&v=<버전>` | 사진 파일 |
| `/api/club` | `home` · `join` · `leave` · `post` · `remove` · `members` · `approve` · `reject` · `kick` · `mode` (동호회 모듈) |
| `/api/learn` | 가게 관리자만(학습 모듈): `outline` · `unit.add/rename/move/remove` · `concept.add/rename/remove` · `problems` · `problem.save/remove` · `import`(`dryRun` 기본 참) · `class.add/remove` · `students.add` · `student.update/code/remove` · `grade.sheet` · `grade.save` · `report.student`(채점 기록 포함) · `report.class`(학생 카드 요약 포함) · `classes`(반 카드) · `sheet.make` · `sheets` · `sheet.get`(가게 이름 포함) · `sheet.remove` · `sheet.hints` · `reveal`/`reveal.save` · `share.get/make/remove` · `asks` · `asks.settle` |
| `/api/learn/student` | 로그인 없음, 입장 코드(학습 모듈): `academy` · `login`(한 시간 20번) · `home` · `sheet` · `hint` · `answer` · `practice`(하루 3장) · `ask`(하루 20개) · `logout` — 로그인 뒤 `key` |
| `/api/learn/share` | 로그인 없음, 링크 열쇠: `report` |
| `/api/record` | 가게 관리자만(기록 모듈): `outline` · `event.save/move/remove` · `standard.save/remove` · `class.add/remove` · `students.add` · `student.update/code/remove`(명단은 학습과 같은 것) · `entry.sheet` · `entry.save` · `classes` · `class` · `student` · `target.set` · `note.set` · `share.get/make/remove` |
| `/api/record/share` | 로그인 없음, 링크 열쇠: `report` |
| `/api/admin` | `me`(내 역할 포함) · `staff` · `staff.set` · `staff.remove` · `brand` · `icon` · `members` · `push` · `push.send` · `reports` · `suspend` · `unsuspend` · `usage` · `billing` · `card` · `cancel` (그 가게 관리자) |
| `/api/ops` | `payKeys` · `payKeys.save` · `payKeys.remove`(회원 결제 가게 PG 키) · `modules` · `tenants` · `create` · `update` · `reports` · `members` · `find` · `ban` · `unban` · `price` · `usage` (헤더 `x-ops-key`) |
| `GET /api/billing/cron` | 결제일이 된 가게 결제(Vercel 크론, `CRON_SECRET`) |
| `GET /api/tenant` | 지금 가게의 화면 설정(이름·설명·첫 화면 문구·색·켠 모듈·아이콘 버전), 로그인 없이 |
| `GET /api/tenant/manifest` | 홈 화면 설치 설정(웹 앱 manifest: 가게 이름·색·시작 주소 `/?t=<가게>`·아이콘), 로그인 없이 |
| `GET /api/tenant/icon?s=192\|512\|180` | 가게 아이콘 — 올린 것, 없으면 가게 색 바탕 + 영문 첫 글자(한글 이름이면 동그라미) |

자세한 요청·응답은 각 `route.ts` 머리 주석에 있습니다.

## 실행

```bash
npm install
cp .env.example .env.local   # 개발이면 비워 둬도 됨(메모리 저장, 아이디·비밀번호 로그인)
npm run dev                  # http://localhost:3000
```

```bash
npm test          # 단위 테스트 173개
npm run typecheck
npm run lint
npm run build     # 웹·API (Vercel이 쓰는 빌드)
```

개발 서버는 KV 없이 메모리에 저장하므로 재시작하면 데이터가 사라집니다. 추천 화면을 보려면 계정이 둘 이상(서로 조건이 맞게) 있어야 합니다.

## 배포 (Vercel)

1. Vercel에서 이 레포를 가져옵니다(빌드 명령 `npm run build` 그대로).
2. Upstash Redis를 연결합니다(Vercel Marketplace → Upstash → `KV_REST_API_URL`·`KV_REST_API_TOKEN`이 자동으로 들어감).
3. 서버 지역은 `vercel.json`에서 도쿄(`hnd1`) — Redis(`dating-redis`)도 도쿄라 둘이 가깝다.
4. 환경 변수를 넣습니다.

| 변수 | 필요 | 설명 |
|---|---|---|
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | 필수 | 저장소 |
| `AUTH_SECRET` | 권장 | 로그인 토큰 서명 키(긴 임의 문자열). 없으면 KV 토큰에서 만듦 |
| `ALLOWED_ORIGINS` | 웹 도메인 쓸 때 | CORS 허용 주소, 쉼표로 여러 개 |
| `GOOGLE_WEB_CLIENT_ID` | Google 로그인 쓸 때 | 쉼표로 여러 개 |
| `RESEND_API_KEY` / `AUTH_EMAIL_FROM` | 이메일 로그인 쓸 때 | `AUTH_EMAIL_LOG_ONLY=1`이면 메일 대신 서버 로그 |
| `APP_NAME` | 선택 | 로그인 메일 제목의 앱 이름 |
| `ADULT_VERIFY_REQUIRED` | 출시 때 `1` | 본인인증한 사람끼리만 |
| `PORTONE_API_SECRET` | 본인인증 | 서버에만 |
| `NEXT_PUBLIC_PORTONE_STORE_ID` / `NEXT_PUBLIC_PORTONE_IDV_CHANNEL_KEY` | 본인인증 | 앱에 들어가는 공개 값 |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | 알림 | 웹 푸시 키(`node scripts/vapid-keys.mjs`로 만들어 직접 넣음, 비밀 키는 서버에만), 연락처 `mailto:…`. 없으면 알림 줄·보내기가 숨음. 키를 바꾸면 기존 구독은 다시 켜야 함 |
| `PAY_KEYS_SECRET` | 회원 결제 | 가게 PG 비밀 키 암호화용(32자 이상, 직접 만들어 넣음 — 바꾸면 저장한 가게 키를 다시 넣어야 함) |
| `PAY_PORTONE_API_SECRET` / `NEXT_PUBLIC_PAY_PORTONE_STORE_ID` / `NEXT_PUBLIC_PAY_PORTONE_CHANNEL_KEY` / `PAY_ENV_ALL_TENANTS` | 회원 결제(납품형) | 가게 키가 없을 때 쓰는 PG(구매자 명의). 공유 서버에서는 main만, `PAY_ENV_ALL_TENANTS=1`이면 전부 |
| `ANTHROPIC_API_KEY` / `LEARN_AI_MODEL` | 학습 📷 사진 질문·📘 정답 사진 | 사진 읽기 AI 키(구매자 키, 사용료 구매자 부담), 모델 기본 `claude-sonnet-5-5`. 없으면 사진 질문·사진으로 문제 넣기·정답 사진 버튼이 숨음(교재 회독 자체는 키 없이 됨). `ANTHROPIC_API_BASE`는 로컬 가짜 서버용(운영에선 비움) |
| `NEXT_PUBLIC_PORTONE_BILLING_CHANNEL_KEY` | 사장님 월 요금 | 빌링키 발급 채널(처음엔 테스트 채널). 서버는 `PORTONE_API_SECRET`을 같이 씀 |
| `NEXT_PUBLIC_API_BASE` | 앱 빌드 | 앱이 부를 서버 주소, 예: `https://dating-app.vercel.app` |
| `TENANT_ROOT_DOMAIN` | 가게별 주소 쓸 때 | 예: `example.com`이면 `club.example.com` → 가게 `club`. 와일드카드 도메인 연결 필요 |
| `NEXT_PUBLIC_TENANT` | 가게 전용 앱 빌드 | 그 가게 id. 비우면 주소 `?t=` 또는 서버가 정함 |
| `NEXT_PUBLIC_SERVICE` | 혼자 쓰기 서비스 배포 | `src/services.ts`의 서비스 id(예: `exam-book`). 넣으면 그 배포의 `/`가 서비스 화면, `/api/solo`는 그 서비스만. 가게 서버에서는 비움 |
| `OPS_KEY` | 운영자 화면 쓸 때 | 긴 임의 문자열. `/ops`에서 이 값을 넣어 들어감. 없으면 운영자 기능이 닫힘 |
| `CRON_SECRET` | 권장 | 지운 계정 정리(매주 일요일 18:17 UTC)·월 요금 결제(매일 01:13 UTC = 한국 10:13)가 이 값으로 확인(`vercel.json` crons). 없으면 둘 다 돌지 않음 |

## 안드로이드 앱

원본과 같은 방식입니다(Next 정적 내보내기 → Capacitor).

```bash
npx cap add android        # 처음 한 번 — android/ 폴더가 생김
npm run build:android      # API 폴더를 잠시 빼고 정적 빌드 → www/ → cap sync
npx cap open android       # Android Studio에서 서명·번들
```

`build:capacitor`가 도는 동안에는 `src/app/api`가 잠시 옆으로 옮겨집니다 — **빌드 중에 커밋하지 마세요**(원본에서 API가 통째로 지워진 채 올라간 적이 있음).

## 출시 전 확인

- [ ] 앱 이름·`appId` 정하기(첫 업로드 뒤에는 못 바꿈)
- [ ] 포트원 본인인증 계약 → 키 넣고 `ADULT_VERIFY_REQUIRED=1`
- [ ] 청소년 유해매체물 표시·연령 등급(데이팅 앱은 성인 인증 필요) 확인
- [ ] 개인정보 처리방침·이용약관 페이지(사진·메시지 30일·신고 기록 90일·계정 삭제 시 지우는 것)
- [ ] 운영자 신고함 — 지금은 신고가 `social:v1:reports`에 쌓이기만 함. 원본 `/ops` 페이지를 옮겨 오거나 새로 만들기
- [ ] 정지 기능 화면 연결(`banStore.setBan`은 있음, 누를 곳이 없음)
- [ ] 사진 검수(원본은 OpenAI moderation을 썼음 — `api/media` 참고)
- [ ] 개인정보: 사진 주소는 계정 id·사진 버전을 알아야 열리지만 로그인 없이 열림. 공개 전 서명된 주소로 바꾸기 검토
- [ ] 모임: 술자리 안전 안내(처음 만나는 사람·귀가)를 어디에 둘지, 모임 신고 사유(노쇼·강요·유료 만남 권유) 추가
- [ ] 모임 금지 표현 목록(`hasBlockedText`)을 운영하며 늘리기 — 지금은 금액·조건만남·스폰·용돈·만남비
- [ ] Play 데이터 보안 신고(사진·메시지·생년)

## 로드맵

1. **모임 다듬기** — 모임 끝난 뒤 서로 좋아요(참가자끼리 매칭), 신청·수락 알림(푸시), 노쇼 기록
2. **운영자·관리자 화면 다듬기** — 신고 처리 완료 표시, 결제 실패 알림(메일·알림톡), 세금계산서
3. **사진을 Blob/CDN으로** — 지금은 KV에 data URL. 원본 `mediaStore`(Vercel Blob)로 옮기면 KV 용량이 줄고 빨라짐
4. **추천 색인 나누기** — 지금은 최근 접속 400명을 훑음. 사람이 늘면 지역·성별별 정렬 집합으로
5. **랜덤 대화** — 원본 `randomStore.joinOrPoll`(성인인증한 사람끼리 짝 맞추기)이 이미 들어 있음. 화면·API만 붙이면 됨
6. **메시지에 사진** — `dmStore`는 사진을 받을 수 있음(`image`), 업로드 경로만 필요
7. **영상 통화** — 원본 WebRTC 메시(`lib/rooms/mesh.ts`) + Cloudflare TURN
8. **유료 기능** — 받은 좋아요 보기·좋아요 더 보내기 등. 원본 RevenueCat 연결(`premiumRequest.resolveRequestEntitlement`)을 다시 가져오면 됨

## 폴더

```
brand.config.ts                         앱 이름·앱 id·첫 화면 문구·켤 기능 (화이트라벨)
packages/core/src/                      공용 코어 — 계정·메시지·단체방·차단신고·인증·정지·저장소·라우트 (docs/CORE.md)
src/
  brand.css                             색
  app/
    page.tsx, layout.tsx, globals.css   화면 틀
    api/account/**  api/dm/  api/social/  api/verify/   코어 라우트를 다시 내보냄
    api/dating/  api/meet/              데이팅·모임 (이 앱)
  components/                           화면
  lib/
    dating/  meet/                      데이팅·모임 규칙·앱 요청
    server/hooks.ts                     코어에 넘기는 이 앱의 규칙
    server/datingStore.ts  meetStore.ts  datingCards.ts   데이팅·모임 저장소
docs/CORE.md                            코어 구조·새 업종 앱 만들기·다음 순서
scripts/build-capacitor.mjs             앱 정적 빌드
scripts/demo-seed.py                    판매용 데모 가게 채우기
```
