import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectTile } from "@/components/ideas/ProjectTile";
import { StructureTree } from "@/components/ideas/structure/Tree";
import { WebShell } from "@/components/web/WebShell";
import { webCard, webCardExtras } from "@/lib/server/ideasWeb";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";
import { demoAddress } from "@/lib/ideas/structureView";

/**
 * 웹 프로젝트 페이지(사용자 화면) — 두 층, 앱의 사용자 화면(PublicProject.tsx)과 같은 구조:
 *   머리: 아이콘(누르면 데모) · 이름 · 상태 줄(회의 중 · 써보고 싶어요 N · 함께하기) · [열기|받기]
 *   칸(?tab=): 소개(개요·기능 사용샷·데모·구조도 — 처음 칸) · 업데이트(후보 투표 → 앱 · 반영·결정·회의) · 구조도(화면 캡처, 보기 전용) · 채팅(최근 5개 이름 없이 · 회의 중이면 들어가기 → 앱)
 * 자리·요청·기록은 멤버 방에서만. 써보고 싶어요·함께하기·투표·채팅은 앱(/?card=)으로 — 로그인 뒤에도 그 카드가 열린다(lib/ideas/pending.ts).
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

type Tab = "intro" | "updates" | "map" | "chat";
const UPDATE_LABEL: Record<string, string> = { merge: "반영됨", decision: "결정", note: "회의" };
const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", timeZone: "Asia/Seoul" });
/** 설치형 데모(스토어·TestFlight·APK)면 "받기", 아니면 "열기". */
const demoAction = (url: string) => (/testflight\.apple\.com|apps\.apple\.com|play\.google\.com|\.apk(\?|$)/i.test(url) ? "받기" : "열기");

export default async function Page({ params, searchParams }: Props) {
  const { id } = await params;
  const search = await searchParams;
  return inWebTenant(search, async ({ config, tq, tenant }) => {
    const card = await webCard(id);
    if (!card) notFound();
    const extras = await webCardExtras(card.id);
    const app = tenantHref("/", tq, { card: card.id });
    const demo = card.demo === "self" ? tenantHref("/", tq) : card.demo;
    const tabs: { id: Tab; label: string }[] = [
      { id: "intro", label: "소개" },
      { id: "updates", label: "업데이트" },
      ...(extras.screens.length > 0 ? [{ id: "map" as const, label: "구조도" }] : []),
      { id: "chat", label: "채팅" },
    ];
    const asked = tabs.find((t) => t.id === search.tab)?.id;
    const tab: Tab = asked ?? (extras.meeting ? "chat" : extras.round ? "updates" : "intro");
    const intro = extras.intro;
    const shot = (image: string) => (image.startsWith("/api/") ? `${image}&t=${tenant}` : image);
    const introDemo = intro.demo.edited ? (intro.demo.url === "self" ? tenantHref("/", tq) : intro.demo.url) : demo;
    const features = intro.features;
    const tabHref = (next: Tab) => tenantHref(`/w/${card.id}`, tq, { tab: next });
    const tile = (
      <ProjectTile
        kind={card.look.kind}
        title={card.title}
        size={72}
        src={card.look.image ? `/api/ideas/look?c=${card.id}&v=${card.look.image}&t=${tenant}` : ""}
        className="rounded-[20px]"
      />
    );
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} app={tenantHref("/", tq)} install={tenantHref("/install", tq)}>
        <article className="mx-auto max-w-xl py-8">
          {/* 머리: 아이콘(누르면 데모) · 이름 · 상태 · [열기|받기] */}
          <header className="flex items-center gap-4">
            {demo ? (
              <a href={demo} target="_blank" rel="noreferrer" aria-label={`${card.title} ${demoAction(demo)}`} className="shrink-0">
                {tile}
              </a>
            ) : (
              <span className="shrink-0">{tile}</span>
            )}
            <div className="min-w-0 flex-1 space-y-1.5">
              <h1 className="truncate text-[22px] font-bold leading-snug">{card.title}</h1>
              <p className="flex flex-wrap gap-x-3 gap-y-1 text-[14px]">
                {extras.meeting && (
                  <a href={tabHref("chat")} className="flex items-center gap-1.5 text-marigold">
                    <span className="h-2 w-2 rounded-full bg-marigold" />
                    회의 중
                  </a>
                )}
                <a href={app} className="text-muted">
                  써보고 싶어요{card.waitlist > 0 ? ` ${card.waitlist}` : ""}
                </a>
                {card.status === "forming" && card.open > 0 && (
                  <a href={app} className="text-muted">
                    함께하기
                  </a>
                )}
              </p>
            </div>
            {demo && (
              <a href={demo} target="_blank" rel="noreferrer" className="shrink-0 rounded-full bg-marigold px-5 py-2 text-[15px] font-semibold text-night">
                {demoAction(demo)}
              </a>
            )}
          </header>

          {/* 칸: 업데이트 · 구조도 · 채팅 */}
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

          {tab === "intro" && (
            <div className="space-y-9 pt-6">
              {intro.overview.text && <p className="whitespace-pre-wrap text-[16px] leading-relaxed">{intro.overview.text}</p>}
              {features.length > 0 && (
                <section>
                  <h2 className="mb-4 text-[18px] font-semibold">기능</h2>
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
                    {features.map((f) => (
                      <li key={f.id}>
                        <div className="overflow-hidden rounded-2xl border border-line bg-surface" style={{ aspectRatio: "390 / 844" }}>
                          {f.image && (
                            // eslint-disable-next-line @next/next/no-img-element -- API·저장소 원본 그림
                            <img src={shot(f.image)} alt={f.title} loading="lazy" className="h-full w-full object-cover object-top" />
                          )}
                        </div>
                        <p className="mt-2 truncate text-[15px] font-semibold">{f.title}</p>
                        {f.text && <p className="mt-0.5 line-clamp-3 text-[13px] leading-snug text-muted">{f.text}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {introDemo && (
                <section>
                  <h2 className="mb-3 text-[18px] font-semibold">데모</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={introDemo} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night">
                      {demoAction(introDemo)}
                    </a>
                    {intro.demo.screens.map((s) => (
                      <a key={s.id} href={demoAddress(introDemo, s.open)} target="_blank" rel="noreferrer" className="rounded-full border border-line px-3 py-1.5 text-[13px]">
                        {s.label} ↗
                      </a>
                    ))}
                  </div>
                </section>
              )}
              {extras.screens.length > 0 && (
                <section>
                  <h2 className="mb-1 text-[18px] font-semibold">구조도</h2>
                  {intro.structure.note && <p className="mb-3 whitespace-pre-wrap text-[14px] text-muted">{intro.structure.note}</p>}
                  <StructureTree root={card.title} screens={extras.screens.map((s) => ({ ...s, image: shot(features.find((f) => f.screen === s.id)?.image ?? "") || s.image }))} />
                </section>
              )}
            </div>
          )}

          {tab === "updates" && (
            <section className="space-y-5 pt-5">
              {extras.round && (
                <a href={app} className="flex items-center gap-3 rounded-2xl border border-marigold px-4 py-4">
                  <span className="shrink-0 text-[14px] font-semibold text-marigold">후보 {extras.round.candidates}</span>
                  <span className="min-w-0 flex-1 truncate text-[16px]">{extras.round.title}</span>
                  <span className="shrink-0 text-[14px] text-marigold">써 보고 고르기</span>
                </a>
              )}
              {extras.updates.length > 0 ? (
                <ul className="divide-y divide-line">
                  {extras.updates.map((u, i) => (
                    <li key={i} className="flex items-baseline gap-3 py-3 text-[15px]">
                      <span className="w-14 shrink-0 text-[13px] text-marigold">{UPDATE_LABEL[u.kind] ?? "소식"}</span>
                      <span className="min-w-0 flex-1">{u.text}</span>
                      <span className="shrink-0 text-[12px] text-muted">{day(u.at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                !extras.round && <p className="py-10 text-center text-[14px] text-muted">아직 업데이트 없음</p>
              )}
            </section>
          )}

          {tab === "map" && (
            <div className="pt-5">
              <StructureTree root={card.title} screens={extras.screens} />
            </div>
          )}

          {tab === "chat" && (
            <section className="space-y-4 pt-5">
              {extras.meeting && (
                <a href={app} className="flex items-center gap-3 rounded-2xl border border-marigold px-4 py-3">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
                  <span className="min-w-0 flex-1 truncate text-[16px]">{extras.meeting.title}</span>
                  <span className="shrink-0 text-[14px] text-marigold">들어가기</span>
                </a>
              )}
              {extras.chat.length > 0 && (
                <ul className="space-y-2">
                  {extras.chat.map((m, i) => (
                    <li key={i} className={`w-fit max-w-[88%] rounded-2xl px-3 py-2 text-[15px] ${m.suggest ? "border border-marigold" : "bg-surface"}`}>
                      {m.suggest && <span className="mr-1.5 text-[12px] font-semibold text-marigold">건의</span>}
                      {m.text}
                    </li>
                  ))}
                </ul>
              )}
              <a href={app} className="flex h-12 items-center justify-center rounded-full border border-line text-[15px]">
                채팅 참여{extras.chatCount > 5 ? ` · ${extras.chatCount}` : ""}
              </a>
            </section>
          )}
        </article>
      </WebShell>
    );
  });
}
