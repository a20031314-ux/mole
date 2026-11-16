"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { deleteAccount, logout, refreshAccount } from "@community/core/account/client.ts";
import { readCachedAccount, subscribeSession } from "@community/core/account/session.ts";
import { ApiError } from "@community/core/api.ts";
import type { BookCard, BookView } from "@/lib/learn/client";
import { soloApi } from "@/lib/solo/client";
import type { ServiceDef } from "../../services";
import { LoginScreen } from "../LoginScreen";
import { BookCards, BookDetail, type BookApi } from "../learn/BookParts";
import { BookForm, bookOf, draftOf, type Draft } from "../manage/LearnBooks";
import { Button, ErrorLine } from "../ui";

/**
 * 혼자 쓰기 서비스 화면(`src/services.ts`) — 지금은 📘 교재 회독(exam-book).
 * 로그인(코어 계정) → 내 교재 → 번호 칸(학원 학생 화면과 같은 BookDetail) · 교재 등록·고치기(학원 관리자와 같은 BookForm, 반·개념 칸 없음).
 */
type Stage = { kind: "home" } | { kind: "book"; book: BookView } | { kind: "edit"; draft: Draft };

export function SoloApp({ service }: { service: ServiceDef }) {
  const account = useSyncExternalStore(subscribeSession, readCachedAccount, () => null);
  useEffect(() => {
    document.title = service.name;
    void refreshAccount().catch(() => undefined);
  }, [service.name]);
  if (!account) return <LoginScreen headline={service.headline} />;
  return <Books service={service} />;
}

function Books({ service }: { service: ServiceDef }) {
  const api = useMemo(() => soloApi(service.id), [service.id]);
  const bookApi = useMemo<BookApi>(() => ({ books: async () => ({ books: (await api.home()).books }), open: api.book, step: api.step }), [api]);
  const [stage, setStage] = useState<Stage>({ kind: "home" });
  const [home, setHome] = useState<{ books: BookCard[]; ai: { enabled: boolean; left: number } } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => setHome(await api.home()), [api]);
  useEffect(() => {
    api.home().then(setHome, setError);
  }, [api]);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "SIGNED_OUT") await logout();
      else setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const back = () => run(async () => {
    await load();
    setStage({ kind: "home" });
  });

  return (
    <main className="mx-auto min-h-dvh max-w-xl px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      {stage.kind === "book" ? (
        <BookDetail
          key={stage.book.id}
          api={bookApi}
          book={stage.book}
          onBack={() => void back()}
          extra={
            <button className="text-[14px] text-muted" onClick={() => run(async () => setStage({ kind: "edit", draft: draftOf((await api.edit(stage.book.id)).book) }))}>
              고치기
            </button>
          }
        />
      ) : stage.kind === "edit" ? (
        <div className="space-y-4">
          <ErrorLine error={error} />
          <BookForm
            initial={stage.draft}
            busy={busy}
            readAnswers={home?.ai.enabled && home.ai.left > 0 ? api.readAnswers : undefined}
            onCancel={() => void back()}
            onSave={(draft) =>
              run(async () => {
                const { book } = await api.save(bookOf(draft));
                setStage({ kind: "book", book: (await api.book(book.id)).book });
                await load();
              })
            }
            onRemove={
              stage.draft.id
                ? () => {
                    if (window.confirm(`'${stage.draft.title}'와 회독 기록을 지울까요?`))
                      void run(async () => {
                        await api.remove(stage.draft.id!);
                        await back();
                      });
                  }
                : undefined
            }
          />
        </div>
      ) : (
        <div className="space-y-5">
          <header className="flex items-end justify-between gap-3">
            <h1 className="font-serif text-[26px]">{service.name}</h1>
            <button className="text-[14px] text-muted" onClick={() => void logout()}>
              나가기
            </button>
          </header>
          <ErrorLine error={error} />
          <Button className="w-full" disabled={busy} onClick={() => setStage({ kind: "edit", draft: draftOf(null) })}>
            + 교재
          </Button>
          {!home ? (
            <p className="text-muted">…</p>
          ) : home.books.length === 0 ? (
            <p className="py-10 text-center text-muted">교재 없음</p>
          ) : (
            <BookCards books={home.books} onOpen={(id) => run(async () => setStage({ kind: "book", book: (await api.book(id)).book }))} />
          )}
          <div className="pt-10 text-center">
            <button
              className="text-[13px] text-muted"
              onClick={() => {
                if (window.confirm("계정과 모든 교재·회독 기록을 지울까요?")) void run(() => deleteAccount());
              }}
            >
              계정 지우기
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
