"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@community/core/apiBase.ts";
import { withTenantQuery } from "@community/core/tenantClient.ts";
import { clubApi } from "@/lib/club/client";
import { CLUB_POST_MAX, type ClubHome, type ClubPerson, type ClubPostView } from "@/lib/club/rules";
import { Button, Chip, ErrorLine, Sheet, inputClass } from "./ui";
import { INDUSTRIES, type IndustryId } from "@/lib/industry";
import { clientTenant } from "@community/core/tenantClient.ts";

/**
 * 동호회 홈 탭(가게 이름은 상단 제목): 가입(바로/승인제) · 공지 · 글쓰기 · 게시판 · 회원 목록 · (관리자) 가입 신청 수락.
 */
export function Club({ description, kind = "default", learn = false }: { description: string; kind?: IndustryId; learn?: boolean }) {
  const ui = INDUSTRIES[kind];
  const words = ui.words;
  const [home, setHome] = useState<ClubHome | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [membersOpen, setMembersOpen] = useState(false);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    clubApi.home().then(
      (next) => {
        if (!alive) return;
        setHome(next);
        setError(null);
      },
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [version]);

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

  if (!home) {
    return (
      <div className="flex-1 px-5">
        <ErrorLine error={error} />
      </div>
    );
  }

  const inside = home.role === "owner" || home.role === "member";

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-6">
      <section className="space-y-3 rounded-2xl border border-line bg-surface p-5">
        {description && <p className="text-[15px]">{description}</p>}
        <div className="flex items-center justify-between">
          <button className="text-[14px] text-muted" onClick={() => inside && setMembersOpen(true)} disabled={!inside}>
            {words.members} {home.memberCount.toLocaleString("ko-KR")}명
          </button>
          {home.role === "none" && (
            <Button className="h-10" disabled={busy} onClick={() => run(clubApi.join)}>
              {home.joinMode === "open" ? words.joinOpen : words.join}
            </Button>
          )}
          {home.role === "pending" && (
            <span className="flex items-center gap-3">
              <span className="text-[14px] text-marigold">승인 대기 중</span>
              <button className="text-[13px] text-muted" disabled={busy} onClick={() => run(clubApi.leave)}>
                취소
              </button>
            </span>
          )}
        </div>
      </section>

      <ErrorLine error={error} />

      {learn && (
        <a
          className="flex h-12 items-center justify-center rounded-full bg-marigold px-5 text-[15px] font-semibold text-night"
          href={`/learn${clientTenant() ? `?t=${encodeURIComponent(clientTenant()!)}` : ""}`}
        >
          숙제·시험지
        </a>
      )}

      {home.role === "owner" && home.pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[13px] text-muted">
            {words.join} {home.pending.length}
          </h2>
          <ul className="divide-y divide-line rounded-2xl border border-line">
            {home.pending.map((person) => (
              <li key={person.id} className="flex items-center gap-3 px-4 py-3">
                <Face photo={person.photo} />
                <span className="min-w-0 flex-1 truncate text-[15px]">{person.name}</span>
                <Button tone="quiet" className="h-9 text-[13px]" disabled={busy} onClick={() => run(() => clubApi.decide("reject", person.id))}>
                  거절
                </Button>
                <Button className="h-9 text-[13px]" disabled={busy} onClick={() => run(() => clubApi.decide("approve", person.id))}>
                  수락
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {home.notices.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-[13px] text-muted">공지</h2>
          {home.notices.map((post) => (
            <PostCard key={post.id} post={post} notice canRemove={home.role === "owner"} busy={busy} onRemove={() => run(() => clubApi.remove(post.id))} />
          ))}
        </section>
      )}

      {(home.role === "owner" || (home.role === "member" && ui.board)) && <Composer owner={home.role === "owner"} busy={busy} onPost={(text, notice) => run(() => clubApi.post(text, notice))} />}

      {inside && (
        <section className="space-y-2">
          {home.posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              canRemove={post.mine || home.role === "owner"}
              busy={busy}
              onRemove={() => run(() => clubApi.remove(post.id))}
            />
          ))}
        </section>
      )}

      <MembersSheet title={words.members} open={membersOpen} owner={home.role === "owner"} joinMode={home.joinMode} onClose={() => setMembersOpen(false)} onChanged={reload} />
    </div>
  );
}

function Face({ photo, small }: { photo: string | null; small?: boolean }) {
  return (
    <span className={`${small ? "h-8 w-8" : "h-10 w-10"} shrink-0 overflow-hidden rounded-full bg-line`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {photo && <img src={withTenantQuery(apiUrl(photo))} alt="" className="h-full w-full object-cover" />}
    </span>
  );
}

const when = (ms: number) => {
  const minutes = Math.round((Date.now() - ms) / 60000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분 전`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}시간 전`;
  return new Date(ms).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
};

function PostCard({ post, notice, canRemove, busy, onRemove }: { post: ClubPostView; notice?: boolean; canRemove: boolean; busy: boolean; onRemove: () => void }) {
  return (
    <article className={`space-y-2 rounded-2xl border p-4 ${notice ? "border-marigold/50 bg-marigold/10" : "border-line"}`}>
      <header className="flex items-center gap-2.5">
        <Face photo={post.photo} small />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px]">{post.name}</span>
          <span className="block text-[12px] text-muted">{when(post.at)}</span>
        </span>
        {canRemove && (
          <button className="text-[13px] text-muted" disabled={busy} onClick={onRemove}>
            삭제
          </button>
        )}
      </header>
      <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{post.text}</p>
    </article>
  );
}

function Composer({ owner, busy, onPost }: { owner: boolean; busy: boolean; onPost: (text: string, notice: boolean) => Promise<void> }) {
  const [text, setText] = useState("");
  const [notice, setNotice] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        void onPost(text.trim(), notice).then(() => {
          setText("");
          setNotice(false);
        });
      }}
    >
      <textarea className={`${inputClass} min-h-20 resize-none`} value={text} maxLength={CLUB_POST_MAX} placeholder="이야기 남기기" onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center justify-between">
        {owner ? (
          <Chip on={notice} onClick={() => setNotice(!notice)}>
            공지
          </Chip>
        ) : (
          <span />
        )}
        <Button className="h-10" disabled={busy || !text.trim()}>
          올리기
        </Button>
      </div>
    </form>
  );
}

function MembersSheet({ title, open, owner, joinMode, onClose, onChanged }: { title: string; open: boolean; owner: boolean; joinMode: ClubHome["joinMode"]; onClose: () => void; onChanged: () => void }) {
  const [members, setMembers] = useState<ClubPerson[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    clubApi.members().then(
      (r) => alive && setMembers(r.members),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [open, version]);

  const act = (work: () => Promise<unknown>) =>
    work().then(
      () => {
        setVersion((v) => v + 1);
        onChanged();
      },
      setError,
    );

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="max-h-[70vh] space-y-4 overflow-y-auto">
        <h2 className="font-serif text-[22px]">{title}</h2>
        {owner && (
          <div className="flex gap-2">
            <Chip on={joinMode === "approval"} onClick={() => act(() => clubApi.mode("approval"))}>
              승인제
            </Chip>
            <Chip on={joinMode === "open"} onClick={() => act(() => clubApi.mode("open"))}>
              바로 가입
            </Chip>
          </div>
        )}
        <ErrorLine error={error} />
        <ul className="divide-y divide-line">
          {(members ?? []).map((person) => (
            <li key={person.id} className="flex items-center gap-3 py-2.5">
              <Face photo={person.photo} />
              <span className="min-w-0 flex-1 truncate text-[15px]">{person.name}</span>
              {person.role === "owner" ? (
                <span className="text-[13px] text-marigold">관리자</span>
              ) : owner ? (
                <button className="text-[13px] text-muted" onClick={() => act(() => clubApi.decide("kick", person.id))}>
                  내보내기
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
