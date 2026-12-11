import { brand } from "../../brand.config.ts";

/**
 * 앱 로고 — brand.config.ts의 `logo`(없으면 이름 글자만).
 *   mark  마크 SVG(public 안 주소). 화면은 BrandMark가 글자색으로 칠한다(가장자리 흐림은 SVG 투명도 그대로).
 *   icon  앱 아이콘 PNG 앞부분 — `<icon>-192.png`·`-512.png`·`-180.png`가 있어야 한다(올린 가게 아이콘이 없을 때 /api/tenant/icon이 보냄).
 * 가게가 이름을 바꿨으면(다른 고객 가게) 이 로고를 쓰지 않는다.
 */
export type BrandLogo = { mark: string; icon: string };

const logo: BrandLogo | null = (brand as { logo?: BrandLogo }).logo ?? null;

export function logoFor(name: string): BrandLogo | null {
  return logo && name === brand.name ? logo : null;
}
