"use client";

import { HelpButton } from "./Help";
import { useCallback, useEffect, useState } from "react";
import { ideasApi, lookSrc, type CardView, type CommentView, type IdeasHome, type PostView } from "@/lib/ideas/client";
import { IDEAS_LIMITS, cleanTags, durationLabel, type PostKind, type ReactKind } from "@/lib/ideas/rules";
import { Button, Chip, ErrorLine, Field, Icon, Sheet, inputClass } from "./ui";
import { RoomScreen, type Space } from "./ideas/Room";
import { PublicScreen } from "./ideas/PublicProject";
import { openProfile } from "./ideas/space/Profile";
import { takePendingCard } from "@/lib/ideas/pending";
import { ProjectTile } from "./ideas/ProjectTile";
import { StatusLine } from "./ideas/space/Agent";
import { workbenchApi } from "@/lib/ideas/workbenchClient";
import type { ProjectStatus } from "@/lib/ideas/workbench";
import { WeekEditor } from "./ideas/time/WeekEditor";
import { useWide } from "@/lib/wide";

/**
 * 아이디어·사람 찾기 탭: 글 목록(아이디어 글·사람 찾기 글) · 글쓰기 · 반응 · 댓글/가능해요 · 프로젝트 만들어볼게요(카드) · 카드 목록 · 내 기술 · 내 시간(시간표, ideas/time/WeekEditor).
 */

type View = "all" | PostKind | "cards" | "skill" | "time";
const VIEWS: { id: View; label: string }[] = [
  { id: "all", label: "전체" },
  { id: "idea", label: "아이디어" },
  { id: "call", label: "사람 찾기" },
  { id: "cards", label: "프로젝트" },
  { id: "skill", label: "내 기술" },
  { id: "time", label: "내 시간" },
];
const REACT_LABEL: Record<ReactKind, string> = {
  want: "써보고 싶어요",
  can: "만들 수 있을 듯",
  have: "이미 있어요",
};
const STATUS_LABEL = {
  forming: "모집 중",
  started: "시작",
  archived: "보관",
} as const;

function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  if (min < 1440) return `${Math.floor(min / 60)}시간 전`;
  return `${Math.floor(min / 1440)}일 전`;
}

export function Ideas() {
  const [view, setView] = useState<View>("all");
  const [tag, setTag] = useState("");
  const [home, setHome] = useState<IdeasHome | null>(null);
  const [cards, setCards] = useState<CardView[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [composeOpen, setComposeOpen] = useState(false);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [cardFrom, setCardFrom] = useState<PostView | null | undefined>(undefined);
  // 웹 공개 페이지의 "자리 잡기"로 왔으면 그 카드부터(lib/ideas/pending.ts).
  const [opened, setOpened] = useState<{ id: string; room: boolean; space?: Space } | null>(() => {
    const id = typeof window === "undefined" ? null : takePendingCard();
    return id ? { id, room: false } : null;
  });
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // 넓은 화면(PC 웹)은 머리줄(검색·글쓰기) + 여러 열 + 오른쪽 상세 칸. 휴대폰·앱은 둥근 + 버튼.
  const wide = useWide();
  const fab = "fixed bottom-[calc(env(safe-area-inset-bottom)+84px)] right-[max(16px,calc(50vw-208px))]";
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    const kind = view === "idea" || view === "call" ? view : undefined;
    const work = view === "cards" ? ideasApi.cards().then((r) => alive && setCards(r.cards)) : ideasApi.home({ kind, tag: tag || undefined }).then((r) => alive && setHome(r));
    work.then(
      () => alive && setError(null),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [view, tag, version]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
      setError(null);
      reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const overlays = (
    <>
        {composeOpen && (
          <Compose
            initialKind={view === "call" ? "call" : "idea"}
            onClose={() => setComposeOpen(false)}
            onDone={() => {
              setComposeOpen(false);
              reload();
            }}
          />
        )}
        {threadId && !wide && (
          <Thread
            key={threadId}
            id={threadId}
            canModerate={home?.canModerate ?? false}
            now={home?.now ?? 0}
            onClose={() => {
              setThreadId(null);
              reload();
            }}
            onStartCard={(post) => {
              setThreadId(null);
              setCardFrom(post);
            }}
          />
        )}
        {opened?.room && <RoomScreen key={`${opened.id}:${opened.space ?? ""}`} id={opened.id} space={opened.space} onClose={() => setOpened(null)} onSwitch={(id, space) => setOpened({ id, room: true, space })} />}
        {opened && !opened.room && <PublicScreen id={opened.id} onClose={() => setOpened(null)} onJoined={() => setOpened({ id: opened.id, room: true })} />}
        {cardFrom !== undefined && (
          <CardForm
            key={cardFrom?.id ?? "new"}
            from={cardFrom}
            onClose={() => setCardFrom(undefined)}
            onDone={() => {
              setCardFrom(undefined);
              setView("cards");
              reload();
            }}
          />
        )}
    </>
  );

  // 검색: 불러온 글·프로젝트 안에서 글·태그·이름으로 거른다.
  const q = query.trim().toLowerCase();
  const posts = (home?.posts ?? []).filter((p) => !q || `${p.text} ${p.tags.join(" ")} ${p.authorName}`.toLowerCase().includes(q));
  const shownCards = (cards ?? []).filter((c) => !q || `${c.title} ${c.problem} ${c.creatorName}`.toLowerCase().includes(q));
  const feed = view !== "cards" && view !== "skill" && view !== "time";
  // 오른쪽 상세 칸: 고른 글, 없으면 첫 글.
  const picked = feed ? (posts.find((p) => p.id === threadId) ?? posts[0] ?? null) : null;

  if (wide) {
    const loaded = feed ? home !== null : view === "cards" ? cards !== null : home !== null;
    const empty = loaded && (feed ? posts.length === 0 : view === "cards" ? shownCards.length === 0 : false);
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-8 pb-5 pt-8">
          <h1 className="font-serif text-[28px]">아이디어</h1>
          <nav className="flex flex-wrap gap-2">
            {VIEWS.map((v) => (
              <Chip key={v.id} on={view === v.id} onClick={() => setView(v.id)}>
                {v.label}
              </Chip>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <HelpButton screen="ideas" />
            {view !== "skill" && view !== "time" && (
              <label className="flex h-11 w-72 items-center gap-2 rounded-full border border-line bg-surface px-4 text-muted focus-within:border-marigold">
                <Icon.search className="h-5 w-5 shrink-0" />
                <span className="sr-only">검색</span>
                <input className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted/60 focus:outline-none" placeholder="검색" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            )}
            {feed && (
              <Button className="h-11" onClick={() => setComposeOpen(true)}>
                글쓰기
              </Button>
            )}
            {view === "cards" && (
              <Button className="h-11" onClick={() => setCardFrom(null)}>
                프로젝트 만들기
              </Button>
            )}
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-8 py-6">
            <ErrorLine error={error} />
            {tag && feed && (
              <button className="flex items-center gap-1 text-[14px] text-marigold" onClick={() => setTag("")}>
                #{tag} <Icon.close className="h-4 w-4" />
              </button>
            )}
            {view === "skill" && home && (
              <div className="max-w-xl">
                <SkillEditor home={home} busy={busy} onSave={(input) => run(() => ideasApi.saveSkill(input))} />
              </div>
            )}
            {view === "time" && (
              <div className="max-w-xl">
                <WeekEditor />
              </div>
            )}
            {view === "cards" && <CardList cards={shownCards} grid onOpen={(card) => setOpened({ id: card.id, room: card.joined })} />}
            {feed && home && (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] items-start gap-4">
                {posts.map((post) => (
                  <PostItem
                    key={post.id}
                    post={post}
                    now={home.now}
                    busy={busy}
                    selected={picked?.id === post.id}
                    onOpen={() => setThreadId(post.id)}
                    onTag={setTag}
                    onReact={(k) => run(() => ideasApi.react(post.id, k))}
                  />
                ))}
              </ul>
            )}
            {empty && (
              <div className="flex flex-col items-center gap-4 py-24 text-center">
                <p className="font-serif text-[22px] text-muted">{q ? "검색 결과 없음" : feed ? "글 없음" : "프로젝트 없음"}</p>
                {!q && feed && <Button onClick={() => setComposeOpen(true)}>글쓰기</Button>}
                {!q && view === "cards" && <Button onClick={() => setCardFrom(null)}>프로젝트 만들기</Button>}
                {q && (
                  <Button tone="quiet" onClick={() => setQuery("")}>
                    검색 지우기
                  </Button>
                )}
              </div>
            )}
          </div>
          {feed && picked && home && (
            <aside className="min-h-0 w-[420px] shrink-0 overflow-y-auto border-l border-line px-6 py-6">
              <Thread
                key={picked.id}
                id={picked.id}
                inline
                canModerate={home.canModerate}
                now={home.now}
                onClose={() => {
                  setThreadId(null);
                  reload();
                }}
                onStartCard={(post) => setCardFrom(post)}
              />
            </aside>
          )}
        </div>
        {overlays}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav className="flex gap-2 overflow-x-auto px-4 pb-3 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
        {VIEWS.map((v) => (
          <Chip key={v.id} on={view === v.id} onClick={() => setView(v.id)}>
            {v.label}
          </Chip>
        ))}
      </nav>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-24">
        <ErrorLine error={error} />

        {tag && feed && (
          <button className="flex items-center gap-1 text-[14px] text-marigold" onClick={() => setTag("")}>
            #{tag} <Icon.close className="h-4 w-4" />
          </button>
        )}

        {view === "time" && <WeekEditor />}
        {view === "skill" && home && <SkillEditor home={home} busy={busy} onSave={(input) => run(() => ideasApi.saveSkill(input))} />}

        {view === "cards" && cards && <CardList cards={cards} onOpen={(card) => setOpened({ id: card.id, room: card.joined })} />}

        {feed && home && (
          <ul className="space-y-3">
            {home.posts.map((post) => (
              <PostItem
                key={post.id}
                post={post}
                now={home.now}
                busy={busy}
                onOpen={() => setThreadId(post.id)}
                onTag={setTag}
                onReact={(k) => run(() => ideasApi.react(post.id, k))}
              />
            ))}
          </ul>
        )}
      </div>

      {feed && (
        <button
          aria-label="글쓰기"
          className={`${fab} flex h-14 w-14 items-center justify-center rounded-full bg-marigold text-night shadow-lg`}
          onClick={() => setComposeOpen(true)}
        >
          <Icon.plus className="h-6 w-6" />
        </button>
      )}
      {view === "cards" && (
        <button
          aria-label="프로젝트 만들기"
          className={`${fab} flex h-14 w-14 items-center justify-center rounded-full bg-marigold text-night shadow-lg`}
          onClick={() => setCardFrom(null)}
        >
          <Icon.plus className="h-6 w-6" />
        </button>
      )}

      {overlays}
    </div>
  );
}

function PostItem({
  post,
  now,
  busy,
  selected = false,
  onOpen,
  onTag,
  onReact,
}: {
  post: PostView;
  now: number;
  busy: boolean;
  /** 넓은 화면에서 오른쪽 상세 칸에 열린 글. */
  selected?: boolean;
  onOpen: () => void;
  onTag: (tag: string) => void;
  onReact: (k: ReactKind) => void;
}) {
  return (
    <li className={`space-y-3 rounded-2xl border bg-surface p-4 ${selected ? "border-marigold" : post.kind === "call" ? "border-marigold/50" : "border-line"} ${post.hidden ? "opacity-50" : ""}`}>
      <button className="block w-full space-y-2 text-left" onClick={onOpen}>
        <div className="flex items-center gap-2 text-[13px] text-muted">
          {post.kind === "call" && <span className="font-semibold text-marigold">사람 찾기</span>}
          <span className="truncate">{post.authorName}</span>
          <span>· {ago(post.at, now)}</span>
          {post.hidden && <span>· 숨김</span>}
        </div>
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{post.text}</p>
      </button>
      {post.tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {post.tags.map((t) => (
            <button key={t} className="text-[13px] text-marigold" onClick={() => onTag(t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
      {post.kind === "call" && (
        <p className="text-[13px] text-muted">
          알림 {post.notified}명 · 응답 {post.answers}명{post.firstAnswerMs !== null && ` · 첫 응답 ${durationLabel(post.firstAnswerMs)}`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(["want", "can", "have"] as ReactKind[]).map((k) => (
          <button
            key={k}
            disabled={busy}
            onClick={() => onReact(k)}
            className={`h-8 rounded-full border px-3 text-[13px] ${post.mine[k] ? "border-marigold bg-marigold/15 text-marigold" : "border-line text-muted"}`}
          >
            {REACT_LABEL[k]} {post.counts[k] > 0 ? post.counts[k] : ""}
          </button>
        ))}
        <button className="ml-auto flex items-center gap-1 text-[13px] text-muted" onClick={onOpen}>
          <Icon.chat className="h-4 w-4" /> {post.comments}
        </button>
      </div>
    </li>
  );
}

function Compose({ initialKind, onClose, onDone }: { initialKind: PostKind; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState<PostKind>(initialKind);
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await ideasApi.post({ kind, text, tags: cleanTags(tags) });
      setText("");
      setTags("");
      onDone();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        <div className="flex gap-2">
          <Chip on={kind === "idea"} onClick={() => setKind("idea")}>
            아이디어
          </Chip>
          <Chip on={kind === "call"} onClick={() => setKind("call")}>
            사람 찾기
          </Chip>
        </div>
        <textarea
          className={`${inputClass} min-h-28 py-3`}
          maxLength={IDEAS_LIMITS.text}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={kind === "call" ? "야구 연습 기계 구동부 설계 가능한 분?" : "이런 거 만들 수 있지 않나?"}
        />
        <input className={inputClass} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#기계설계 #모터제어" />
        <ErrorLine error={error} />
        <Button className="h-12 w-full" disabled={busy || !text.trim()} onClick={submit}>
          올리기
        </Button>
      </div>
    </Sheet>
  );
}

function CommentLine({ c, now, onReply }: { c: CommentView; now: number; onReply: () => void }) {
  return (
    <>
      <p className="flex items-center gap-2 text-[13px] text-muted">
        <span className="min-w-0 flex-1">
          {c.kind === "can" && <span className="mr-2 font-semibold text-marigold">가능해요</span>}
          {c.authorName} · {ago(c.at, now)}
        </span>
        <button className="shrink-0" onClick={onReply}>
          답글
        </button>
      </p>
      <p className="whitespace-pre-wrap text-[15px]">{c.text}</p>
    </>
  );
}

/** 글 하나 + 댓글. 휴대폰은 시트, 넓은 화면은 오른쪽 상세 칸에 그대로(inline). */
function Thread({
  id,
  canModerate,
  now,
  inline = false,
  onClose,
  onStartCard,
}: {
  id: string;
  canModerate: boolean;
  now: number;
  inline?: boolean;
  onClose: () => void;
  onStartCard: (post: PostView) => void;
}) {
  const [data, setData] = useState<{
    post: PostView;
    comments: CommentView[];
  } | null>(null);
  const [text, setText] = useState("");
  const [can, setCan] = useState(false);
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    ideasApi.thread(id).then(
      (next) => {
        if (!alive) return;
        setData(next);
        setCan(next.post.kind === "call" && !next.post.own);
        setError(null);
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [id, version]);

  async function run(work: () => Promise<unknown>, close = false) {
    setBusy(true);
    try {
      await work();
      setError(null);
      if (close) onClose();
      else setVersion((v) => v + 1);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const post = data?.post;
  const body = (
    <>
      {post ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-[13px] text-muted">
              {post.kind === "call" && <span className="mr-2 font-semibold text-marigold">사람 찾기</span>}
              <button className="hover:text-ink" onClick={() => openProfile(post.author)}>
                {post.authorName}
              </button>{" "}
              · {ago(post.at, now)}
            </p>
            <p className="whitespace-pre-wrap text-[16px] leading-relaxed">{post.text}</p>
            {post.tags.length > 0 && <p className="text-[13px] text-marigold">{post.tags.map((t) => `#${t}`).join(" ")}</p>}
          </div>

          <Button className="h-11 w-full" onClick={() => onStartCard(post)}>
            프로젝트 만들어볼게요
          </Button>
          {post.cards.length > 0 && <p className="text-[13px] text-muted">이 글에서 시작한 프로젝트 {post.cards.length}</p>}

          <ul className="space-y-3 border-t border-line pt-4">
            {data.comments
              .filter((c) => !c.replyTo || !data.comments.some((p) => p.id === c.replyTo))
              .map((c) => (
                <li key={c.id} className="space-y-1">
                  <CommentLine c={c} now={now} onReply={() => setReplyTo(c)} />
                  {data.comments.some((r) => r.replyTo === c.id) && (
                    <ul className="mt-2 space-y-2 border-l border-line pl-3">
                      {data.comments
                        .filter((r) => r.replyTo === c.id)
                        .map((r) => (
                          <li key={r.id} className="space-y-1">
                            <CommentLine c={r} now={now} onReply={() => setReplyTo(c)} />
                          </li>
                        ))}
                    </ul>
                  )}
                </li>
              ))}
          </ul>

          <div className="space-y-2">
            {replyTo && (
              <p className="flex items-center gap-2 text-[13px] text-marigold">
                <span className="min-w-0 flex-1 truncate">
                  {replyTo.authorName} · {replyTo.text}
                </span>
                <button aria-label="답글 그만" onClick={() => setReplyTo(null)}>
                  <Icon.close className="h-4 w-4" />
                </button>
              </p>
            )}
            {post.kind === "call" && !post.own && !replyTo && (
              <div className="flex gap-2">
                <Chip on={can} onClick={() => setCan(true)}>
                  가능해요
                </Chip>
                <Chip on={!can} onClick={() => setCan(false)}>
                  댓글
                </Chip>
              </div>
            )}
            <textarea
              className={`${inputClass} min-h-20 py-3`}
              maxLength={IDEAS_LIMITS.comment}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={can ? "어떻게 할지, 비슷한 경험" : ""}
            />
            <Button
              className="h-11 w-full"
              disabled={busy || !text.trim()}
              onClick={() =>
                run(async () => {
                  await ideasApi.comment(post.id, text, can && !replyTo, replyTo?.id);
                  setText("");
                  setReplyTo(null);
                })
              }
            >
              {replyTo ? "답글 달기" : can ? "가능해요 보내기" : "댓글 달기"}
            </Button>
          </div>

          <ErrorLine error={error} />

          <div className="flex flex-wrap gap-4 border-t border-line pt-4 text-[13px] text-muted">
            {!post.own && (
              <button disabled={busy || post.reported} onClick={() => run(() => ideasApi.report(post.id))}>
                {post.reported ? "신고함" : "신고"}
              </button>
            )}
            {!post.own && (
              <button disabled={busy} onClick={() => run(() => ideasApi.block(post.author), true)}>
                차단
              </button>
            )}
            {canModerate && (
              <button disabled={busy} onClick={() => run(() => ideasApi.hide(post.id, !post.hidden))}>
                {post.hidden ? "다시 보이기" : "숨기기"}
              </button>
            )}
            {(post.own || canModerate) && (
              <button className="text-rose" disabled={busy} onClick={() => run(() => ideasApi.remove(post.id), true)}>
                지우기
              </button>
            )}
          </div>
        </div>
      ) : (
        <ErrorLine error={error} />
      )}
    </>
  );
  return inline ? body : (
    <Sheet open onClose={onClose}>
      {body}
    </Sheet>
  );
}

type RoleDraft = { name: string; need: number };

function CardForm({ from, onClose, onDone }: { from: PostView | null; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(from ? from.text.split("\n")[0].slice(0, IDEAS_LIMITS.title) : "");
  const [problem, setProblem] = useState(from?.text ?? "");
  const [roles, setRoles] = useState<RoleDraft[]>(
    from && from.tags.length > 0
      ? [{ name: "기획", need: 1 }, ...from.tags.slice(0, 4).map((t) => ({ name: t, need: 1 }))]
      : [
          { name: "기획", need: 1 },
          { name: "개발", need: 1 },
          { name: "디자인", need: 1 },
        ],
  );
  const [joinAs, setJoinAs] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const setRole = (i: number, patch: Partial<RoleDraft>) => setRoles((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  async function submit() {
    setBusy(true);
    try {
      await ideasApi.startCard({
        postId: from?.id,
        title,
        problem,
        roles: roles.filter((r) => r.name.trim()),
        joinAs,
      });
      onDone();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        <Field label="이름">
          <input className={inputClass} maxLength={IDEAS_LIMITS.title} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="문제·첫 버전">
          <textarea className={`${inputClass} min-h-24 py-3`} maxLength={IDEAS_LIMITS.problem} value={problem} onChange={(e) => setProblem(e.target.value)} />
        </Field>
        <Field label="역할 자리">
          <ul className="space-y-2">
            {roles.map((r, i) => (
              <li key={i} className="flex items-center gap-2">
                {/* inputClass의 w-full을 빼야 이름 칸이 남은 폭을 다 갖는다(PC 옆 칸에서 이름 칸이 눌려 글자가 안 보였음). */}
                <input
                  className={`${inputClass.replace("w-full", "")} min-w-0 flex-1`}
                  maxLength={IDEAS_LIMITS.roleName}
                  value={r.name}
                  aria-label="역할"
                  onChange={(e) => setRole(i, { name: e.target.value })}
                />
                <select className={`${inputClass.replace("w-full", "")} w-20 shrink-0 px-3`} value={r.need} onChange={(e) => setRole(i, { need: Number(e.target.value) })} aria-label="정원">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n}명
                    </option>
                  ))}
                </select>
                <button
                  aria-label="내 자리"
                  className={`h-9 shrink-0 rounded-full px-3 text-[13px] ${joinAs === i ? "bg-marigold text-night" : "border border-line text-muted"}`}
                  onClick={() => setJoinAs(i)}
                >
                  나
                </button>
                <button aria-label="빼기" className="text-muted" onClick={() => setRoles((rows) => rows.filter((_, j) => j !== i))}>
                  <Icon.close className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          {roles.length < IDEAS_LIMITS.roles && (
            <button className="mt-2 text-[14px] text-marigold" onClick={() => setRoles((rows) => [...rows, { name: "", need: 1 }])}>
              역할 더하기
            </button>
          )}
        </Field>
        <ErrorLine error={error} />
        <Button className="h-12 w-full" disabled={busy || !title.trim()} onClick={submit}>
          만들기
        </Button>
      </div>
    </Sheet>
  );
}

/** 프로젝트 목록: 그림 + 이름 + 한 줄 + 상태 하나(역할 자리는 카드를 열면). */
function CardList({ cards, grid = false, onOpen }: { cards: CardView[]; grid?: boolean; onOpen: (card: CardView) => void }) {
  // 상태 줄(작업 중·회의 중·참여 n명·구경 n명) — 보이는 카드 20개까지, 20초마다.
  const [live, setLive] = useState<Record<string, ProjectStatus>>({});
  const ids = cards
    .slice(0, 20)
    .map((c) => c.id)
    .join(",");
  useEffect(() => {
    if (!ids) return;
    const tick = () => workbenchApi.status(ids.split(",")).then((r) => setLive(r.status), () => {});
    tick();
    const timer = setInterval(tick, 20_000);
    return () => clearInterval(timer);
  }, [ids]);
  return (
    <ul className={grid ? "grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4" : "space-y-3"}>
      {cards.map((card) => {
        const open = card.roles.reduce((n, r) => n + Math.max(0, r.need - r.members.length), 0);
        const meta = card.joined ? "내 프로젝트" : card.status === "forming" && open > 0 ? `빈 자리 ${open}` : STATUS_LABEL[card.status];
        return (
          <li key={card.id}>
            <button className="flex w-full items-center gap-3.5 rounded-2xl border border-line bg-surface p-3.5 text-left" onClick={() => onOpen(card)}>
              <ProjectTile kind={card.look?.kind ?? "icon"} src={lookSrc(card.id, card.look)} title={card.title} size={60} className="shrink-0 rounded-[16px]" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[16px] font-semibold">{card.title}</span>
                <span className="truncate text-[13px] text-muted">{card.look?.line || card.creatorName}</span>
                <span className={`text-[13px] ${card.joined || (card.status === "forming" && open > 0) ? "text-marigold" : "text-muted"}`}>{meta}</span>
                <StatusLine status={live[card.id]} />
              </span>
              <span aria-hidden="true" className="text-[18px] text-muted">
                ›
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SkillEditor({ home, busy, onSave }: { home: IdeasHome; busy: boolean; onSave: (input: { tags: string[]; open: boolean; notify: boolean }) => void }) {
  const [tags, setTags] = useState(home.skill ? home.skill.tags.map((t) => `#${t}`).join(" ") : "");
  const [open, setOpen] = useState(home.skill?.open ?? false);
  const [notify, setNotify] = useState(home.skill?.notify ?? true);
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <Field label="기술 태그">
        <input className={inputClass} value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#기계설계 #react #영상편집" />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Chip on={open} onClick={() => setOpen(!open)}>
          이번 주 여유 있음
        </Chip>
        <Chip on={notify} onClick={() => setNotify(!notify)}>
          사람 찾기 알림 받기
        </Chip>
      </div>
      <Button className="h-11 w-full" disabled={busy} onClick={() => onSave({ tags: cleanTags(tags), open, notify })}>
        저장
      </Button>
    </section>
  );
}
