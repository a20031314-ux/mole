/**
 * 모듈 → 서비스: 공용 모듈을 묶어 조직 없이 한 사람이 쓰는 웹앱으로 낸다(혼자 쓰기, 코어 `server/soloSpace.ts`).
 * 서비스는 따로 짠 코드가 아니라 여기 한 줄 — 모듈을 고쳐 main에 합치면 학원판과 서비스가 같이 배포된다.
 *
 * 배포: 서비스마다 Vercel 프로젝트 하나(같은 저장소 main), 환경 변수 `NEXT_PUBLIC_SERVICE=<id>`면 `/`가 그 서비스 화면.
 * 지금 배포(가게 서버)에서는 `/solo/<id>`로 열어 볼 수 있다. 데이터는 계정 × 서비스마다 개인 공간.
 *
 * 서비스로 내는 기준(셋 다): 조직 없이 혼자 써도 의미가 있다 · 반복해서 쓴다 · 돈을 받거나 다른 판매로 이어진다.
 * AI 사용료는 운영자 몫이라 ai 한도(사람별·전체 하루)를 꼭 둔다.
 */
export type ServiceId = "exam-book";

export type ServiceDef = {
  id: ServiceId;
  /** 화면·창 제목(임시 이름이면 바꿔도 데이터는 그대로 — 공간 id는 서비스 id로 정함). */
  name: string;
  description: string;
  /** 로그인 첫 화면 큰 글(줄마다). */
  headline: string[];
  /** 묶은 모듈(설명용). */
  modules: string[];
  /** 정답 사진 등 AI 동작 하루 한도. */
  ai: { perUser: number; total: number };
};

export const SERVICES: Record<ServiceId, ServiceDef> = {
  "exam-book": {
    id: "exam-book",
    name: "수험생도구",
    description: "문제집 번호로 회독을 체크하고, 다음 회독은 틀린 것만",
    headline: ["문제집은", "그대로,", "회독은 번호로"],
    modules: ["learn.book"],
    ai: { perUser: 3, total: 300 },
  },
};

export function serviceOf(id: unknown): ServiceDef | null {
  return typeof id === "string" && Object.hasOwn(SERVICES, id) ? SERVICES[id as ServiceId] : null;
}

/** 이 배포가 서비스 하나만 내는지(`NEXT_PUBLIC_SERVICE`). 가게 서버면 null. */
export function deployedService(): ServiceDef | null {
  return serviceOf(process.env.NEXT_PUBLIC_SERVICE);
}
