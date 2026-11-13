# 작업 지침

- 답·커밋 메시지·주석은 한국어로.
- Next.js 16 — 예전 버전과 규칙이 다를 수 있다. 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 문서를 읽는다.
- 프로젝트 설명·구조·원본 대응표는 `README.md`. 기능·저장 키·API가 바뀌면 같은 커밋에서 README를 고친다.
- 공용 코어는 `packages/core/src/`(구조·연결 지점·원칙은 `docs/CORE.md`). 코어는 앱 코드(`src/`)를 가져오지 않는다 — 앱마다 다른 규칙은 `src/lib/server/hooks.ts`로 넘긴다. 코어를 고치면 모든 앱에 영향이 가니 테스트를 같이 고친다.
- 이름·앱 id·문구·켤 기능은 `brand.config.ts`, 색은 `src/brand.css`. 화면에 앱 이름·색을 직접 쓰지 않는다.
- 색·글꼴은 `src/brand.css`·`src/app/globals.css` 토큰(`night`·`surface`·`line`·`ink`·`muted`·`marigold`·`rose`)만 쓴다. 장미색은 하트·매칭에만.
- 화면 안에 기능 설명 글을 넣지 않는다(상태·오류·버튼 이름만). 하단 탭은 아이콘만, 이름은 aria-label.
- 커밋 전: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- `npm run build:capacitor`가 도는 동안 커밋하지 않는다(API 폴더가 잠시 옮겨짐).
