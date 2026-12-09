/**
 * 업종 — 같은 코드에서 업종마다 다르게 보일 것(앱 탭 순서·말·관리자 탭 순서·회원 글쓰기)을 한 곳에.
 * 가게를 만들 때 고른 템플릿 id가 업종이 된다(가게 설정 settings.app.kind). 예전 가게는 켜진 모듈로 짐작한다.
 * 코드를 업종마다 갈라치지 않는다 — 다른 것은 이 표뿐.
 */

export type IndustryId = "default" | "club" | "running" | "study" | "academy" | "sports" | "gym" | "local" | "dating" | "venture";

export type IndustryWords = {
  /** 앱 홈 "회원 n명", 관리자 "회원" 탭. */
  members: string;
  /** 승인제 가입 버튼·관리자가 볼 신청 목록 제목. */
  join: string;
  /** 바로 가입 버튼. */
  joinOpen: string;
  /** 관리자 "회원" 탭 이름(학원·체대입시는 명단과 헷갈리지 않게 앱에 가입한 사람). */
  peopleTab: string;
};

export type IndustryUi = {
  id: IndustryId;
  /** 운영자·관리자 화면에 보이는 업종 이름. */
  label: string;
  words: IndustryWords;
  /** 앱 하단 탭 순서(모듈이 꺼진 탭은 빠짐, 여기 없는 탭은 뒤에). */
  appTabs: string[];
  /** 관리자 탭 순서(여기 없는 탭은 뒤에). */
  adminTabs: string[];
  /** 이 업종 관리자 화면에서 숨길 탭(운영자 화면 /ops에서는 그대로 봄). */
  adminHidden: string[];
  /** 동호회 게시판에 회원도 글을 쓰나(false면 관리자 공지만 — 학원·체대입시·헬스장). */
  board: boolean;
};

const CLUB_WORDS: IndustryWords = { members: "회원", join: "가입 신청", joinOpen: "가입하기", peopleTab: "회원" };
const SCHOOL_WORDS: IndustryWords = { members: "학생·학부모", join: "등록 신청", joinOpen: "등록하기", peopleTab: "앱 가입자" };

const BASE: Omit<IndustryUi, "id" | "label"> = {
  words: CLUB_WORDS,
  appTabs: [],
  adminTabs: [],
  adminHidden: [],
  board: true,
};

export const INDUSTRIES: Record<IndustryId, IndustryUi> = {
  default: { ...BASE, id: "default", label: "기본" },
  club: { ...BASE, id: "club", label: "동호회", appTabs: ["club", "meet", "me"], adminTabs: ["people", "push", "brand", "staff"] },
  running: { ...BASE, id: "running", label: "러닝 크루", appTabs: ["club", "meet", "me"], adminTabs: ["people", "push", "brand", "staff"] },
  study: { ...BASE, id: "study", label: "스터디", words: { ...CLUB_WORDS, members: "멤버", peopleTab: "멤버" }, appTabs: ["club", "meet", "me"], adminTabs: ["people", "push", "brand", "staff"] },
  academy: {
    ...BASE,
    id: "academy",
    label: "학원",
    words: SCHOOL_WORDS,
    appTabs: ["club", "me"],
    adminTabs: ["learn", "people", "push", "pay", "staff", "brand"],
    adminHidden: ["usage"],
    board: false,
  },
  sports: {
    ...BASE,
    id: "sports",
    label: "체대입시·유소년 스포츠",
    words: SCHOOL_WORDS,
    appTabs: ["club", "me"],
    adminTabs: ["record", "comp", "people", "push", "pay", "staff", "brand"],
    adminHidden: ["usage"],
    board: false,
  },
  gym: {
    ...BASE,
    id: "gym",
    label: "헬스장·PT",
    words: { members: "회원", join: "회원 등록 신청", joinOpen: "회원 등록", peopleTab: "회원" },
    appTabs: ["book", "club", "me"],
    adminTabs: ["book", "pay", "people", "push", "staff", "brand"],
    adminHidden: ["usage"],
    board: false,
  },
  local: { ...BASE, id: "local", label: "지역 번개", appTabs: ["meet", "me"] },
  dating: { ...BASE, id: "dating", label: "소개팅" },
  venture: {
    ...BASE,
    id: "venture",
    label: "공동창업 프로젝트",
    words: { members: "참여자", join: "참여 신청", joinOpen: "참여하기", peopleTab: "참여자" },
    appTabs: ["ideas", "venture", "club", "me"],
    adminTabs: ["venture", "pay", "people", "push", "staff", "brand"],
  },
};

export const isIndustry = (value: unknown): value is IndustryId => typeof value === "string" && value in INDUSTRIES;

/** 업종이 저장되지 않은 예전 가게: 켜진 모듈로 짐작. */
export function guessIndustry(modules: Record<string, boolean>): IndustryId {
  if (modules.venture) return "venture";
  if (modules.learn) return "academy";
  if (modules.record) return "sports";
  if (modules.book) return "gym";
  if (modules.dating) return "dating";
  if (modules.club) return "club";
  if (modules.meet) return "local";
  return "default";
}

export function industryOf(kind: unknown, modules: Record<string, boolean>): IndustryUi {
  return INDUSTRIES[isIndustry(kind) ? kind : guessIndustry(modules)];
}

/** 순서 표대로 앞에, 나머지는 원래 순서대로 뒤에. */
export function orderBy<T>(items: T[], idOf: (item: T) => string, order: string[]): T[] {
  const rank = (item: T) => {
    const i = order.indexOf(idOf(item));
    return i < 0 ? order.length : i;
  };
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
    .map((row) => row.item);
}
