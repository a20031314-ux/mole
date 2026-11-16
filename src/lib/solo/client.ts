import { postAction } from "@community/core/api.ts";
import type { AnswerRead, Book, BookCard, BookStepInput, BookView } from "../learn/client";

/** 화면 → /api/solo(혼자 쓰기 서비스). 서버 동작은 server/soloBook.ts 머리 주석. */
export function soloApi(service: string) {
  const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/solo", { service, action, ...body });
  return {
    home: () => call<{ books: BookCard[]; ai: { enabled: boolean; left: number } }>("home"),
    book: (id: string) => call<{ book: BookView }>("book", { id }),
    edit: (id: string) => call<{ book: Book }>("book.edit", { id }),
    save: (book: unknown) => call<{ book: Book }>("book.save", { book }),
    remove: (id: string) => call<{ ok: true }>("book.remove", { id }),
    step: (book: string, step: BookStepInput) => call<{ book: BookView }>("book.step", { book, ...step }),
    readAnswers: (parts: unknown, image: string) => call<{ read: AnswerRead; left: number }>("book.answers", { parts, image }),
  };
}
