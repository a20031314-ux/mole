import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectTile } from "@/components/ideas/ProjectTile";
import { WebShell } from "@/components/web/WebShell";
import { webCard, webCardExtras } from "@/lib/server/ideasWeb";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 프로젝트 페이지 — 세 층:
 *   머리: 그림 · 이름 · 지금 상태 한 줄(회의 중 · 빈 자리 N · 써보고 싶어요 N — 있을 때만)
 *   할 일: 데모 써보기 / 써보고 싶어요, 그 밑에 문제(있으면 3줄까지)
 *   칸(?tab=): 후보(고르는 중일 때만, 처음 칸) · 자리(합류) · 요청(상위 3개 + 남기기)
 * 한 줄 소개는 둘러보기 카드에만(여기서는 문제와 겹침).
 * 합류·써보고 싶어요·회의 들어가기·요청 남기기는 앱(/?card=)으로 — 로그인 뒤에도 그 카드가 열린다(lib/ideas/pending.ts).
 * 공유 미리보기(카카오톡·검색)를 위해 서버에서 제목·설명을 채운다. 공개를 끄거나 보관되면 404.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  return inWebTenant(await searchParams, async ({ config }) => {
    const card = await webCard(id);
    if (!card) return { title: config.name };
    const line = card.look.line || card.problem;
    const open = card.open > 0 ? `빈 자리 ${card.open} · ` : "";
    return {
      title: `${card.title} · ${config.name}`,
      description: `${open}${line}`.slice(0, 160),
      openGraph: { title: card.title, description: `${open}${line}`.slice(0, 160), type: "article", siteName: config.name },
    };
  });
}

type Tab = "seats" | "requests" | "round";

export default async function Page({ params, searchParams }: Props) {
  const { id } = await params;
  const search = await searchParams;
  return inWebTenant(search, async ({ config, tq, tenant }) => {
    const card = await webCard(id);
    if (!card) notFound();
    const extras = await webCardExtras(card.id);
    const join = tenantHref("/", tq, { card: card.id });
    const demo = card.demo === "self" ? tenantHref("/", tq) : card.demo;
    const forming = card.status === "forming";
    const tabs: { id: Tab; label: string }[] = [
      ...(extras.round ? [{ id: "round" as const, label: `후보 ${extras.round.candidates}` }] : []),
      { id: "seats", label: "자리" },
      { id: "requests", label: extras.openRequests > 0 ? `요청 ${extras.openRequests}` : "요청" },
    ];
    // 처음 칸: 고르는 중인 후보 → 빈 자리가 있으면 자리 → 요청.
    const asked = tabs.find((t) => t.id === search.tab)?.id;
    const tab: Tab = asked ?? (extras.round ? "round" : forming && card.open > 0 ? "seats" : "requests");
    const tabHref = (next: Tab) => tenantHref(`/w/${card.id}`, tq, { tab: next });
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} app={tenantHref("/", tq)} install={tenantHref("/install", tq)}>
        <article className="mx-auto max-w-xl py-8">
          {/* 머리: 그림 · 이름 · 지금 상태(있을 때만) */}
          <header className="flex items-center gap-4">
            <ProjectTile
              kind={card.look.kind}
              title={card.title}
              size={72}
              src={card.look.image ? `/api/ideas/look?c=${card.id}&v=${card.look.image}&t=${tenant}` : ""}
              className="shrink-0 rounded-[20px]"
            />
            <div className="min-w-0 space-y-1.5">
              <h1 className="text-[24px] font-bold leading-snug">{card.title}</h1>
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-[14px]">
                {extras.meeting && (
                  <a href={join} className="flex items-center gap-1.5 text-marigold">
                    <span className="h-2 w-2 rounded-full bg-marigold" />
                    회의 중
                  </a>
                )}
                {forming && card.open > 0 && <span className="text-muted">빈 자리 {card.open}</span>}
                {card.waitlist > 0 && <span className="text-muted">써보고 싶어요 {card.waitlist}</span>}
              </p>
            </div>
          </header>

          {/* 할 일 두 개 */}
          <div className="mt-6 flex gap-2">
            {demo && (
              <a href={demo} target="_blank" rel="noreferrer" className="flex h-12 flex-1 items-center justify-center rounded-full bg-marigold text-[16px] font-semibold text-night">
                데모 써보기
              </a>
            )}
            <a href={join} className={`flex h-12 flex-1 items-center justify-center rounded-full text-[16px] ${demo ? "border border-line" : "bg-marigold font-semibold text-night"}`}>
              써보고 싶어요
            </a>
          </div>

          {card.problem && <p className="mt-6 line-clamp-3 whitespace-pre-wrap text-[16px] leading-relaxed">{card.problem}</p>}

          {/* 칸: 후보(고르는 중일 때) · 자리 · 요청 */}
          <nav aria-label="칸" className="mt-7 grid border-b border-line" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
            {tabs.map((t) => (
              <a
                key={t.id}
                href={tabHref(t.id)}
                aria-current={tab === t.id ? "page" : undefined}
                className={`-mb-px border-b-2 py-3 text-center text-[16px] ${tab === t.id ? "border-marigold font-semibold" : "border-transparent text-muted"}`}
              >
                {t.label}
              </a>
            ))}
          </nav>

          {tab === "round" && extras.round && (
            <section className="space-y-4 pt-5">
              <p className="text-[17px] font-semibold">{extras.round.title}</p>
              <a href={join} className="flex h-12 items-center justify-center rounded-full bg-marigold text-[16px] font-semibold text-night">
                써 보고 고르기
              </a>
            </section>
          )}

          {tab === "seats" && (
            <ul>
              {card.roles.map((r) => {
                const open = forming && r.filled < r.need;
                return (
                  <li key={r.name} className="flex h-14 items-center gap-3 border-b border-line">
                    <span className="flex-1 text-[16px]">{r.name}</span>
                    <span className="text-[14px] text-muted">
                      {r.filled}/{r.need}
                    </span>
                    {open ? (
                      <a href={join} className="flex h-9 w-16 items-center justify-center rounded-full bg-marigold text-[14px] font-semibold text-night">
                        합류
                      </a>
                    ) : (
                      <span className="w-16 text-center text-[13px] text-muted">찼음</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {tab === "requests" && (
            <section>
              <ul>
                {extras.requests.map((r, i) => (
                  <li key={i} className="flex items-start gap-3 border-b border-line py-3.5">
                    <span className="min-w-0 flex-1 text-[15px] leading-relaxed">
                      {r.bug && <span className="mr-1.5 text-[13px] font-semibold text-marigold">오류</span>}
                      {r.text}
                    </span>
                    <span className="shrink-0 pt-0.5 text-[13px] text-muted">
                      공감 {r.likes}
                      {r.same > 0 ? ` · 같은 의견 ${r.same}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
              <a href={join} className="mt-4 flex h-12 items-center justify-center rounded-full border border-line text-[15px]">
                요청 남기기
              </a>
            </section>
          )}
        </article>
      </WebShell>
    );
  });
}
