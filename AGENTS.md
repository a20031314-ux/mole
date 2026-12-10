# 작업 지침

- **이 저장소는 mole 앱**(엔진 `a20031314-ux/appgongbang-engine` 기반)이다. mole에만 해당하는 것(이름·색·켤 기능·mole 씨앗·mole 문서)만 여기서 바꾸고, 모듈·코어 같은 범용 변경은 엔진 저장소에서 먼저 만든 뒤 `git fetch engine && git merge engine/main`으로 가져온다. 여기서 범용 코드를 고쳐야 했다면 같은 변경을 엔진에도 PR로 올린다.

- 답·커밋 메시지·주석은 한국어로.
- Next.js 16 — 예전 버전과 규칙이 다를 수 있다. 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 문서를 읽는다.
- 이 엔진은 업종 앱이 아니라 **모듈을 조합해 고객 앱을 만드는 엔진**이다. 새 기능·요청은 "지금 있는 업종(데이팅·학원·체대입시 등)과 맞나"가 아니라 "범용 모듈로 만들어 다른 고객에게도 켤 수 있나"로 판단한다.
- 영어앱(`english-chat-mvp-android`) 기능은 **모듈 후보 창고**다(`docs/MODULE-CANDIDATES.md`). 학습·데이팅 맥락에서 쓰였다는 것은 옮기지 않을 이유가 아니다. 영어앱은 운영 중이라 읽기만 하고, 옮긴 모듈은 엔진에 만든다. 후보를 옮기면 그 표의 줄을 "엔진에 지금"에 반영한다.
- 프로젝트 설명·구조·원본 대응표는 `README.md`. 기능·저장 키·API가 바뀌면 같은 커밋에서 README를 고친다.
- 공용 코어는 `packages/core/src/`(구조·연결 지점·원칙은 `docs/CORE.md`). 코어는 앱 코드(`src/`)를 가져오지 않는다 — 앱마다 다른 규칙은 `src/lib/server/hooks.ts`로 넘긴다. 코어를 고치면 모든 앱에 영향이 가니 테스트를 같이 고친다.
- 환경 변수를 새로 읽거나 지우면 같은 커밋에서 키 명세(`packages/core/src/keys.ts` 코어 / `src/lib/keys/appKeys.ts` 앱, 모듈 것이면 `src/lib/modules.ts`의 `keys`)를 고치고 `npm run keys`. `.env.example`·`docs/KEYS.md`는 손으로 고치지 않는다(`npm test`가 어긋남을 잡는다).
- 이름·앱 id·문구·켤 기능은 `brand.config.ts`, 색은 `src/brand.css`. 화면에 앱 이름·색을 직접 쓰지 않는다.
- 색·글꼴은 `src/brand.css`·`src/app/globals.css` 토큰(`night`·`surface`·`line`·`ink`·`muted`·`marigold`·`rose`)만 쓴다. 장미색은 하트·매칭에만.
- 화면 안에 기능 설명 글을 넣지 않는다(상태·오류·버튼 이름만). 하단 탭은 아이콘만, 이름은 aria-label.
- 장면 스크린샷(`scripts/*-demo-shots.py`, 사이트 `software-market`의 `img/<업종>/`에 들어감)은 `software-market/docs/design.md` 4번 기준을 따른다:
  - 1장 = 기능 1개. 앱 전체 화면(`page.screenshot`, `full_page`)을 그대로 쓰지 말고 그 기능의 영역만 요소 캡처(`locator(...).screenshot`) 또는 `clip`으로 자른다.
  - 상단 탭·메뉴·설정 버튼 같은 공통 UI는 보이지 않게 자른다. 앱 화면 코드를 캡처용으로 바꾸지 않는다.
  - 가상 데이터는 목록 3~4줄, 한눈에 읽히는 숫자로. 사이트에 표시되는 크기에서 본문 글자가 읽혀야 한다.
  - 없는 기능은 찍지 않는다(가짜 화면 금지).
- 커밋 전: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- `npm run build:capacitor`가 도는 동안 커밋하지 않는다(API 폴더가 잠시 옮겨짐).
