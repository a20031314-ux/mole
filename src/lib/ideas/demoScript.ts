import type { ScriptLine } from "./bots.ts";

/**
 * 데모 대본 — 가상 사용자(lib/ideas/bots.ts PERSONAS)가 시작 뒤 몇 분(after)에 올리는 글·댓글·답글·반응.
 * 업종에 묶이지 않는 대학생 프로젝트 이야기. 화면에는 이름 뒤 (가상)이 붙는다.
 * ref = 이 대본 안에서 부르는 이름(글·댓글 id로 바뀜), on = 어느 글에, to = 어느 댓글에 답.
 * 처음 몇 줄은 바로(0~5분) 올라와 데모를 연 사람이 빈 화면을 보지 않게 하고, 나머지는 이틀에 걸쳐 흩어진다.
 */
export const DEMO_SCRIPT: ScriptLine[] = [
  { after: 0, bot: "p1", kind: "post", ref: "study", post: "idea", text: "시험 기간마다 빈 강의실 찾느라 30분씩 돌아다녀요. 학교 강의실 빈 시간을 한눈에 보는 앱 있으면 쓰실 분?", tags: ["앱개발", "기획"] },
  { after: 1, bot: "p6", kind: "comment", ref: "study-c1", on: "study", text: "저도요! 도서관 자리보다 강의실이 더 급해요. 몇 시쯤 제일 붐비는지도 같이 보이면 좋겠어요." },
  { after: 2, bot: "p2", kind: "comment", ref: "study-c2", on: "study", text: "강의 시간표는 학교 포털에 공개돼 있어서, 그걸 거꾸로 돌리면 빈 시간은 꽤 정확하게 나올 것 같아요." },
  { after: 3, bot: "p1", kind: "reply", on: "study", to: "study-c2", ref: "study-r1", text: "오 그럼 첫 버전은 시간표만으로 해 봐도 되겠네요. 혹시 같이 해 보실래요?" },
  { after: 3, bot: "p3", kind: "react", on: "study", react: "want" },
  { after: 5, bot: "p4", kind: "post", ref: "rack", post: "call", text: "자전거 거치대에 붙이는 간단한 잠금 장치 시제품 만들어 보려는데, 회로 봐 주실 분 찾아요. 3D 프린팅은 제가 할게요.", tags: ["회로", "아두이노", "3d프린팅"] },
  { after: 8, bot: "p7", kind: "comment", ref: "rack-c1", on: "rack", can: true, text: "서보 하나랑 블루투스 모듈이면 첫 시제품은 될 것 같아요. 회로는 제가 볼게요." },
  { after: 12, bot: "p4", kind: "reply", on: "rack", to: "rack-c1", ref: "rack-r1", text: "감사해요! 전원을 배터리로 갈지 태양광으로 갈지부터 같이 정해요." },
  { after: 40, bot: "p5", kind: "post", ref: "club", post: "idea", text: "동아리 홍보 영상을 매 학기 새로 찍는 게 너무 힘들어요. 템플릿만 고르면 숏폼 하나 뚝딱 나오는 도구 같이 만들 분?", tags: ["영상편집", "숏폼", "콘텐츠"] },
  { after: 55, bot: "p3", kind: "comment", ref: "club-c1", on: "club", text: "템플릿 디자인은 제가 몇 개 잡아 볼 수 있어요. 동아리 색만 바꿔 끼우는 식이면 좋겠네요." },
  { after: 70, bot: "p1", kind: "comment", ref: "club-c2", on: "club", text: "동아리 연합회에 먼저 물어보면 써 볼 곳이 금방 모일 것 같아요." },
  { after: 75, bot: "p5", kind: "reply", on: "club", to: "club-c2", ref: "club-r1", text: "좋은 생각이에요! 다음 주 연합회 회의 때 슬쩍 물어볼게요 🙂" },
  { after: 120, bot: "p8", kind: "post", ref: "run", post: "idea", text: "같이 뛸 사람 찾는 러닝 모임 앱이요. 시간·거리만 맞으면 바로 묶어 주는 정도로 단순하게.", tags: ["운동", "앱개발"] },
  { after: 135, bot: "p2", kind: "comment", ref: "run-c1", on: "run", text: "위치는 대략적인 동네까지만 보여 주는 게 안전할 것 같아요." },
  { after: 140, bot: "p8", kind: "reply", on: "run", to: "run-c1", ref: "run-r1", text: "맞아요, 만나는 곳은 공원 입구 같은 공개 장소만 고르게 할게요." },
  { after: 150, bot: "p6", kind: "react", on: "run", react: "want" },
  { after: 300, bot: "p6", kind: "post", ref: "survey", post: "call", text: "프로젝트 시작 전에 사용자 인터뷰 같이 해 주실 분 구해요. 질문지 만드는 것부터 같이 해요.", tags: ["사용자조사", "인터뷰", "기획"] },
  { after: 320, bot: "p1", kind: "comment", ref: "survey-c1", on: "survey", can: true, text: "인터뷰 정리는 자신 있어요. 질문 10개 안으로 줄이는 것부터 해 볼까요?" },
  { after: 600, bot: "p3", kind: "post", ref: "poster", post: "idea", text: "학과 행사 포스터를 매번 처음부터 만들어요. 학과 색·글꼴만 넣어 두면 날짜만 바꿔 뽑는 도구가 있으면 좋겠어요.", tags: ["디자인", "브랜딩"] },
  { after: 640, bot: "p5", kind: "comment", ref: "poster-c1", on: "poster", text: "인스타 정사각형 크기도 같이 뽑히면 홍보 담당은 진짜 편해질 듯해요." },
  { after: 1440, bot: "p7", kind: "post", ref: "plant", post: "idea", text: "자취방 화분 물 줄 때 알려 주는 작은 센서요. 흙 습도만 재서 휴대폰으로 알림.", tags: ["아두이노", "회로", "하드웨어"] },
  { after: 1470, bot: "p4", kind: "comment", ref: "plant-c1", on: "plant", text: "케이스는 제가 출력해 드릴 수 있어요. 물 닿는 부분만 조심하면 될 것 같아요." },
  { after: 1480, bot: "p7", kind: "reply", on: "plant", to: "plant-c1", ref: "plant-r1", text: "오 좋아요. 센서 부분만 방수 처리하고 나머지는 위로 빼는 모양으로 가 봐요." },
  { after: 2000, bot: "p2", kind: "post", ref: "notes", post: "call", text: "강의 녹음 → 요약 노트 만들어 주는 서비스 해 보려는데, 화면 같이 잡아 주실 디자이너분 구해요.", tags: ["ui", "디자인", "앱개발"] },
  { after: 2030, bot: "p3", kind: "comment", ref: "notes-c1", on: "notes", can: true, text: "노트 화면은 제가 맡아 볼게요. 요약이랑 원문을 나란히 보는 구성 어떨까요?" },
];
