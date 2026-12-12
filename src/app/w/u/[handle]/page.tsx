import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { WebShell } from "@/components/web/WebShell";
import { rowChips, totalsChips } from "@/lib/ideas/portfolio";
import { PROFILE_INTRO, publicSpace } from "@/lib/ideas/space";
import { readSkill } from "@/lib/server/ideasStore";
import { accountOfHandle, noteWebVisit, readRecord, readSettings } from "@/lib/server/portfolioStore";
import { profileSid, readData, readSpace } from "@/lib/server/spaceStore";
import { inWebTenant, tenantHref } from "@/lib/server/webPage";

/**
 * 웹 공개 프로필 `/@<아이디>`(next.config.ts rewrites → /w/u/<아이디>) — 계정의 @아이디 그대로. 로그인 없이, 주인이 "웹 공개"를 켰을 때만(아니면 404).
 * 옛 주소 이름(따로 정하던 판)으로 오면 지금 @아이디 주소로 넘긴다.
 * 머리(첫 글자 · 이름 · @주소 · 기술 태그) · 이력 숫자 · 공개 공간의 누구나 메모 · 프로젝트(웹 공개 카드만 — 다른 멤버 것이라 비공개 카드는 숫자에만)
 * · 연락하기·앱에서 보기 → 앱 `/?profile=@이름`(로그인 뒤 프로필이 열림). 웹 방문은 날마다 수만 센다.
 */
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function profileOf(raw: string) {
  const handle = decodeURIComponent(raw).toLowerCase().replace(/^@/, "");
  const account = await accountOfHandle(handle);
  if (!account) return null;
  const settings = await readSettings(account);
  const [row] = await readAccounts([account]);
  if (!row?.handle || !settings.web) return null;
  if (row.handle !== handle) return { moved: row.handle } as const;
  return { account, handle, settings, bio: row.profile.bio, name: row.profile.nickname || "이름 없음", skills: (await readSkill(account))?.tags ?? [] };
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { handle } = await params;
  return inWebTenant(await searchParams, async ({ config }) => {
    const p = await profileOf(handle);
    if (!p || "moved" in p) return { title: config.name };
    const description = p.skills.map((t) => `#${t}`).join(" ") || config.description;
    return { title: `${p.name} · ${config.name}`, description, openGraph: { title: p.name, description, type: "profile", siteName: config.name } };
  });
}

export default async function Page({ params, searchParams }: Props) {
  const { handle } = await params;
  const search = await searchParams;
  return inWebTenant(search, async ({ config, tq }) => {
    const p = await profileOf(handle);
    if (!p) notFound();
    if ("moved" in p) permanentRedirect(tenantHref(`/@${p.moved}`, tq));
    await noteWebVisit(p.account);
    const sid = profileSid(p.account);
    const [record, space] = await Promise.all([readRecord(p.account), readSpace(sid)]);
    const shown = space.visibility === "public" ? publicSpace(space) : null;
    const notes = shown ? shown.pages.flatMap((pg) => pg.blocks.filter((b) => b.kind === "notes")) : [];
    // 소개(intro) 블록 = 계정 소개(내 정보와 같은 값) — 옛 판에 블록에만 쓴 글은 소개가 빌 때.
    const texts = (
      await Promise.all(notes.map(async (b) => ({ title: b.title, text: (b.id === PROFILE_INTRO && p.bio) || (await readData(sid, b.id)).notes || "" })))
    ).filter((n) => n.text.trim());
    const rows = record.rows.filter((r) => r.web);
    const app = tenantHref("/", tq, { profile: `@${p.handle}` });
    return (
      <WebShell config={config} home={tenantHref("/w", tq)} app={tenantHref("/", tq)} install={tenantHref("/install", tq)}>
        <article className="mx-auto max-w-xl space-y-8 py-8">
          <header className="flex items-center gap-4">
            <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-[32px] font-semibold">{p.name.slice(0, 1)}</span>
            <div className="min-w-0 flex-1 space-y-1.5">
              <h1 className="truncate text-[26px] font-bold leading-snug">{p.name}</h1>
              <p className="text-[14px] text-muted">@{p.handle}</p>
              {p.skills.length > 0 && (
                <p className="flex flex-wrap gap-1.5">
                  {p.skills.map((t) => (
                    <span key={t} className="rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted">
                      #{t}
                    </span>
                  ))}
                </p>
              )}
            </div>
            {p.settings.contact && (
              <a href={app} className="shrink-0 rounded-full bg-marigold px-5 py-2 text-[15px] font-semibold text-night">
                연락하기
              </a>
            )}
          </header>

          {totalsChips(record.totals).length > 0 && (
            <p className="flex flex-wrap gap-x-5 gap-y-2">
              {totalsChips(record.totals).map((c) => (
                <span key={c.label} className="text-[14px] text-muted">
                  {c.label} <b className="text-[18px] font-semibold text-ink">{c.n}</b>
                </span>
              ))}
            </p>
          )}

          {texts.map((n, i) => (
            <section key={i} className="space-y-2">
              <h2 className="text-[15px] font-semibold">{n.title}</h2>
              <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{n.text}</p>
            </section>
          ))}

          {rows.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-[15px] font-semibold">프로젝트</h2>
              <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                {rows.map((r) => (
                  <li key={r.id}>
                    <a href={tenantHref(`/w/${r.id}`, tq)} className="flex items-center gap-3 px-4 py-3">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px]">{r.title}</span>
                        <span className="block truncate text-[12px] text-muted">{[r.made ? "만듦" : "", r.role, ...rowChips(r)].filter(Boolean).join(" · ")}</span>
                      </span>
                      {r.demo && <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]">데모</span>}
                      {r.structure && <span className="shrink-0 rounded-full border border-line px-2.5 py-0.5 text-[12px]">구조도</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <a href={app} className="block rounded-full border border-line py-3 text-center text-[15px]">
            앱에서 보기
          </a>
        </article>
      </WebShell>
    );
  });
}
