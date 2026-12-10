import type { Metadata } from "next";
import Link from "next/link";
import { Seats, WebShell } from "@/components/web/WebShell";
import { webCards } from "@/lib/server/ideasWeb";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 둘러보기: 방에서 "웹에 공개"를 켠 프로젝트 — 모집 중(빈 자리 많은 순), 진행 중.
 * 로그인 없이 열리고 검색·공유로 들어오는 첫 화면. 앱(APK)에는 싣지 않는다(scripts/build-capacitor.mjs).
 */
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return inWebTenant(await searchParams, async ({ config }) => ({
    title: `${config.name} · 프로젝트`,
    description: config.description,
    openGraph: { title: config.name, description: config.description, type: "website" },
  }));
}

export default async function Page({ searchParams }: Props) {
  const search = await searchParams;
  return inWebTenant(search, async ({ config, tq }) => {
    const cards = await webCards();
    const forming = cards.filter((c) => c.status === "forming");
    const started = cards.filter((c) => c.status === "started");
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} install={tenantHref("/install", tq)}>
        <section className="py-10">
          {config.headline.map((line) => (
            <p key={line} className="text-[28px] font-semibold leading-snug">
              {line}
            </p>
          ))}
          <a href={tenantHref("/", tq)} className="mt-6 inline-flex h-12 items-center rounded-full bg-marigold px-6 text-[16px] font-semibold text-night">
            시작하기
          </a>
        </section>
        {[
          { title: "모집 중", list: forming },
          { title: "진행 중", list: started },
        ]
          .filter((g) => g.list.length > 0)
          .map((g) => (
            <section key={g.title} className="space-y-3 pb-8">
              <h2 className="text-[14px] text-muted">
                {g.title} {g.list.length}
              </h2>
              <ul className="space-y-3">
                {g.list.map((c) => (
                  <li key={c.id}>
                    <Link href={tenantHref(`/w/${c.id}`, tq)} className="block space-y-3 rounded-2xl border border-line bg-surface p-5 transition-colors hover:border-marigold/60">
                      <div className="flex items-start gap-3">
                        <h3 className="min-w-0 flex-1 text-[18px] font-semibold leading-snug">{c.title}</h3>
                        {c.open > 0 && <span className="shrink-0 rounded-full bg-marigold px-2.5 py-0.5 text-[12px] font-semibold text-night">빈 자리 {c.open}</span>}
                      </div>
                      <p className="line-clamp-2 text-[14px] leading-relaxed text-muted">{c.problem}</p>
                      <Seats roles={c.roles} />
                      <p className="text-[12px] text-muted">
                        {c.members}명 참여 · 써보고 싶어요 {c.waitlist}
                        {c.doneTasks > 0 && ` · 끝낸 일 ${c.doneTasks}`}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        {cards.length === 0 && <p className="py-10 text-center text-[14px] text-muted">공개된 프로젝트 없음</p>}
      </WebShell>
    );
  });
}
