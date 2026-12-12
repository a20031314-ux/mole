"use client";

import { useState, type ReactNode } from "react";
import { roomApi, shotSrc } from "@/lib/ideas/client";
import { SHOTS_SECRET_NAME, SHOTS_WORKFLOW_PATH, shotsWorkflow, type IntroFeatureView, type IntroView } from "@/lib/ideas/intro";
import { githubLinks } from "@/lib/ideas/setup";
import { shotImageOf } from "@/lib/ideas/shotImage";
import { demoAddress } from "@/lib/ideas/structureView";
import { Button, Sheet, inputClass } from "../ui";
import { FileBox, Row } from "./SetupPane";
import { StructureTree, type TreeScreen } from "./structure/Tree";

/**
 * 서비스 소개 — 개요 · 기능(화면마다 사용샷) · 데모 · 구조도. 자동으로 채워지고(intro.ts), 멤버는 칸마다 고친다.
 * 고친 칸에는 "직접 고침" + "자동으로"(고친 값을 지우고 다시 자동). 기능은 장마다(이름·글·숨기기·사진 바꾸기).
 * 사용샷 자동 캡처: 저장소에 mole-shots.yml(배포가 끝나면 GitHub Actions가 화면마다 찍어 올림) + Secrets MOLE_SECRET = 방 웹훅 비밀 값.
 *
 * 쓰는 곳: 사용자 화면 "소개" 칸(보기만), 방 "써보기 › 소개"(edit). 웹 /w/<카드>?tab=intro는 서버 그림(같은 순서).
 */

export type IntroEditCtx = {
  cardId: string;
  busy: boolean;
  run: (work: () => Promise<unknown>) => void;
  repo: string;
  secret: string;
  shotsUrl: string;
};

/** 구조도 나무에 쓸 화면들 — 작은 캡처는 소개 사용샷(없으면 원래 캡처). */
export function introTree(intro: IntroView, screens: { id: string; label: string; image?: string; parts: { id: string; label: string; parent?: string | null; kind?: "screen" | "part" }[] }[]): TreeScreen[] {
  return screens.map((s) => {
    const shot = intro.features.find((f) => f.screen === s.id)?.image ?? "";
    return { id: s.id, label: s.label, image: shot ? shotSrc(shot) : (s.image ?? ""), parts: s.parts.map((p) => ({ id: p.id, label: p.label, parent: p.parent ?? null, kind: p.kind ?? "part" })) };
  });
}

const day = (at: number) => new Date(at).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });

export function IntroPane({
  intro,
  screens,
  demoBase,
  edit,
  onScreen,
}: {
  intro: IntroView;
  screens: TreeScreen[];
  /** 데모 주소를 푼 것("self"면 이 서비스 주소). "" = 데모 없음. */
  demoBase: string;
  edit?: IntroEditCtx;
  /** 화면을 데모로 열기(방 안 데모 창). 없으면 새 창. */
  onScreen?: (screen: { open: string; label: string }) => void;
}) {
  const [picked, setPicked] = useState<IntroFeatureView | null>(null);
  const [shotsSetup, setShotsSetup] = useState(false);
  const shown = intro.features.filter((f) => edit || !f.hidden);
  const demo = intro.demo.edited ? (intro.demo.url === "self" ? demoBase : intro.demo.url) : demoBase;
  const open = (s: { open: string; label: string }) => (onScreen ? onScreen(s) : window.open(demoAddress(demo, s.open), "_blank", "noopener"));
  const save = (body: Parameters<typeof roomApi.introEdit>[1]) => edit && edit.run(() => roomApi.introEdit(edit.cardId, body));

  return (
    <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-4 pb-10 pt-4">
      {/* 개요 */}
      <Section title="개요" edited={intro.overview.edited} edit={edit} onReset={() => save({ section: "overview", value: null })}>
        <TextBlock value={intro.overview.text} edit={edit} max={1200} rows={5} onSave={(value) => save({ section: "overview", value })} empty="개요 없음" />
      </Section>

      {/* 기능 — 화면마다 실제 사용샷 */}
      {shown.length > 0 && (
        <Section
          title="기능"
          edited={shown.some((f) => f.edited || f.hidden)}
          edit={edit}
          onReset={() => save({ section: "features", reset: true })}
          end={
            edit &&
            intro.shots.total > 0 && (
              <button className="text-[13px] text-muted" onClick={() => setShotsSetup(true)}>
                사용샷 {intro.shots.auto + intro.shots.user}/{intro.shots.total}
                {intro.shots.at > 0 ? ` · ${day(intro.shots.at)}` : ""}
              </button>
            )
          }
        >
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3">
            {shown.map((f) => (
              <li key={f.id} className={f.hidden ? "opacity-40" : ""}>
                <button className="block w-full text-start" onClick={() => setPicked(f)}>
                  <Shot feature={f} />
                  <p className="mt-2 truncate text-[15px] font-semibold">{f.title}</p>
                  {f.text && <p className="mt-0.5 line-clamp-3 text-[13px] leading-snug text-muted">{f.text}</p>}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {/* 데모 */}
      <Section title="데모" edited={intro.demo.edited} edit={edit} onReset={() => save({ section: "demo", value: null })}>
        <DemoBlock
          demo={demo}
          screens={intro.demo.screens}
          onScreen={open}
          edit={edit}
          value={intro.demo.url}
          onSave={(value) => save({ section: "demo", value })}
        />
      </Section>

      {/* 구조도 */}
      {screens.length > 0 && (
        <Section title="구조도" edited={intro.structure.edited} edit={edit} onReset={() => save({ section: "structure", value: null })}>
          <TextBlock value={intro.structure.note} edit={edit} max={400} rows={3} onSave={(value) => save({ section: "structure", value })} small />
          <div className="pt-3">
            <StructureTree root={intro.title} screens={screens} />
          </div>
        </Section>
      )}

      {picked && (
        <FeatureSheet
          key={picked.id}
          feature={intro.features.find((f) => f.id === picked.id) ?? picked}
          demo={demo}
          edit={edit}
          onClose={() => setPicked(null)}
          onOpen={picked.screen ? () => open({ open: picked.open, label: picked.title }) : undefined}
        />
      )}
      {shotsSetup && edit && <ShotsSheet edit={edit} intro={intro} onClose={() => setShotsSetup(false)} />}
    </div>
  );
}

function Section({ title, edited, edit, onReset, end, children }: { title: string; edited: boolean; edit?: IntroEditCtx; onReset: () => void; end?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-3">
        <h3 className="flex-1 text-[17px] font-semibold">{title}</h3>
        {end}
        {edit && edited && (
          <>
            <span className="text-[12px] text-muted">직접 고침</span>
            <button className="text-[13px] text-marigold" disabled={edit.busy} onClick={onReset}>
              자동으로
            </button>
          </>
        )}
      </div>
      {children}
    </section>
  );
}

function TextBlock({ value, edit, max, rows, onSave, empty = "", small = false }: { value: string; edit?: IntroEditCtx; max: number; rows: number; onSave: (value: string) => void; empty?: string; small?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing && edit) {
    return (
      <div className="space-y-2">
        <textarea className={`${inputClass} resize-y`} rows={rows} maxLength={max} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div className="flex gap-2">
          <Button
            className="h-10"
            disabled={edit.busy}
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
          >
            저장
          </Button>
          <Button tone="quiet" className="h-10" onClick={() => setEditing(false)}>
            취소
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <p className={`min-w-0 flex-1 whitespace-pre-wrap ${small ? "text-[14px] text-muted" : "text-[15px] leading-relaxed"}`}>{value || (edit ? empty : "")}</p>
      {edit && (
        <button
          className="shrink-0 text-[13px] text-muted"
          onClick={() => {
            setDraft(value);
            setEditing(true);
          }}
        >
          고치기
        </button>
      )}
    </div>
  );
}

function Shot({ feature, big = false }: { feature: IntroFeatureView; big?: boolean }) {
  const src = shotSrc(feature.image);
  return (
    <div className={`overflow-hidden rounded-2xl border border-line bg-surface ${big ? "mx-auto w-full max-w-[300px]" : ""}`} style={{ aspectRatio: "390 / 844" }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- API·저장소 원본 그림이라 next/image를 쓰지 않는다
        <img src={src} alt={feature.title} loading="lazy" className="h-full w-full object-cover object-top" />
      ) : (
        <div className="flex h-full items-center justify-center text-[12px] text-muted">{feature.screen ? "사용샷 없음" : ""}</div>
      )}
    </div>
  );
}

function DemoBlock({ demo, screens, onScreen, edit, value, onSave }: { demo: string; screens: { id: string; label: string; open: string }[]; onScreen: (s: { open: string; label: string }) => void; edit?: IntroEditCtx; value: string; onSave: (value: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value === "self" ? "" : value);
  if (editing && edit) {
    return (
      <div className="space-y-2">
        <input className={inputClass} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://…" inputMode="url" aria-label="데모 주소" />
        <div className="flex gap-2">
          <Button
            className="h-10"
            disabled={edit.busy}
            onClick={() => {
              onSave(draft.trim());
              setEditing(false);
            }}
          >
            저장
          </Button>
          <Button tone="quiet" className="h-10" onClick={() => setEditing(false)}>
            취소
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        {demo ? (
          <a href={demo} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night">
            열기
          </a>
        ) : (
          <span className="text-[14px] text-muted">데모 없음</span>
        )}
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{demo.replace(/^https:\/\//, "")}</span>
        {edit && (
          <button className="shrink-0 text-[13px] text-muted" onClick={() => setEditing(true)}>
            고치기
          </button>
        )}
      </div>
      {demo && screens.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {screens.map((s) => (
            <button key={s.id} className="rounded-full border border-line px-3 py-1.5 text-[13px]" onClick={() => onScreen(s)}>
              {s.label} ↗
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 기능 한 장: 큰 사용샷 · 글 · 이 화면 열기. 멤버는 이름·글 고치기, 숨기기, 사진 바꾸기·자동 사진으로. */
function FeatureSheet({ feature, demo, edit, onClose, onOpen }: { feature: IntroFeatureView; demo: string; edit?: IntroEditCtx; onClose: () => void; onOpen?: () => void }) {
  const [title, setTitle] = useState(feature.title);
  const [text, setText] = useState(feature.text);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const changed = title !== feature.title || text !== feature.text;
  const run = (work: () => Promise<unknown>) => edit?.run(work);
  async function upload(file: File | undefined) {
    if (!file || !edit) return;
    setUploading(true);
    setError("");
    try {
      const image = await shotImageOf(file);
      run(() => roomApi.introShot(edit.cardId, feature.screen, image));
    } catch {
      setError("그림을 읽을 수 없어요");
    } finally {
      setUploading(false);
    }
  }
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        <Shot feature={feature} big />
        {edit ? (
          <div className="space-y-2">
            <input className={inputClass} value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} aria-label="이름" />
            <textarea className={`${inputClass} resize-y`} rows={3} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} aria-label="글" />
            <div className="flex flex-wrap gap-2">
              <Button className="h-10" disabled={edit.busy || !changed} onClick={() => run(() => roomApi.introEdit(edit.cardId, { section: "feature", id: feature.id, title, text }))}>
                저장
              </Button>
              {feature.edited && (
                <Button tone="quiet" className="h-10" disabled={edit.busy} onClick={() => run(() => roomApi.introEdit(edit.cardId, { section: "feature", id: feature.id, reset: true }))}>
                  자동 글로
                </Button>
              )}
              <Button tone="quiet" className="h-10" disabled={edit.busy} onClick={() => run(() => roomApi.introEdit(edit.cardId, { section: "feature", id: feature.id, hidden: !feature.hidden }))}>
                {feature.hidden ? "보이기" : "숨기기"}
              </Button>
            </div>
            {feature.screen && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label className={`inline-flex h-10 cursor-pointer items-center rounded-full border border-line px-4 text-[14px] ${uploading || edit.busy ? "opacity-40" : ""}`}>
                  사진 바꾸기
                  <input type="file" accept="image/*" className="hidden" disabled={uploading || edit.busy} onChange={(e) => upload(e.target.files?.[0])} />
                </label>
                {feature.from === "user" && (
                  <Button tone="quiet" className="h-10" disabled={edit.busy} onClick={() => run(() => roomApi.introShot(edit.cardId, feature.screen, ""))}>
                    자동 사진으로
                  </Button>
                )}
                {error && <span className="text-[13px] text-rose">{error}</span>}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            <p className="text-[17px] font-semibold">{feature.title}</p>
            {feature.text && <p className="text-[15px] leading-relaxed text-muted">{feature.text}</p>}
          </div>
        )}
        {onOpen && demo && (
          <Button tone="quiet" className="h-11 w-full" onClick={onOpen}>
            이 화면 열기
          </Button>
        )}
      </div>
    </Sheet>
  );
}

/** 사용샷 자동 캡처 켜기: ① 워크플로 파일 ② Secrets ③ 지금 찍기(Actions). */
function ShotsSheet({ edit, intro, onClose }: { edit: IntroEditCtx; intro: IntroView; onClose: () => void }) {
  const links = edit.repo ? githubLinks(edit.repo) : null;
  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4 text-[14px]">
        <p className="text-[16px] font-semibold">
          사용샷 {intro.shots.auto + intro.shots.user}/{intro.shots.total}
          {intro.shots.at > 0 && <span className="ml-2 text-[13px] font-normal text-muted">자동 캡처 {day(intro.shots.at)}</span>}
        </p>
        {links ? (
          <ol className="space-y-3">
            <li className="space-y-2">
              <p className="text-muted">① 워크플로</p>
              <FileBox path={SHOTS_WORKFLOW_PATH} text={shotsWorkflow(edit.shotsUrl)} repo={edit.repo} />
            </li>
            <li className="space-y-2">
              <p className="flex items-center gap-2 text-muted">
                ② Secrets
                <a className="text-marigold" href={links.secrets} target="_blank" rel="noreferrer">
                  추가 ↗
                </a>
              </p>
              <Row label="이름" value={SHOTS_SECRET_NAME} />
              <Row label="값" value={edit.secret} />
            </li>
            <li className="space-y-2">
              <p className="text-muted">③ 배포가 끝날 때마다 · 지금</p>
              <a className="inline-flex h-10 items-center rounded-full border border-line px-4" href={`https://github.com/${edit.repo}/actions/workflows/${SHOTS_WORKFLOW_PATH.split("/").pop()}`} target="_blank" rel="noreferrer">
                지금 찍기 ↗
              </a>
            </li>
          </ol>
        ) : (
          <p className="text-muted">저장소 없음</p>
        )}
      </div>
    </Sheet>
  );
}
