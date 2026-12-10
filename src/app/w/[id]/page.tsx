import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Seats, WebShell } from "@/components/web/WebShell";
import { webCard } from "@/lib/server/ideasWeb";
import { ago, inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 프로젝트 페이지: 문제 · 역할 자리(빈 자리) · 데모 · 진행 기록(이름 없이) · 같이 하기.
 * 공유 미리보기(카카오톡·검색)를 위해 서버에서 제목·설명을 채운다. 공개를 끄거나 보관되면 404.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const KIND: Record<string, string> = { start: "시작", task: "끝낸 일", decision: "결정", merge: "반영" };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { id } = await params;
  return inWebTenant(await searchParams, async ({ config }) => {
    const card = await webCard(id);
    if (!card) return { title: config.name };
    const open = card.open > 0 ? `빈 자리 ${card.open} · ` : "";
    return {
      title: `${card.title} · ${config.name}`,
      description: `${open}${card.problem}`.slice(0, 160),
      openGraph: { title: card.title, description: `${open}${card.problem}`.slice(0, 160), type: "article", siteName: config.name },
    };
  });
}

export default async function Page({ params, searchParams }: Props) {
  const { id } = await params;
  const search = await searchParams;
  return inWebTenant(search, async ({ config, tq }) => {
    const card = await webCard(id);
    if (!card) notFound();
    const now = Date.now();
    const join = tenantHref("/", tq, { card: card.id });
    const demo = card.demo === "self" ? tenantHref("/", tq) : card.demo;
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} install={tenantHref("/install", tq)}>
        <article className="space-y-8 py-8">
          <header className="space-y-3">
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${card.status === "forming" ? "bg-marigold text-night" : "border border-line text-muted"}`}>
              {card.status === "forming" ? "모집 중" : "진행 중"}
            </span>
            <h1 className="text-[28px] font-semibold leading-snug">{card.title}</h1>
            <p className="whitespace-pre-wrap text-[16px] leading-relaxed text-muted">{card.problem}</p>
          </header>

          <section className="space-y-3">
            <h2 className="text-[14px] text-muted">{card.open > 0 ? `빈 자리 ${card.open}` : "자리"}</h2>
            <Seats roles={card.roles} size="lg" />
          </section>

          <dl className="grid grid-cols-3 gap-3 text-center">
            {(
              [
                ["참여", card.members],
                ["써보고 싶어요", card.waitlist],
                ["끝낸 일", card.doneTasks],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-2xl border border-line py-3">
                <dd className="text-[22px] font-semibold">{v}</dd>
                <dt className="text-[12px] text-muted">{k}</dt>
              </div>
            ))}
          </dl>

          {demo && (
            <a href={demo} target="_blank" rel="noreferrer" className="flex h-12 items-center justify-center rounded-2xl border border-line text-[15px]">
              데모 열기
            </a>
          )}

          {card.progress.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[14px] text-muted">진행</h2>
              <ol className="space-y-3 border-l-2 border-line pl-4">
                {card.progress.map((p, i) => (
                  <li key={i} className="space-y-0.5">
                    <p className="text-[12px] text-muted">
                      {KIND[p.kind] ?? p.kind} · {ago(p.at, now)}
                    </p>
                    <p className="text-[15px]">{p.text}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </article>

        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-night/95 backdrop-blur">
          <div className="mx-auto flex max-w-2xl gap-3 px-5 py-4" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
            <Link href={tenantHref("/w", tq)} className="flex h-12 items-center rounded-full border border-line px-5 text-[15px]">
              다른 프로젝트
            </Link>
            <a href={join} className="flex h-12 flex-1 items-center justify-center rounded-full bg-marigold text-[16px] font-semibold text-night">
              {card.status === "forming" && card.open > 0 ? "자리 잡기" : "써보고 싶어요"}
            </a>
          </div>
        </div>
      </WebShell>
    );
  });
}
