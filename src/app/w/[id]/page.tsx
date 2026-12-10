import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectTile } from "@/components/ideas/ProjectTile";
import { WebShell } from "@/components/web/WebShell";
import { webCard, webCardExtras } from "@/lib/server/ideasWeb";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 프로젝트 페이지: 그림·이름·한 줄 → (회의 중 · 후보 고르는 중) → 데모 써보기 / 써보고 싶어요 → 소개 → 자리(역할마다 찬 수, 합류) → 요청 상위 3개.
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
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} app={tenantHref("/", tq)} install={tenantHref("/install", tq)}>
        <article className="mx-auto max-w-xl space-y-7 py-8">
          <header className="flex items-center gap-4">
            <ProjectTile
              kind={card.look.kind}
              title={card.title}
              size={84}
              src={card.look.image ? `/api/ideas/look?c=${card.id}&v=${card.look.image}&t=${tenant}` : ""}
              className="shrink-0 rounded-[22px]"
            />
            <div className="min-w-0">
              <h1 className="text-[24px] font-bold leading-snug">{card.title}</h1>
              {card.look.line && <p className="mt-1 text-[15px] leading-relaxed text-muted">{card.look.line}</p>}
            </div>
          </header>

          {extras.meeting && (
            <a href={join} className="flex h-14 items-center gap-3 rounded-2xl border border-marigold px-4">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
              <span className="min-w-0 flex-1 truncate text-[16px]">{extras.meeting.title}</span>
              <span className="shrink-0 text-[15px] text-marigold">회의 중</span>
            </a>
          )}

          {extras.round && (
            <a href={join} className="flex h-14 items-center gap-3 rounded-2xl border border-line px-4">
              <span className="shrink-0 text-[15px] font-semibold text-marigold">후보 {extras.round.candidates}</span>
              <span className="min-w-0 flex-1 truncate text-[16px]">{extras.round.title}</span>
              <span className="shrink-0 text-[15px] text-marigold">써 보고 고르기</span>
            </a>
          )}

          <div className="flex gap-2">
            {demo && (
              <a href={demo} target="_blank" rel="noreferrer" className="flex h-12 flex-1 items-center justify-center rounded-full bg-marigold text-[16px] font-semibold text-night">
                데모 써보기
              </a>
            )}
            <a
              href={join}
              className={`flex h-12 flex-1 items-center justify-center rounded-full text-[16px] ${demo ? "border border-line" : "bg-marigold font-semibold text-night"}`}
            >
              써보고 싶어요 {card.waitlist > 0 ? card.waitlist : ""}
            </a>
          </div>

          <p className="whitespace-pre-wrap text-[16px] leading-relaxed">{card.problem}</p>

          <section>
            <h2 className="mb-1 text-[14px] text-muted">자리</h2>
            <ul>
              {card.roles.map((r) => {
                const open = forming && r.filled < r.need;
                return (
                  <li key={r.name} className="flex h-14 items-center gap-3 border-t border-line">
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
          </section>

          <section>
            <div className="mb-1 flex items-baseline justify-between">
              <h2 className="text-[14px] text-muted">요청 {extras.openRequests > 0 ? extras.openRequests : ""}</h2>
              <a href={join} className="text-[14px] text-marigold">
                요청 남기기
              </a>
            </div>
            <ul>
              {extras.requests.map((r, i) => (
                <li key={i} className="flex items-start gap-3 border-t border-line py-3.5">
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
          </section>
        </article>
      </WebShell>
    );
  });
}
