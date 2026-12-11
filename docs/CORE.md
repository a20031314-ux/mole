# 공용 코어와 업종별 앱

같은 코어에 **기능 모듈을 켜고 꺼서** 여러 고객의 앱을 만들고, 고객사에 팔거나 빌려주기 위한 구조입니다.
업종(데이팅·동호회·학원·헬스장·체대입시)은 모듈 조합의 사례입니다. 데이팅앱이 이 구조로 만든 첫 앱이라 이름·예시에 데이팅이 많이 남아 있지만, 코어는 업종을 가리지 않습니다.
영어앱(`english-chat-mvp-android`)에서 더 옮길 수 있는 모듈 후보는 [MODULE-CANDIDATES.md](MODULE-CANDIDATES.md).

## 한 장 요약

```
packages/core/        ← 모든 앱이 같이 쓰는 것 (고치면 모든 앱이 같이 좋아짐)
  계정·로그인 · 1:1 메시지 · 단체방 · 차단·신고 · 성인 본인인증 · 이용 정지 · 저장소(KV) · API 라우트

앱 (이 레포의 나머지)   ← 업종마다 다른 것
  brand.config.ts      이름·설명·앱 id·첫 화면 문구·켤 기능
  src/brand.css        색
  src/lib/server/hooks.ts   코어에 넘기는 규칙 4개
  src/lib/<업종>/       업종 규칙 (데이팅: dating/, 모임: meet/)
  src/lib/server/<업종>Store.ts, src/app/api/<업종>/   업종 저장소·API
  src/components/      화면
```

## 코어에 들어 있는 것

| 묶음 | 파일 (`packages/core/src/`) | 하는 일 |
|---|---|---|
| 저장소 | `server/kv.ts` | Upstash Redis REST, 접속 정보가 없으면 메모리(개발·테스트) |
| 계정 | `server/accountStore.ts`, `server/authToken.ts`, `server/accountRequest.ts`, `server/request.ts`, `account/*` | 아이디·비밀번호, 이메일 코드, Google, 프로필, 로그인 토큰, 계정 삭제·정리 |
| 1:1 메시지 | `server/dmStore.ts`, `rooms/dm.ts`, `rooms/quote.ts` | 대화방, 읽음, 지우기, 숨기기, 30일 보관 |
| 단체방 | `server/groupStore.ts`, `rooms/group.ts` | 초대·참여·나가기·내보내기·읽음 |
| 차단·신고 | `server/socialStore.ts` | 차단, 신고 기록 |
| 성인 본인인증 | `server/identityVerify.ts`, `server/randomStore.ts`, `server/adult.ts`, `verify/client.ts` | 포트원 V2, 같은 사람(CI) 한 계정 |
| 알림(웹 푸시) | `server/webPush.ts`, `server/pushStore.ts`, `routes/push.ts` | 암호화(RFC 8291)·VAPID 서명(RFC 8292)을 node:crypto로, 기기 구독 저장(가게별), `notifyAccounts`로 보내기·끊긴 구독 정리, `clearSubscriptions`(받을 사람이 바뀔 때 한 계정 구독 모두 지움), 관리자 직접 보내기 기록·하루 횟수 |
| 이용 정지 | `server/banStore.ts`, `server/suspension.ts` | 운영자 정지 → 쓰기 동작 403 |
| 공통 | `server/cors.ts`, `api.ts`, `apiBase.ts`, `text.ts` | CORS, 앱 → 서버 요청, 글 정리 |
| API 라우트 | `routes/account/*`, `routes/dm.ts`, `routes/social.ts`, `routes/verify.ts` | 앱의 `src/app/api/…/route.ts`가 그대로 다시 내보냄 |

앱에서는 `@community/core/<경로>.ts`로 가져옵니다. 예: `import { kvGetJson } from "@community/core/server/kv.ts"`.

## 연결 지점 (hooks)

코어는 앱 코드를 가져오지 않습니다. 업종마다 다른 규칙은 앱이 `src/lib/server/hooks.ts`에서 만들어 라우트에 넘깁니다(`packages/core/src/hooks.ts`).

| 연결 지점 | 언제 | 비워 두면 | 데이팅앱 |
|---|---|---|---|
| `canMessage(me, target)` | 1:1 메시지 보낼 때 | 차단만 아니면 누구에게나 | 매칭된 사람만 |
| `onBlock(me, target)` | 차단한 직후 | 아무것도 안 함 | 매칭 끊기, 추천에서 빼기 |
| `onAccountDelete(id)` | 계정 삭제, 단체방에서 나가기 **전** | 아무것도 안 함 | 데이팅 프로필·사진·좋아요 지우기, 연 모임 닫기 |
| `people(ids)` | 차단 목록 보여 줄 때 | `{ id, nickname }` | 사진·나이 카드 |

라우트에 넘기는 곳:

```ts
// src/app/api/dm/route.ts
import { dmRoute } from "@community/core/routes/dm.ts";
import { hooks } from "@/lib/server/hooks";

export const dynamic = "force-dynamic";
export const { OPTIONS, POST } = dmRoute(hooks);
```

같은 방식: `socialRoute(hooks)`, `accountDeleteRoute(hooks)`. 나머지 계정·인증 라우트는 연결 지점이 없어 그대로 다시 내보냅니다.

**새 연결 지점을 만들 때:** 업종마다 달라질 게 확실하고, 코어 기본 동작이 대부분 앱에 맞을 때만 만듭니다. 한 앱만 다른 동작은 그 앱의 업종 API에서 처리합니다.

## 가게(테넌트)

새 고객사마다 레포를 복제하지 않고, **한 서버·한 저장소 안에서 가게를 나눕니다.** (복제 방식은 업데이트·운영이 가게 수만큼 늘어서 바꿈, 2026-11-13)

| 파일 (`packages/core/src/`) | 하는 일 |
|---|---|
| `server/tenant.ts` | 가게 id 규칙, 지금 요청의 가게(AsyncLocalStorage), 키 접두어 규칙(`scopeKey`), 요청에서 가게 읽기 |
| `server/kv.ts` | 모든 읽기·쓰기가 `scopeKey`를 거침 — 각 저장소 코드는 가게를 몰라도 됨. `kvScanKeys`만 접두어 없이 전체를 훑음(운영자 작업용) |
| `server/tenantStore.ts` | 가게 목록·설정(브랜드·모듈·관리자·멈춤), 홈 화면 아이콘, 계정이 쓴 가게 |
| `server/tenantRoute.ts` | `withTenant(handlers)` — 라우트를 그 가게 안에서 돌게 감쌈 |
| `server/opsAuth.ts` | 운영자 확인(헤더 `x-ops-key` = 환경 변수 `OPS_KEY`) |
| `server/banStore.ts` | 서비스 전체 정지(`ops:v1:ban`) + 가게 안 정지(`tban:v1`, 가게별) — `suspension.ts`가 둘 다 봄 |
| `server/usageStore.ts` | 가게별 달마다 사용량(`countUsage`·`readUsage`) — 코어 라우트(1:1 메시지·신고)도 셈 |
| `server/creditStore.ts` | 크레딧 지갑(`readCredits`·`spendCredits`·`refundCredits`·`addCredits`) — 달마다 무료 칸(먼저 씀, 이월 없음) + 충전 칸. 날마다 기능별 사용(`readCreditDays`)과 소진 예상(`daysUntilEmpty`). 지갑 단위(팀·방 등)와 기능별 값은 앱이 정함 |
| `server/depositStore.ts` | 무통장입금 충전 — 신청(`createDeposit`: 가격 − 1~99원으로 열린 신청끼리 금액이 겹치지 않게, 입금자 코드 4자리, 기한 72시간), 운영자 확인(`confirmDeposit`), 입금 알림 맞추기(`matchDeposit`, 금액으로), 은행 알림 글 읽기(`parseDepositText`). 확인되면 신청에 적힌 가게의 지갑에 `addCredits`. 키는 가게를 가리지 않음(돈은 서비스 주인 통장 하나로) |
| `server/billing.ts` · `billing/client.ts` | 사장님 월 요금(포트원 V2 빌링키): 카드 등록·첫 결제·매일 결제·실패 재시도·해지 |
| `portone/sdk.ts` | 포트원 브라우저 SDK 불러오기(본인인증·카드 등록이 같이 씀) |
| `tenantClient.ts` | 앱 쪽: 주소 `?t=`·`NEXT_PUBLIC_TENANT` → 헤더 `x-tenant`·사진 주소 `t=` |

- 가게마다 나눌 이름공간은 `tenant.ts`의 `TENANT_SCOPED`에서 정합니다. 새 업종 저장소를 만들면 이름공간을 여기에 더합니다.
- 가게를 타는 라우트는 앱 라우트 파일에서 `withTenant(...)`로 감쌉니다. 계정·본인인증 라우트는 전체 데이터라 감싸지 않습니다.
- 계정 삭제는 `tenant:v1:member:<계정>`에 남은 가게마다 `onAccountDelete`·단체방 나가기를 돌립니다.

**모듈**(`packages/core/src/modules.ts`): 앱이 `ModuleDef[]`(id·이름·필요한 모듈·요금 방식)를 만들고, `resolveModules(목록, 앱 기본값, 가게 설정)`이 최종 켬/끔을 정합니다. 필요한 모듈이 꺼지면 같이 꺼지고, 목록에 없는 id는 버립니다. 데이팅앱은 `src/lib/modules.ts`·`src/lib/server/tenantConfig.ts`·`moduleGuard.ts`.

## 혼자 쓰기 (모듈 → 서비스)

"가게 → 관리자 → 학생"으로 만든 모듈을 조직 없이 한 사람이 쓰는 웹앱으로도 낸다. 서비스는 따로 짠 코드가 아니라 설정 한 줄이라, 모듈을 고쳐 main에 합치면 가게용과 서비스가 같이 배포된다.

| 파일 | 하는 일 |
|---|---|
| `packages/core/src/server/soloSpace.ts` | 계정 × 서비스마다 개인 공간(`s-` + 해시, 가게처럼 `runWithTenant`) — 모듈 저장소 코드는 그대로, 데이터는 `t:<공간>:…`로 사람마다 나뉨. 계정 삭제 `forgetSoloSpace`, 운영자 돈이 드는 동작(AI) 하루 한도 `soloDailyLimit`(사람별·서비스 전체, `solo:v1:day:…`) |
| `src/services.ts` | 서비스 목록(id·이름·첫 화면 문구·묶은 모듈·AI 하루 한도). 지금 `exam-book`(📘 교재 회독) |
| `src/app/api/solo/route.ts` · `src/lib/server/<모듈>`(예: `soloBook.ts`) | 로그인 계정의 개인 공간에서 모듈 동작을 돌림. 그 사람이 관리자이자 학생(공간 안에 반·학생 "나" 하나) |
| `src/app/solo/[service]` · `src/app/page.tsx` | 가게 서버에서는 `/solo/<id>`, 서비스 배포(`NEXT_PUBLIC_SERVICE=<id>`, Vercel 프로젝트 하나 더 — 같은 저장소 main)에서는 `/` |

- 공간은 가게 목록(tenantStore)에 올리지 않고 `withTenant`를 거치지 않는다. 모듈 화면은 가게용과 같은 부품을 서버 함수만 바꿔 넘김(예: `BookDetail`의 `api`, `BookForm`).
- 서비스로 내는 기준(셋 다): 조직 없이 혼자 써도 의미가 있다 · 반복해서 쓴다 · 돈을 받거나 다른 판매로 이어진다. 예약·출석·회원 결제처럼 가게가 있어야 하는 모듈은 서비스로 내지 않는다.

## 브랜드 (화이트라벨)

| 파일 | 바꾸는 것 |
|---|---|
| `brand.config.ts` | 앱 이름, 설명, 앱 id(스토어 첫 업로드 뒤 못 바꿈), 상단 막대 색, 첫 화면 문구, 켤 기능(`dating`·`meet`) |
| `src/brand.css` | 색 7개. 이름(`--night`·`--surface`…)은 그대로 두고 값만 바꿈 |
| 서버 환경 변수 `APP_NAME` | 로그인 메일 제목의 앱 이름(코어가 읽음) |

기능을 끄면 그 탭만 사라지고 서버 API는 그대로입니다.

## 새 업종 앱 만들기 (지금은 손으로)

1. 이 레포를 새 레포로 복제합니다.
2. `brand.config.ts`·`src/brand.css`를 바꿉니다.
3. 업종 규칙·저장소·API·화면을 더하고, 안 쓰는 업종(`dating`·`meet`)은 끄거나 지웁니다.
4. `src/lib/server/hooks.ts`를 그 업종 규칙으로 바꿉니다.
5. Vercel 프로젝트 + Upstash Redis를 새로 만들어 연결합니다(README "배포").

**스토어 정책 주의:** 색·이름만 바꾼 복제는 거절됩니다. Apple 4.3(같은 앱 여러 개, 포화 분야), Google Play 반복 콘텐츠 정책 때문입니다. 업종마다 핵심 기능이 실제로 달라야 합니다. 템플릿으로 만든 앱을 고객사에 팔면 **고객사 개발자 계정으로** 제출해야 합니다(Apple 4.2.6).

## 다음 순서

| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | 데이팅 레포 안에서 코어를 `packages/core`로 분리, 연결 지점·브랜드 설정 | 완료 (2026-11-13) |
| 2 | ~~새 앱 만들기 스크립트~~ → 가게(테넌트)로 대체: 새 고객은 `/ops`에서 가게를 만든다. 가게 전용 스토어 앱이 필요할 때만 `NEXT_PUBLIC_TENANT`로 빌드 | 대체 (2026-11-13) |
| 3 | 코어를 별도 레포(`community-core`)로 옮기고 앱들이 버전을 정해 가져다 씀 | 앱이 둘 이상이 되면 |
| 4 | 공통 운영자 화면 — 모든 가게의 신고·정지를 한곳에서 | 완료 (2026-11-13, `/ops`·`/admin`) |
| 5 | 영어앱(english-chat-mvp-android) 자체를 같은 코어로 바꾸기 — 운영 중이라 마지막에, 묶음별로 나눠서. **영어앱 기능을 엔진 모듈로 옮겨 오는 일은 이것과 별개로 언제든**(영어앱은 읽기만, [MODULE-CANDIDATES.md](MODULE-CANDIDATES.md)) | 코어가 안정된 뒤 |

## 고객 요구를 받는 원칙

- **설정으로 되는 것**(색·로고·문구·켤 기능): 브랜드 파일만 바꿈. 코드 갈래를 만들지 않음.
- **다른 고객에게도 쓸모 있는 기능**: 코어나 공통 업종 코드에 넣고 모든 고객이 받음. 계약서에 "추가 개발한 기능의 권리는 판매자에게 남고 다른 고객에게 쓸 수 있다"를 넣음.
- **그 고객만 쓰는 기능**: 그 고객 앱의 업종 코드에만. 코어는 건드리지 않아 업데이트가 막히지 않게.
