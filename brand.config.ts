/**
 * 이 앱의 브랜드 — 같은 코어로 다른 앱(또는 고객사 앱)을 만들 때 이 파일과 src/brand.css만 바꾼다.
 * 쓰는 곳: src/app/layout.tsx(제목·색), capacitor.config.ts(앱 id·이름), src/components(첫 화면 문구·탭).
 *
 * 주의: appId는 Play·App Store에 한 번 올리면 바꿀 수 없다.
 * 로그인 메일 제목의 앱 이름은 서버 환경 변수 APP_NAME(코어가 읽음)에 같은 값을 넣는다.
 */
export const brand = {
  /** 앱 이름(홈 화면·스토어·창 제목). */
  name: "dating-app",
  /** 검색·공유 미리보기 설명. */
  description: "서로 좋아요를 누르면 대화가 열리는 데이팅 앱",
  /** 안드로이드·iOS 앱 id. 첫 업로드 전에 정한다. */
  appId: "com.a20031314.datingapp",
  /** 휴대폰 상단 막대 색 — src/brand.css의 --night와 같게. */
  themeColor: "#1c1622",
  /** 로그인 첫 화면 큰 글(줄마다 하나). */
  headline: ["오늘 밤,", "누군가와", "이야기해요"],
  /** 로그인 끄기(손님 모드): 로그인 화면 없이 기기마다 손님 계정을 자동으로. 환경 변수 GUEST_LOGIN이 있으면 그것이 이긴다. */
  guestLogin: false,
  /** 켤 기능. 끄면 그 탭이 사라진다(서버 API는 그대로). */
  /**
   * 운영자 정보 — 이용약관·개인정보 처리방침(/terms·/privacy)에 보임. PG 가입 심사·스토어 등록에 필요하니 출시 전에 채운다.
   * 비어 있는 칸은 페이지에서 빠진다.
   */
  legal: { operator: "", bizNo: "", contact: "", address: "" },
  features: {
    /** 추천·받은 좋아요·매칭(1:1 대화는 매칭된 사람만). */
    dating: true,
    /** 지역 모임(모집글·신청·승인·단체방). */
    meet: true,
  },
} as const;

export type Brand = typeof brand;
