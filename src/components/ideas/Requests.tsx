"use client";

import { useEffect, useState } from "react";
import { requestApi, type MergeSuggestion, type RequestView, type RequestsView } from "@/lib/ideas/client";
import type { RequestKind } from "@/lib/ideas/requests";
import type { RoomRef } from "@/lib/ideas/room";
import { Button, ErrorLine, Sheet, inputClass } from "../ui";
import { CreditCost, CreditLeft } from "./Credits";

/**
 * 프로젝트 요청: 누구나 남기고 공감한다. 순서는 서버가 정한다(고정 → 오류 → 점수).
 * 카드 만든 사람: 묶기·고정·닫기, AI 묶음 제안(키 있을 때 — 보고 눌러야 묶임). 멤버: 맡기 → 작업 요청서 복사(자기 에이전트에 붙임) → 끝냄.
 * 방(멤버)과 공개 화면(누구나) 둘 다에서 쓴다.
 */

export const REF_KIND: Record<RoomRef["kind"], string> = { screen: "화면", part: "구역", feature: "기능", action: "요소" };
const STATUS_LABEL: Record<RequestView["status"], string> = { open: "", taken: "맡음", done: "끝냄", closed: "닫힘" };

export function RefChip({ target, onClick }: { target: RoomRef; onClick?: () => void }) {
  const body = (
    <>
      <span className="shrink-0">{REF_KIND[target.kind]}</span>
      <span className="truncate text-ink">{target.label}</span>
    </>
  );
  const cls = "inline-flex max-w-full items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-[12px] text-muted";
  return onClick ? (
    <button className={cls} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span className={cls}>{body}</span>
  );
}

/** 요청 남기기(고치자에서 대상을 붙여 열 수도 있다). */
export function RequestForm({ cardId, target, onSaved }: { cardId: string; target?: RoomRef | null; onSaved: (next: RequestsView) => void }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<RequestKind>("change");
  const [open, setOpen] = useState(Boolean(target));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function send() {
    setBusy(true);
    try {
      onSaved(await requestApi.add(cardId, { text: text.trim(), kind, ref: target ?? null }));
      setText("");
      setKind("change");
      setOpen(Boolean(target));
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {target && (
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-marigold px-3 py-1 text-[13px] text-marigold">
          <span className="shrink-0">{REF_KIND[target.kind]}</span>
          <span className="truncate font-semibold">{target.label}</span>
        </span>
      )}
      <textarea
        className={`${inputClass} resize-none py-3 transition-[min-height] ${open ? "min-h-24" : "min-h-12"}`}
        rows={1}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => setText(e.target.value)}
        placeholder="요청 남기기"
      />
      {open && (
        <div className="flex items-center gap-2">
          <button
            aria-pressed={kind === "bug"}
            className={`h-8 rounded-full border px-3 text-[13px] ${kind === "bug" ? "border-marigold text-marigold" : "border-line text-muted"}`}
            onClick={() => setKind(kind === "bug" ? "change" : "bug")}
          >
            오류
          </button>
          <Button className="ml-auto h-10" disabled={busy || !text.trim()} onClick={send}>
            남기기
          </Button>
        </div>
      )}
      <ErrorLine error={error} />
    </div>
  );
}

export function RequestList({ cardId, onRef, version = 0 }: { cardId: string; onRef?: (ref: RoomRef) => void; version?: number }) {
  const [view, setView] = useState<RequestsView | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState<RequestView | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const [groups, setGroups] = useState<MergeSuggestion[] | null>(null);

  useEffect(() => {
    let alive = true;
    requestApi.list(cardId).then(
      (next) => alive && setView(next),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [cardId, version]);

  async function run(work: () => Promise<RequestsView | void>) {
    setBusy(true);
    try {
      const next = await work();
      if (next) setView(next);
      setError(null);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <ErrorLine error={error} />;
  const live = view.requests.filter((r) => r.status === "open" || r.status === "taken");
  const ended = view.requests.filter((r) => r.status === "done" || r.status === "closed");
  const row = (r: RequestView) => (
    <RequestRow key={r.id} cardId={cardId} r={r} view={view} busy={busy} run={run} onRef={onRef} onMerge={() => setMerging(r)} />
  );

  return (
    <div className="space-y-3">
      <RequestForm cardId={cardId} onSaved={setView} />
      {view.aiReady && live.length > 1 && (
        <div className="flex items-center gap-3">
          <Button tone="quiet" className="h-9 px-4 text-[13px]" disabled={busy || (view.credits !== null && view.credits.left < view.credits.prices.group)} onClick={() =>
              run(async () => {
                const result = await requestApi.suggest(cardId);
                setGroups(result.groups);
                if (result.credits) setView((v) => (v ? { ...v, credits: result.credits! } : v));
              })
            }
          >
            AI 묶음 제안{view.credits && <CreditCost value={view.credits.prices.group} />}
          </Button>
          {view.credits && <CreditLeft cardId={cardId} value={view.credits.left} />}
        </div>
      )}
      <ErrorLine error={error} />
      <ul className="space-y-2">{live.map(row)}</ul>
      {ended.length > 0 && (
        <>
          <button className="text-[13px] text-muted" onClick={() => setShowEnded((v) => !v)}>
            끝난 요청 {ended.length}
          </button>
          {showEnded && <ul className="space-y-2">{ended.map(row)}</ul>}
        </>
      )}
      {groups && (
        <Sheet open onClose={() => setGroups(null)}>
          <div className="max-h-[70dvh] space-y-3 overflow-y-auto">
            {groups.length === 0 && <p className="text-[14px] text-muted">묶을 요청이 없어요.</p>}
            {groups.map((g) => (
              <div key={g.into.id} className="space-y-2 rounded-2xl border border-line p-4">
                <p className="text-[15px] font-semibold">{g.into.text}</p>
                <ul className="space-y-1 border-l border-line pl-3 text-[14px] text-muted">
                  {g.items.map((item) => (
                    <li key={item.id}>{item.text}</li>
                  ))}
                </ul>
                <Button
                  className="h-9 w-full text-[13px]"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      let next: RequestsView | undefined;
                      for (const item of g.items) next = await requestApi.merge(cardId, item.id, g.into.id);
                      setGroups((old) => old?.filter((x) => x.into.id !== g.into.id) ?? null);
                      return next;
                    })
                  }
                >
                  묶기
                </Button>
              </div>
            ))}
          </div>
        </Sheet>
      )}
      {merging && (
        <Sheet open onClose={() => setMerging(null)}>
          <ul className="max-h-[60dvh] space-y-2 overflow-y-auto">
            {live
              .filter((r) => r.id !== merging.id)
              .map((r) => (
                <li key={r.id}>
                  <button
                    className="w-full rounded-2xl border border-line px-4 py-3 text-left text-[14px]"
                    disabled={busy}
                    onClick={() => {
                      setMerging(null);
                      void run(() => requestApi.merge(cardId, merging.id, r.id));
                    }}
                  >
                    <span className="line-clamp-2">{r.text}</span>
                  </button>
                </li>
              ))}
          </ul>
        </Sheet>
      )}
    </div>
  );
}

function RequestRow({
  cardId,
  r,
  view,
  busy,
  run,
  onRef,
  onMerge,
}: {
  cardId: string;
  r: RequestView;
  view: RequestsView;
  busy: boolean;
  run: (work: () => Promise<RequestsView | void>) => Promise<void>;
  onRef?: (ref: RoomRef) => void;
  onMerge: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const live = r.status === "open" || r.status === "taken";
  const small = "h-8 px-3 text-[13px]";

  async function copyBrief() {
    const { text } = await requestApi.brief(cardId, r.id);
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <li className={`space-y-2 rounded-2xl border bg-surface p-4 ${r.pinned || r.kind === "bug" ? "border-marigold/60" : "border-line"}`}>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        {r.pinned && <span className="text-marigold">고정</span>}
        {r.kind === "bug" && <span className="rounded-full border border-marigold px-2 py-0.5 text-marigold">오류</span>}
        {r.ref && <RefChip target={r.ref} onClick={onRef ? () => onRef(r.ref!) : undefined} />}
        {STATUS_LABEL[r.status] && (
          <span className="text-muted">
            {STATUS_LABEL[r.status]}
            {r.takerName && r.status === "taken" ? ` · ${r.takerName}` : ""}
          </span>
        )}
      </div>
      <p className={`whitespace-pre-wrap text-[15px] ${live ? "" : "text-muted"}`}>{r.text}</p>
      <div className="flex items-center gap-3 text-[13px] text-muted">
        <button
          aria-pressed={r.liked}
          className={`rounded-full border px-3 py-1 ${r.liked ? "border-marigold text-marigold" : "border-line"}`}
          disabled={busy || r.own || !live}
          onClick={() => run(() => requestApi.like(cardId, r.id))}
        >
          공감 {r.likes}
        </button>
        {r.children.length > 0 && (
          <button className="text-ink" onClick={() => setOpen((v) => !v)}>
            같은 의견 {r.children.length}
          </button>
        )}
        <span className="ml-auto">써 본 사람 {r.triedPeople}</span>
      </div>
      {open && (
        <ul className="space-y-1.5 border-l border-line pl-3">
          {r.children.map((c) => (
            <li key={c.id} className="flex items-start gap-2 text-[14px]">
              <span className="min-w-0 flex-1 whitespace-pre-wrap">{c.text}</span>
              {!c.own && (
                <button className={`shrink-0 text-[12px] ${c.liked ? "text-marigold" : "text-muted"}`} disabled={busy} onClick={() => run(() => requestApi.like(cardId, c.id))}>
                  공감 {c.likes}
                </button>
              )}
              {view.canManage && (
                <button className="shrink-0 text-[12px] text-muted" disabled={busy} onClick={() => run(() => requestApi.merge(cardId, c.id, ""))}>
                  풀기
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(view.canTake || view.canManage) && (
        <div className="flex flex-wrap gap-2">
          {view.canTake && r.status === "open" && (
            <Button className={small} disabled={busy} onClick={() => run(() => requestApi.take(cardId, r.id))}>
              맡기
            </Button>
          )}
          {view.canTake && r.status === "taken" && (
            <Button tone="quiet" className={small} disabled={busy} onClick={() => run(copyBrief)}>
              {copied ? "복사됨" : "요청서 복사"}
            </Button>
          )}
          {r.status === "taken" && (r.mine || view.canManage) && (
            <Button tone="quiet" className={small} disabled={busy} onClick={() => run(() => requestApi.status(cardId, r.id, "done"))}>
              끝냄
            </Button>
          )}
          {view.canManage && live && (
            <>
              {r.status === "open" && (
                <>
                  <Button tone="quiet" className={small} disabled={busy} onClick={() => run(() => requestApi.pin(cardId, r.id, !r.pinned))}>
                    {r.pinned ? "고정 풀기" : "고정"}
                  </Button>
                  <Button tone="quiet" className={small} disabled={busy} onClick={onMerge}>
                    묶기
                  </Button>
                </>
              )}
              <Button tone="quiet" className={small} disabled={busy} onClick={() => run(() => requestApi.status(cardId, r.id, "closed"))}>
                닫기
              </Button>
            </>
          )}
          {view.canManage && !live && (
            <Button tone="quiet" className={small} disabled={busy} onClick={() => run(() => requestApi.status(cardId, r.id, "open"))}>
              다시 열기
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
