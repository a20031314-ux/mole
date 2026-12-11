/**
 * 이동식 에이전트 채팅의 지도 — "어디에 무엇이 있나"를 한 목록(Place[])으로.
 *
 * 재료 셋:
 *   - 앱 화면: 구조도 public/structure.json(npm run structure) — 화면(탭)과 그 안 구역 트리(parent), 열 주소 `open: "?tab=<화면>"`.
 *   - 가게 관리자 화면(/admin): lib/adminTabs.ts 탭 — `/admin?tab=<탭>`.
 *   - 운영자 화면(/ops): 아래 OPS_PLACES — 화면 안 칸은 `focus`(그 칸에 단 data-navi 이름)로 스크롤해 강조.
 * 도움말(public/help/<id>.md)의 소제목은 화면이 읽어 그 자리의 찾는 말(words)에 더한다.
 *
 * 권한: 누가 무엇을 볼 수 있는지(Access)는 서버(/api/navi map)가 정하고, 이 파일은 그대로 걸러 목록만 만든다.
 * 실제 막기는 각 화면·API가 한다(/admin 역할, /ops 운영자 키) — 지도에서 빼는 것은 "못 여는 곳을 안내하지 않기".
 */
import { ADMIN_TABS } from "../adminTabs.ts";

export type PlaceWhere = "app" | "admin" | "ops";

export type Place = {
  id: string;
  label: string;
  where: PlaceWhere;
  /** 위에서부터 이름(화면 → 구역 …) — 답에 "아이디어 › 프로젝트 방"처럼 보인다. 마지막이 label. */
  path: string[];
  /** 열 주소(경로 + 쿼리). 가게(`t`)는 여는 쪽이 지금 주소에서 이어 붙인다. */
  open: string;
  /** 연 뒤 스크롤해 강조할 칸(data-navi 이름). */
  focus?: string;
  /** 찾는 말(이름 말고 사람들이 부르는 말). */
  words: string[];
};

/** 서버가 정한 열 수 있는 곳. */
export type Access = {
  /** 앱 화면 id(켠 모듈의 탭). */
  screens: string[];
  /** 관리자 탭 id(역할로 볼 수 있는 것). */
  admin: string[];
  /** 운영자 화면을 안내하나(운영자 키가 맞거나 기본 가게 주인). */
  ops: boolean;
};

type StructurePart = { id: string; label: string; parent?: string | null };
type StructureScreen = { id: string; label: string; open?: string; feature?: string | null; parts?: StructurePart[] };
export type StructureLike = { screens?: StructureScreen[] };

/** 운영자 화면 칸. focus = OpsScreen에서 그 칸을 감싼 data-navi. */
export const OPS_PLACES: Place[] = [
  {
    id: "ops.keys",
    label: "키",
    where: "ops",
    path: ["운영자", "키"],
    open: "/ops",
    focus: "ops.keys",
    words: ["API 키", "API key", "키 입력", "키 넣기", "환경 변수", "env", "토큰", "비밀 키", "시크릿", "secret", "Anthropic", "OpenAI", "키 시트"],
  },
  { id: "ops.deposits", label: "무통장입금 충전", where: "ops", path: ["운영자", "무통장입금 충전"], open: "/ops", focus: "ops.deposits", words: ["입금 확인", "충전", "크레딧 충전", "입금"] },
  { id: "ops.tenants", label: "가게", where: "ops", path: ["운영자", "가게"], open: "/ops", focus: "ops.tenants", words: ["가게 목록", "모듈 켜기", "모듈 끄기", "업종", "PG 키", "결제 키", "포트원", "Stripe", "월 요금"] },
  { id: "ops.create", label: "가게 만들기", where: "ops", path: ["운영자", "가게 만들기"], open: "/ops", focus: "ops.create", words: ["새 가게", "템플릿", "가게 추가"] },
];

/** 관리자 탭마다 더 붙는 찾는 말. */
const ADMIN_WORDS: Record<string, string[]> = {
  brand: ["로고", "색", "이름 바꾸기", "홈 화면 아이콘", "설치"],
  people: ["회원 목록", "정지", "회원 정지"],
  staff: ["직원", "매니저", "강사", "역할"],
  push: ["알림 보내기", "푸시"],
  reports: ["신고함"],
  usage: ["사용량", "통계"],
  billing: ["월 요금", "카드 등록", "결제 수단"],
  pay: ["청구서", "환불", "회비"],
  agents: ["AI 사용자", "가상 사용자", "페르소나"],
};

const TAB_QUERY = /^\?tab=[A-Za-z0-9_.-]+$/;

/** 구조도 + 권한 → 지도. 구역은 자기 화면 탭을 연다(구역 자체의 주소는 아직 없음). */
export function buildPlaces(structure: StructureLike, access: Access): Place[] {
  const places: Place[] = [];
  for (const screen of structure.screens ?? []) {
    if (!access.screens.includes(screen.id)) continue;
    const open = screen.open && TAB_QUERY.test(screen.open) ? `/${screen.open}` : `/?tab=${screen.id}`;
    places.push({ id: screen.id, label: screen.label, where: "app", path: [screen.label], open, words: [] });
    const parts = screen.parts ?? [];
    const byId = new Map(parts.map((p) => [p.id, p]));
    for (const part of parts) {
      if (!part.parent) continue; // 뿌리 구역 = 화면 자신
      // 위로 올라가며 이름(뿌리 구역은 화면 이름과 같아 뺀다). 돌고 도는 parent는 8칸에서 멈춤.
      const chain: string[] = [];
      let at: StructurePart | undefined = part;
      for (let i = 0; at && at.parent && i < 8; i++) {
        chain.unshift(at.label);
        at = byId.get(at.parent);
      }
      places.push({ id: part.id, label: part.label, where: "app", path: [screen.label, ...chain], open, words: [] });
    }
  }
  for (const tab of ADMIN_TABS) {
    if (!access.admin.includes(tab.id)) continue;
    places.push({ id: `admin.${tab.id}`, label: tab.label, where: "admin", path: ["관리자", tab.label], open: `/admin?tab=${tab.id}`, words: ADMIN_WORDS[tab.id] ?? [] });
  }
  if (access.ops) places.push(...OPS_PLACES);
  return places;
}

/** 도움말 소제목을 그 자리의 찾는 말에 더한다(help = 자리 id → 소제목들). */
export function withHelpWords(places: Place[], help: Record<string, string[]>): Place[] {
  return places.map((p) => (help[p.id]?.length ? { ...p, words: [...p.words, ...help[p.id]] } : p));
}

/** 가게 주소(`t`)를 이어 붙인 실제 열 주소. */
export function openHref(place: Place, tenant: string | null): string {
  if (!tenant || place.where === "ops") return place.open;
  return `${place.open}${place.open.includes("?") ? "&" : "?"}t=${encodeURIComponent(tenant)}`;
}
