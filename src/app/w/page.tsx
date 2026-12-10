import type { Metadata } from "next";
import Link from "next/link";
import { ProjectTile } from "@/components/ideas/ProjectTile";
import { WebShell } from "@/components/web/WebShell";
import { SortSelect } from "@/components/web/SortSelect";
import { CARD_CATEGORIES, type CardCategory } from "@/lib/ideas/rules";
import { WEB_SORTS, webCards, type WebCard, type WebSort } from "@/lib/server/ideasWeb";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 둘러보기: 방에서 "웹에 공개"를 켠 프로젝트를 한 격자로(모집 중·진행 중을 나누지 않음).
 * 위에 찾기(q) · 분류(c — 가게가 분류를 켰을 때만, 기본 끔) · 정렬(s) · 프로젝트 올리기. 카드 = 그림(아이콘·대표 이미지·통째 카드) + 이름 + 한 줄 + 상태 하나.
 * 로그인 없이 열리고 검색·공유로 들어오는 첫 화면. 앱(APK)에는 싣지 않는다(scripts/build-capacitor.mjs).
 */
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return inWebTenant(await searchParams, async ({ config }) => ({
    title: `${config.name} · 프로젝트`,
    description: config.description,
    openGraph: { title: config.name, description: config.description, type: "website" },
  }));
}

/** 카드 아래 상태 한 줄: 빈 자리 → 데모 → 써보고 싶어요. */
function metaOf(c: WebCard): { text: string; strong: boolean } {
  if (c.status === "forming" && c.open > 0) return { text: `빈 자리 ${c.open}`, strong: true };
  if (c.demo) return { text: "데모 있음", strong: false };
  return { text: `써보고 싶어요 ${c.waitlist}`, strong: false };
}

export default async function Page({ searchParams }: Props) {
  const search = await searchParams;
  const q = one(search.q).slice(0, 40);
  const asked = CARD_CATEGORIES.find((c) => c.id === one(search.c))?.id ?? "";
  const sort: WebSort = WEB_SORTS.find((s) => s.id === one(search.s))?.id ?? "new";
  return inWebTenant(search, async ({ config, tq, tenant }) => {
    // 분류 칩은 가게가 켰을 때만(기본 끔 — 프로젝트가 적을 땐 한 목록이 낫다).
    const category: CardCategory | "" = config.ideasCategories ? asked : "";
    const cards = await webCards({ q, category, sort });
    const href = (next: { c?: CardCategory | "" }) =>
      tenantHref("/w", tq, Object.fromEntries(Object.entries({ q, c: next.c ?? category, s: sort === "new" ? "" : sort }).filter(([, v]) => v)) as Record<string, string>);
    const hidden = Object.fromEntries(Object.entries({ t: tq, c: category, s: sort === "new" ? "" : sort }).filter(([, v]) => v)) as Record<string, string>;
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} app={tenantHref("/", tq)} install={tenantHref("/install", tq)} search={{ q, hidden }}>
        <div className="flex flex-wrap items-center gap-3 py-7">
          {config.ideasCategories && (
          <nav aria-label="분류" className="flex gap-2 overflow-x-auto">
            {[{ id: "" as const, label: "전체" }, ...CARD_CATEGORIES].map((c) => (
              <Link
                key={c.id || "all"}
                href={href({ c: c.id })}
                aria-current={category === c.id ? "page" : undefined}
                className={`flex h-10 shrink-0 items-center rounded-full border px-4 text-[14px] ${category === c.id ? "border-marigold bg-marigold/10 text-marigold" : "border-line"}`}
              >
                {c.label}
              </Link>
            ))}
          </nav>
          )}
          <div className="ml-auto flex items-center gap-3">
            <SortSelect value={sort} options={WEB_SORTS} />
            <a href={tenantHref("/", tq)} className="flex h-10 items-center gap-1.5 rounded-full border border-marigold bg-marigold/10 px-4 text-[14px] font-semibold text-marigold">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
                <path d="M12 5v14M5 12h14" />
              </svg>
              프로젝트 올리기
            </a>
          </div>
        </div>
        {cards.length === 0 ? (
          <p className="py-16 text-center text-[15px] text-muted">{q || category ? "찾는 프로젝트 없음" : "공개된 프로젝트 없음"}</p>
        ) : (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(220px,1fr))] sm:gap-x-5 sm:gap-y-8">
            {cards.map((c) => {
              const meta = metaOf(c);
              return (
                <li key={c.id}>
                  <Link href={tenantHref(`/w/${c.id}`, tq)} className="group flex flex-col gap-1.5">
                    <ProjectTile
                      kind={c.look.kind}
                      title={c.title}
                      src={c.look.image ? `/api/ideas/look?c=${c.id}&v=${c.look.image}&t=${tenant}` : ""}
                      className="w-full rounded-[20px] transition-colors group-hover:border-marigold/60"
                    />
                    <span className="mt-1.5 text-[16px] font-semibold leading-snug">{c.title}</span>
                    <span className="line-clamp-2 text-[13px] leading-relaxed text-muted">{c.look.line || c.problem}</span>
                    <span className={`text-[12px] ${meta.strong ? "text-marigold" : "text-muted"}`}>{meta.text}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </WebShell>
    );
  });
}
