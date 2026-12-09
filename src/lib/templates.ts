import type { TenantBrand } from "@community/core/server/tenantStore.ts";

/**
 * 업종 템플릿 — 운영자가 새 가게를 만들 때 고르면 모듈·이름·문구·색·설정이 미리 채워진다(/ops).
 * 납품·구독 모두 같은 템플릿에서 시작한다(카탈로그 "MVP 목록").
 */
export type TenantTemplate = {
  id: string;
  label: string;
  modules: Record<string, boolean>;
  brand: TenantBrand;
  settings: Record<string, Record<string, string | number | boolean>>;
};

const GREEN = { night: "#10181a", surface: "#18242a", line: "#2a3a40", ink: "#eef3f0", muted: "#97aaa3", marigold: "#3ccf8e" };
const BLUE = { night: "#111522", surface: "#1a2033", line: "#2b3350", ink: "#eef0f7", muted: "#9aa3bd", marigold: "#6aa8ff" };
const WARM = { night: "#1c1714", surface: "#27201b", line: "#3b312a", ink: "#f4eee8", muted: "#ab9e92", marigold: "#f08a4b" };

export const TEMPLATES: TenantTemplate[] = [
  {
    id: "club",
    label: "동호회",
    modules: { club: true, meet: true, dating: false },
    brand: { name: "우리 동호회", description: "취미가 같은 사람들이 모이는 곳", headline: ["함께하면", "더 즐거워요"], colors: WARM, themeColor: WARM.night },
    settings: { club: { joinMode: "approval" } },
  },
  {
    id: "running",
    label: "러닝 크루",
    modules: { club: true, meet: true, dating: false },
    brand: { name: "러닝 크루", description: "주 3회 함께 달리는 크루", headline: ["오늘도", "같이 뛰어요"], colors: GREEN, themeColor: GREEN.night },
    settings: { club: { joinMode: "approval" } },
  },
  {
    id: "study",
    label: "스터디",
    modules: { club: true, meet: true, dating: false },
    brand: { name: "스터디", description: "매일 조금씩 같이 공부해요", headline: ["꾸준히,", "같이 공부해요"], colors: BLUE, themeColor: BLUE.night },
    settings: { club: { joinMode: "open" } },
  },
  {
    id: "academy",
    label: "학원",
    modules: { club: true, learn: true, meet: false, dating: false },
    brand: { name: "우리 학원", description: "학생마다 다른 시험지", headline: ["부족한 곳부터,", "한 문제씩"], colors: BLUE, themeColor: BLUE.night },
    settings: { club: { joinMode: "approval" } },
  },
  {
    id: "sports",
    label: "체대입시·유소년 스포츠",
    modules: { club: true, record: true, comp: true, meet: false, dating: false },
    brand: { name: "우리 체육관", description: "기록으로 보는 실력", headline: ["어제보다", "한 뼘 더"], colors: GREEN, themeColor: GREEN.night },
    settings: { club: { joinMode: "approval" } },
  },
  {
    id: "gym",
    label: "헬스장·PT",
    modules: { club: true, book: true, meet: false, dating: false },
    brand: { name: "우리 짐", description: "예약하고, QR로 출석하세요", headline: ["오늘 운동,", "예약부터"], colors: GREEN, themeColor: GREEN.night },
    settings: { club: { joinMode: "open" } },
  },
  {
    id: "venture",
    label: "공동창업 프로젝트",
    modules: { club: true, pay: true, venture: true, ideas: true, meet: false, dating: false },
    brand: { name: "우리 프로젝트", description: "쓸 사람이 같이 만드는 사업", headline: ["우리가 필요한 건,", "우리가 만든다"], colors: BLUE, themeColor: BLUE.night },
    settings: { club: { joinMode: "open" } },
  },
  {
    id: "local",
    label: "지역 번개",
    modules: { club: false, meet: true, dating: false },
    brand: { name: "동네 번개", description: "근처 사람들과 가볍게 만나요", headline: ["오늘 저녁,", "근처에서 만나요"], colors: WARM, themeColor: WARM.night },
    settings: {},
  },
  {
    id: "dating",
    label: "소개팅",
    modules: { club: false, meet: true, dating: true },
    brand: {},
    settings: {},
  },
];

export function findTemplate(id: unknown): TenantTemplate | null {
  return TEMPLATES.find((template) => template.id === id) ?? null;
}
