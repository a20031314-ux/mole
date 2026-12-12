/**
 * 이 앱의 브랜드 — 같은 코어로 다른 앱(또는 고객사 앱)을 만들 때 이 파일과 src/brand.css만 바꾼다.
 * 쓰는 곳: src/app/layout.tsx(제목·색), capacitor.config.ts(앱 id·이름), src/components(첫 화면 문구·탭).
 *
 * 주의: appId는 Play·App Store에 한 번 올리면 바꿀 수 없다.
 * 로그인 메일 제목의 앱 이름은 서버 환경 변수 APP_NAME(코어가 읽음)에 같은 값을 넣는다.
 */
export const brand = {
  /** 앱 이름(홈 화면·스토어·창 제목). */
  name: "mole",
  /** 검색·공유 미리보기 설명. */
  description: "대학생 프로젝트 — 아이디어로 사람을 모으고, 데모를 같이 써 보고 고친다",
  /** 안드로이드·iOS 앱 id. 첫 업로드 전에 정한다. */
  appId: "com.a20031314.mole",
  /** 휴대폰 상단 막대 색 — src/brand.css의 --night와 같게. */
  themeColor: "#000000",
  /**
   * 로고(lib/brandLogo.ts) — 마크 SVG와 앱 아이콘 PNG 앞부분(public/brand/icon-192·512·180.png).
   * 원본: 사용자가 준 흑백 로고(테 + 고리 셋 + 가운데 점, 아래 "mole"). 마크·글자 모두 벡터(public/brand/logo.svg).
   * 파비콘은 src/app/icon.svg·favicon.ico(작은 크기용 굵은 선).
   */
  logo: { mark: "/brand/mark.svg", icon: "/brand/icon" },
  /** 로그인 첫 화면 큰 글(줄마다 하나). */
  headline: ["mole"],
  /** 로그인 끄기(손님 모드): 로그인 화면 없이 기기마다 손님 계정을 자동으로. 환경 변수 GUEST_LOGIN이 있으면 그것이 이긴다. */
  guestLogin: true,
  /** 손님 계정의 처음 이름 — {n}은 몇 번째로 들어온 사람인지(1부터). 비우면 "손님 1234". 내 정보·프로필에서 바꿀 수 있다. */
  guestName: "mole의 {n}번째 직원",
  /** 켤 기능. 끄면 그 탭이 사라진다(서버 API는 그대로). */
  /**
   * 운영자 정보 — 이용약관·개인정보 처리방침(/terms·/privacy)에 보임. PG 가입 심사·스토어 등록에 필요하니 출시 전에 채운다.
   * 비어 있는 칸은 페이지에서 빠진다.
   */
  legal: { operator: "", bizNo: "", contact: "", address: "" },
  features: {
    /** 아이디어·사람 찾기·프로젝트 방(요청·회의·후보 고르기). */
    ideas: true,
    /** 공동창업 프로젝트(선구매·지분·실적) — 웹에서만. pay가 필요. */
    venture: true,
    pay: true,
    /** 이동식 에이전트 채팅 — 어느 화면에나 떠 있는 말풍선, 찾는 곳을 물으면 그 화면·칸을 열어 줌. */
    navi: true,
    dating: false,
    meet: false,
  },
} as const;

export type Brand = typeof brand;
