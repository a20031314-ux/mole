"use client";

import { useCallback, useEffect, useState } from "react";
import { spaceApi, type SpaceView } from "@/lib/ideas/spaceClient";
import { BLOCK_LABEL, KINDS_FOR, SHORTCUTS, SHORTCUT_LABEL, type BlockKind, type BlockHeight, type ShortcutTarget, type Space, type SpaceBlock, type SpacePage } from "@/lib/ideas/space";
import { Button, Chip, ErrorLine, Sheet, inputClass } from "../../ui";
import { useWide } from "@/lib/wide";
import { ChatBlock, ChecklistBlock, CustomBlock, NotesBlock, ProjectsBlock, ShortcutBlock } from "./Blocks";
import { VoiceBlock } from "./Voice";
import { TeamTime } from "../time/TeamTime";
import { DesignEditor, DesignView } from "./Design";
import { starterDesign, type DesignNode } from "@/lib/ideas/design";
import { AGENT_KINDS, workflowOf } from "@/lib/ideas/space";
import { CoordinatorBlock, OutputsBlock, StatusBlock, StatusRow, ThreadBlock, ThreadsBlock } from "./Agent";
import { WorkflowSheet, TemplateSheet } from "./Workflow";
import { workbenchApi } from "@/lib/ideas/workbenchClient";
import { JobsPane } from "../JobsPane";
import { readCachedAccount } from "@community/core/account/session.ts";
import type { ProjectStatus } from "@/lib/ideas/workbench";

/**
 * 방 "공간" 칸 — 프로젝트마다 자유롭게 꾸미는 워크스페이스(lib/ideas/space.ts).
 *   위: 페이지 칩 · ✦ 만들기(에이전트에게 말하기) · 편집
 *   가운데: 블록(넓은 화면 2열, half 둘이 한 줄)
 *   편집: 블록 더하기·빼기·옮기기·이름·크기·색·높이·코드, 페이지 이름·더하기·빼기, 기록(예전 판·기본 템플릿)으로 되돌리기,
 *         작업 방식(역할·묻기·저절로 스레드 — 배치와 같은 문서), 템플릿(내 작업 형태로 저장·다른 프로젝트에 씌우기)
 *   에이전트 블록(상태창·코디네이터·스레드 목록·스레드·결과물)은 Agent.tsx — 엔진 /api/ideas/workbench 하나만 쓴다.
 * 저장하면 모든 멤버 화면이 5초 안에 바뀐다(배포 없이 프로젝트 데이터).
 */

const HEIGHT: Record<BlockHeight, string> = {
  1: "h-[120px]",
  2: "h-[300px]",
  3: "h-[460px]",
};
const EXAMPLES = ["칸반 보드 만들어줘", "회의록 페이지", "입찰 보드 만들어줘", "보이스룸 회의실 만들어줘", "출시 준비 페이지"];
const PROFILE_EXAMPLES = ["포트폴리오 페이지 만들어줘", "내 작업물 갤러리", "커피챗 신청 받기"];
const STARTER_CODE = `<div style="padding:12px">
  <button id="b" style="background:var(--marigold);color:var(--night);border:0;border-radius:10px;padding:10px 16px;font-size:15px">+1</button>
  <span id="n" style="margin-left:12px">0</span>
</div>
<script>
  const n = document.getElementById("n");
  const show = async () => (n.textContent = (await mole.get("count")) ?? 0);
  document.getElementById("b").onclick = async () => {
    await mole.set("count", ((await mole.get("count")) ?? 0) + 1);
    show();
  };
  show();
  setInterval(show, 3000);
</script>`;

const rid = () => Math.random().toString(36).slice(2, 10);
const ago = (at: number) =>
  new Date(at).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * visitor: 멤버가 아닌 사람(프로젝트 화면 "공간" 칸) — 공개 블록만, 만들기·편집 없음, 메모·체크리스트는 읽기만.
 */
export function SpacePane({
  cardId,
  open,
  available,
  visitor = false,
  profile = false,
}: {
  cardId: string;
  /** 사람 프로필 공간(Profile.tsx) — 바로가기 대신 참여 프로젝트. */
  profile?: boolean;
  open?: (target: ShortcutTarget) => void;
  available?: (target: ShortcutTarget) => boolean;
  visitor?: boolean;
}) {
  const wide = useWide();
  const [view, setView] = useState<SpaceView | null>(null);
  const [pageId, setPageId] = useState<string>("");
  const [draft, setDraft] = useState<Space | null>(null);
  const [stale, setStale] = useState(false);
  const [making, setMaking] = useState(false);
  const [history, setHistory] = useState(false);
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [visitorStatus, setVisitorStatus] = useState<ProjectStatus | null>(null);
  /** 캔버스로 그리는 중인 블록. */
  const [drawing, setDrawing] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    const read: Promise<SpaceView | null> = visitor
      ? spaceApi.publicView(cardId).then((r) =>
          r.space
            ? {
                space: r.space,
                history: [],
                aiReady: false,
                me: "",
                name: r.name,
              }
            : null,
        )
      : spaceApi.get(cardId);
    read.then((next) => {
      if (!next) {
        setView(null);
        setError(new Error("NOT_FOUND"));
        return;
      }
      setView(next);
      setStale(false);
      setError(null);
    }, setError);
  }, [cardId, visitor]);
  useEffect(load, [load]);

  // 구경하는 사람(프로젝트 공개 공간) — 상태창의 "구경 n명"에 세고, 상태창은 숫자만 받는다.
  useEffect(() => {
    if (!visitor || profile) return;
    const tick = () => {
      workbenchApi.seen(cardId, false).catch(() => {});
      workbenchApi.status([cardId]).then((r) => setVisitorStatus(r.status[cardId] ?? null), () => {});
    };
    tick();
    const timer = setInterval(tick, 10_000);
    return () => clearInterval(timer);
  }, [cardId, visitor, profile]);

  // 실시간 맞춤: 5초마다 판(at)만 보고, 바뀌었으면 다시 읽는다. 편집 중이면 덮지 않고 알린다.
  const at = view?.space.at;
  const editing = draft !== null;
  useEffect(() => {
    if (at === undefined) return;
    const timer = setInterval(
      () => {
        (visitor ? spaceApi.publicView(cardId).then((r) => ({ at: r.space?.at ?? -1 })) : spaceApi.version(cardId)).then(
          (r) => {
            if (r.at === at) return;
            if (editing) setStale(true);
            else load();
          },
          () => {},
        );
      },
      visitor ? 10_000 : 5000,
    );
    return () => clearInterval(timer);
  }, [cardId, at, editing, load, visitor]);

  async function run(work: () => Promise<{ space: Space; pageId?: string }>) {
    setBusy(true);
    try {
      const r = await work();
      setView((v) => (v ? { ...v, space: r.space } : v));
      if (r.pageId) setPageId(r.pageId);
      setError(null);
      load();
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return (
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
    );
  }

  const space = draft ?? view.space;
  const page = space.pages.find((p) => p.id === pageId) ?? space.pages[0];
  const patchPage = (change: (p: SpacePage) => SpacePage) =>
    setDraft((d) =>
      d
        ? {
            ...d,
            pages: d.pages.map((p) => (p.id === page.id ? change(p) : p)),
          }
        : d,
    );
  const patchBlock = (id: string, change: Partial<SpaceBlock>) =>
    patchPage((p) => ({
      ...p,
      blocks: p.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)),
    }));
  const move = (id: string, by: number) =>
    patchPage((p) => {
      const i = p.blocks.findIndex((b) => b.id === id);
      const j = i + by;
      if (j < 0 || j >= p.blocks.length) return p;
      const blocks = [...p.blocks];
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      return { ...p, blocks };
    });
  const addBlock = (kind: BlockKind) =>
    patchPage((p) => ({
      ...p,
      blocks: [
        ...p.blocks,
        {
          id: `b-${rid()}`,
          kind,
          title: BLOCK_LABEL[kind],
          size: "full",
          tone: "plain",
          share: "members",
          h: kind === "shortcut" || kind === "status" ? 1 : kind === "coordinator" || kind === "threads" || kind === "thread" ? 3 : 2,
          ...(kind === "shortcut" ? { target: "tasks" as const } : {}),
          ...(kind === "custom" ? { html: STARTER_CODE } : {}),
          ...(kind === "design" ? { design: starterDesign(rid) } : {}),
        },
      ],
    }));

  return (
    <div className={profile ? "px-4 pb-10" : "min-h-0 flex-1 overflow-y-auto px-4 pb-10"}>
      <div className="mb-3 flex items-center gap-2">
        <nav aria-label="페이지" className="flex min-w-0 flex-1 gap-2 overflow-x-auto [&_button]:shrink-0 [&_button]:whitespace-nowrap">
          {space.pages.map((p) => (
            <Chip key={p.id} on={p.id === page.id} onClick={() => setPageId(p.id)}>
              {p.title}
            </Chip>
          ))}
          {editing && (
            <button
              className="rounded-full border border-dashed border-line px-4 py-2 text-[14px] text-muted"
              onClick={() => {
                const id = `p-${rid()}`;
                setDraft((d) =>
                  d
                    ? {
                        ...d,
                        pages: [...d.pages, { id, title: "새 페이지", blocks: [], from: "hand" }],
                      }
                    : d,
                );
                setPageId(id);
              }}
            >
              + 페이지
            </button>
          )}
        </nav>
        {!editing && !visitor && (
          <>
            {view.space.visibility === "public" && <span className="shrink-0 text-[12px] text-muted">공개</span>}
            <Button className="h-10 shrink-0 px-4 text-[14px]" onClick={() => setMaking(true)}>
              ✦ 만들기
            </Button>
            <Button tone="quiet" className="h-10 shrink-0 px-4 text-[14px]" onClick={() => setDraft(structuredClone(view.space))}>
              편집
            </Button>
          </>
        )}
      </div>

      {editing && (
        <div className="sticky top-0 z-10 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-b border-line bg-night px-4 py-2">
          <input className={`${inputClass} h-10 min-w-[180px] flex-1`} aria-label="페이지 이름" value={page.title} onChange={(e) => patchPage((p) => ({ ...p, title: e.target.value }))} />
          {space.pages.length > 1 && (
            <Button
              tone="danger"
              className="h-10 px-3 text-[13px]"
              onClick={() => {
                setDraft((d) => (d ? { ...d, pages: d.pages.filter((p) => p.id !== page.id) } : d));
                setPageId("");
              }}
            >
              페이지 빼기
            </Button>
          )}
          <Button
            tone="quiet"
            aria-pressed={space.visibility === "public"}
            className={`h-10 px-3 text-[13px] ${space.visibility === "public" ? "border-marigold text-marigold" : ""}`}
            onClick={() =>
              setDraft((d) =>
                d
                  ? {
                      ...d,
                      visibility: d.visibility === "public" ? "private" : "public",
                    }
                  : d,
              )
            }
          >
            {space.visibility === "public" ? "공개 공간" : "비공개 공간"}
          </Button>
          {!profile && (
            <Button tone="quiet" className="h-10 px-3 text-[13px]" onClick={() => setWorkflowOpen(true)}>
              작업 방식
            </Button>
          )}
          <Button tone="quiet" className="h-10 px-3 text-[13px]" onClick={() => setTemplatesOpen(true)}>
            템플릿
          </Button>
          <Button tone="quiet" className="h-10 px-3 text-[13px]" onClick={() => setHistory(true)}>
            기록
          </Button>
          <Button tone="quiet" className="h-10 px-3 text-[13px]" onClick={() => (setDraft(null), setStale(false), load())}>
            취소
          </Button>
          <Button
            className="h-10 px-4 text-[13px]"
            disabled={busy}
            onClick={async () => {
              const ok = await run(() => spaceApi.save(cardId, draft!, view.space.at));
              if (ok) setDraft(null);
            }}
          >
            저장
          </Button>
          {stale && <p className="w-full text-[13px] text-marigold">다른 멤버가 공간을 고쳤어요 · 저장하면 막혀요, 취소 후 다시 편집</p>}
        </div>
      )}

      <ErrorLine error={error} />

      <div className="grid grid-cols-2 gap-3">
        {page.blocks.map((b, i) => (
          <section
            key={b.id}
            className={`${wide && b.size === "half" ? "col-span-1" : "col-span-2"} flex flex-col rounded-2xl border bg-surface p-4 ${b.tone === "accent" ? "border-marigold/60" : "border-line"}`}
          >
            {editing ? (
              <BlockEditor
                block={b}
                spacePublic={space.visibility === "public"}
                first={i === 0}
                last={i === page.blocks.length - 1}
                patch={(c) => patchBlock(b.id, c)}
                move={(by) => move(b.id, by)}
                remove={() =>
                  patchPage((p) => ({
                    ...p,
                    blocks: p.blocks.filter((x) => x.id !== b.id),
                  }))
                }
              />
            ) : (
              <>
                {b.kind !== "shortcut" && b.kind !== "status" && (
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-[15px] font-semibold">{b.title}</h3>
                    {b.kind === "design" && !visitor && (
                      <button className="shrink-0 rounded-full border border-line px-3 py-1 text-[12px]" onClick={() => setDrawing(b.id)}>
                        그리기
                      </button>
                    )}
                  </div>
                )}
                <div className={b.kind === "shortcut" || b.kind === "design" || b.kind === "projects" || b.kind === "status" || b.kind === "jobs" ? "" : b.kind === "voice" || b.kind === "team" ? "min-h-[150px]" : HEIGHT[b.h]}>
                  {b.kind === "status" && (visitor ? visitorStatus && <StatusRow status={visitorStatus} /> : <StatusBlock cardId={cardId} />)}
                  {b.kind === "coordinator" && !visitor && <CoordinatorBlock cardId={cardId} />}
                  {b.kind === "threads" && !visitor && <ThreadsBlock cardId={cardId} />}
                  {b.kind === "thread" && !visitor && <ThreadBlock cardId={cardId} />}
                  {b.kind === "outputs" && !visitor && <OutputsBlock cardId={cardId} />}
                  {b.kind === "jobs" && <JobsPane cardId={cardId} me={readCachedAccount()?.id ?? ""} />}
                  {b.kind === "design" && b.design && <DesignView node={b.design} />}
                  {b.kind === "voice" && <VoiceBlock cardId={cardId} blockId={b.id} />}
                  {b.kind === "team" && !visitor && <TeamTime cardId={cardId} voiceBlock={page.blocks.find((x) => x.kind === "voice")?.id ?? null} />}
                  {b.kind === "chat" && <ChatBlock cardId={cardId} blockId={b.id} />}
                  {b.kind === "notes" && <NotesBlock cardId={cardId} blockId={b.id} readOnly={visitor} />}
                  {b.kind === "projects" && <ProjectsBlock cardId={cardId} blockId={b.id} />}
                  {b.kind === "checklist" && <ChecklistBlock cardId={cardId} blockId={b.id} readOnly={visitor} />}
                  {b.kind === "shortcut" && b.target && open && <ShortcutBlock target={b.target} available={available?.(b.target) ?? false} onOpen={() => open(b.target!)} />}
                  {b.kind === "custom" && <CustomBlock cardId={cardId} blockId={b.id} html={b.html ?? ""} me={view.name} />}
                </div>
              </>
            )}
          </section>
        ))}
      </div>

      {!editing && !visitor && page.blocks.length === 0 && (
        <button className="w-full rounded-2xl border border-dashed border-line py-10 text-[15px] text-muted" onClick={() => setDraft(structuredClone(view.space))}>
          + 블록
        </button>
      )}

      {editing && (
        <div className="mt-4 flex flex-wrap gap-2">
          {KINDS_FOR[profile ? "profile" : "card"].map((k) => (
            <button key={k} className="rounded-full border border-dashed border-line px-4 py-2 text-[14px]" onClick={() => addBlock(k)}>
              + {BLOCK_LABEL[k]}
            </button>
          ))}
        </div>
      )}

      {making && (
        <MakeSheet
          examples={profile ? PROFILE_EXAMPLES : EXAMPLES}
          page={page}
          aiReady={view.aiReady}
          busy={busy}
          onClose={() => setMaking(false)}
          onMake={async (prompt, edit) => {
            const ok = await run(() => spaceApi.generate(cardId, prompt, edit ? page.id : undefined));
            if (ok) setMaking(false);
          }}
          error={error}
        />
      )}

      {drawing &&
        (() => {
          const target = space.pages.flatMap((p) => p.blocks.map((x) => ({ page: p, block: x }))).find((x) => x.block.id === drawing);
          if (!target?.block.design) return null;
          const withDesign = (design: DesignNode): Space => ({
            ...view.space,
            pages: view.space.pages.map((p) => ({ ...p, blocks: p.blocks.map((x) => (x.id === drawing ? { ...x, design } : x)) })),
          });
          return (
            <DesignEditor
              title={target.block.title}
              initial={target.block.design}
              busy={busy}
              error={error}
              aiReady={view.aiReady}
              onClose={() => setDrawing(null)}
              onSave={async (design) => {
                if (await run(() => spaceApi.save(cardId, withDesign(design), view.space.at))) setDrawing(null);
              }}
              onAgent={async (design, prompt) => {
                if (!(await run(() => spaceApi.save(cardId, withDesign(design), view.space.at)))) return;
                if (await run(() => spaceApi.generate(cardId, `${prompt} (캔버스 블록 "${target.block.title}", id ${target.block.id})`, target.page.id))) setDrawing(null);
              }}
            />
          );
        })()}

      {workflowOpen && draft && (
        <WorkflowSheet
          value={workflowOf(draft)}
          onClose={() => setWorkflowOpen(false)}
          onChange={(workflow) => setDraft((d) => (d ? { ...d, workflow } : d))}
        />
      )}

      {templatesOpen && (
        <TemplateSheet
          cardId={cardId}
          onClose={() => setTemplatesOpen(false)}
          onApplied={(next) => {
            setView((v) => (v ? { ...v, space: next } : v));
            setDraft(null);
            setPageId("");
            setTemplatesOpen(false);
            load();
          }}
        />
      )}

      {history && (
        <Sheet open onClose={() => setHistory(false)}>
          <h3 className="mb-3 font-serif text-[20px]">기록</h3>
          <ul className="space-y-2">
            {view.history.map((h) => (
              <li key={h.at} className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                <span className="text-[14px]">
                  {h.at ? ago(h.at) : "처음"} · 페이지 {h.pages}
                  <span className="ml-2 text-muted">{h.name}</span>
                </span>
                <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={async () => (await run(() => spaceApi.restore(cardId, h.at))) && (setHistory(false), setDraft(null))}>
                  되돌리기
                </Button>
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
              <span className="text-[14px]">기본 템플릿</span>
              <Button
                tone="danger"
                className="h-9 px-3 text-[13px]"
                disabled={busy}
                onClick={async () => (await run(() => spaceApi.restore(cardId, 0))) && (setHistory(false), setDraft(null), setPageId(""))}
              >
                되돌리기
              </Button>
            </li>
          </ul>
        </Sheet>
      )}
    </div>
  );
}

function BlockEditor({
  block,
  spacePublic,
  first,
  last,
  patch,
  move,
  remove,
}: {
  block: SpaceBlock;
  spacePublic: boolean;
  first: boolean;
  last: boolean;
  patch: (c: Partial<SpaceBlock>) => void;
  move: (by: number) => void;
  remove: () => void;
}) {
  const [code, setCode] = useState(false);
  const small = "rounded-lg border border-line px-2.5 py-1 text-[13px] disabled:opacity-30";
  const on = (yes: boolean) => (yes ? "border-marigold text-marigold" : "");
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[12px] text-muted">{BLOCK_LABEL[block.kind]}</span>
        <input className={`${inputClass} h-9 min-w-0 flex-1`} aria-label="블록 이름" value={block.title} onChange={(e) => patch({ title: e.target.value })} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button aria-label="위로" className={small} disabled={first} onClick={() => move(-1)}>
          ↑
        </button>
        <button aria-label="아래로" className={small} disabled={last} onClick={() => move(1)}>
          ↓
        </button>
        <button className={`${small} ${on(block.size === "half")}`} onClick={() => patch({ size: block.size === "half" ? "full" : "half" })}>
          {block.size === "half" ? "반 폭" : "전체 폭"}
        </button>
        <button className={`${small} ${on(block.tone === "accent")}`} onClick={() => patch({ tone: block.tone === "accent" ? "plain" : "accent" })}>
          강조
        </button>
        {block.kind !== "shortcut" &&
          block.kind !== "voice" &&
          block.kind !== "team" &&
          block.kind !== "projects" &&
          block.kind !== "design" &&
          block.kind !== "status" &&
          block.kind !== "jobs" &&
          ([1, 2, 3] as const).map((h) => (
            <button key={h} className={`${small} ${on(block.h === h)}`} onClick={() => patch({ h })}>
              {h === 1 ? "낮게" : h === 2 ? "보통" : "높게"}
            </button>
          ))}
        {block.kind !== "shortcut" && (block.kind === "status" || !AGENT_KINDS.includes(block.kind)) && (
          <button className={`${small} ${on(block.share === "public")}`} disabled={!spacePublic} onClick={() => patch({ share: block.share === "public" ? "members" : "public" })}>
            {block.share === "public" ? "누구나" : "멤버만"}
          </button>
        )}
        {block.kind === "custom" && (
          <button className={`${small} ${on(code)}`} onClick={() => setCode(!code)}>
            코드
          </button>
        )}
        <button className={`${small} ml-auto border-rose/60 text-rose`} onClick={remove}>
          빼기
        </button>
      </div>
      {block.kind === "shortcut" && (
        <select className={`${inputClass} h-10`} aria-label="여는 칸" value={block.target} onChange={(e) => patch({ target: e.target.value as ShortcutTarget })}>
          {SHORTCUTS.map((s) => (
            <option key={s} value={s}>
              {SHORTCUT_LABEL[s]}
            </option>
          ))}
        </select>
      )}
      {block.kind === "custom" && code && (
        <textarea
          aria-label="코드"
          spellCheck={false}
          className="h-64 w-full rounded-xl border border-line bg-night p-3 font-mono text-[12px] leading-snug outline-none focus:border-marigold"
          value={block.html ?? ""}
          onChange={(e) => patch({ html: e.target.value })}
        />
      )}
    </div>
  );
}

function MakeSheet({
  examples,
  page,
  aiReady,
  busy,
  onClose,
  onMake,
  error,
}: {
  examples: string[];
  page: SpacePage;
  aiReady: boolean;
  busy: boolean;
  onClose: () => void;
  onMake: (prompt: string, edit: boolean) => void;
  error: unknown;
}) {
  const [prompt, setPrompt] = useState("");
  const [edit, setEdit] = useState(false);
  return (
    <Sheet open onClose={onClose}>
      <h3 className="mb-3 font-serif text-[20px]">✦ 만들기</h3>
      <div className="mb-3 flex gap-2">
        <Chip on={!edit} onClick={() => setEdit(false)}>
          새 페이지
        </Chip>
        <Chip on={edit} onClick={() => setEdit(true)}>
          {page.title} 고치기
        </Chip>
      </div>
      <textarea
        autoFocus
        aria-label="만들 것"
        className={`${inputClass} h-28 w-full resize-none py-3`}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder={edit ? "투표 블록 더해줘" : "보이스룸 회의실 만들어줘"}
      />
      <div className="my-3 flex flex-wrap gap-2">
        {examples.map((x) => (
          <button key={x} className="rounded-full border border-line px-3 py-1.5 text-[13px] text-muted" onClick={() => setPrompt(x)}>
            {x}
          </button>
        ))}
      </div>
      {!aiReady && <p className="mb-2 text-[13px] text-muted">AI 꺼짐 · 정해진 틀로만</p>}
      <ErrorLine error={error} />
      <Button className="mt-2 h-12 w-full" disabled={busy || !prompt.trim()} onClick={() => onMake(prompt.trim(), edit)}>
        {busy ? "만드는 중…" : "만들기"}
      </Button>
    </Sheet>
  );
}
