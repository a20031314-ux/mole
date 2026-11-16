import { runInSoloSpace, soloDailyLeft, soloDailyLimit, soloDailyRefund } from "@community/core/server/soloSpace.ts";
import type { ServiceDef } from "../../services.ts";
import type { Student } from "../learn/rules.ts";
import { aiReady } from "./learnAi.ts";
import { bookStep, myBooks, openBook, readAnswerKey, readBooks, removeBook, saveBook } from "./learnBook.ts";
import { addClass, addStudents, readClasses, readStudents, type LearnResult } from "./learnStore.ts";

/**
 * 📘 교재 회독 혼자 쓰기 — 학원판 learnBook을 그대로, 그 사람의 개인 공간에서(반 "나" · 학생 "나" 하나).
 * 교재는 늘 그 반에 걸린다(학생이 곧 관리자). 정답 사진은 서비스 하루 한도(운영자 AI 사용료).
 *
 *   home                     → { books, ai: { enabled, left } }
 *   book { id }              → { book }        BookView
 *   book.save { book }       → { book }        교재 저장(쓰는 반은 저절로 "나")
 *   book.edit { id }         → { book }        고치기용 원본(정답표 포함)
 *   book.remove { id }
 *   book.step { book, op, item?, given?, result?, on? } → { book }
 *   book.answers { parts, image } → { read, left }   하루 ai.perUser장(SOLO_LIMIT), 전체 ai.total(SOLO_BUSY)
 */
const fail = (error: string) => ({ ok: false as const, error });

async function me(): Promise<Student> {
  const students = await readStudents();
  if (students[0]) return students[0];
  let classes = await readClasses();
  if (!classes.length) {
    await addClass("나");
    classes = await readClasses();
  }
  const added = await addStudents("나", classes[0].id);
  if (!added.ok) throw new Error(added.error);
  return added.value[0];
}

export async function soloBook(service: ServiceDef, accountId: string, action: string, body: Record<string, unknown>): Promise<LearnResult<unknown>> {
  return runInSoloSpace(service.id, accountId, async () => {
    const student = await me();
    switch (action) {
      case "home":
        return {
          ok: true as const,
          value: { books: await myBooks(student), ai: { enabled: aiReady(), left: await soloDailyLeft(service.id, accountId, "photo", service.ai.perUser) } },
        };
      case "book": {
        const r = await openBook(student, body.id);
        return r.ok ? { ok: true as const, value: { book: r.value } } : r;
      }
      case "book.edit": {
        const book = (await readBooks()).find((b) => b.id === body.id);
        return book ? { ok: true as const, value: { book } } : fail("NOT_FOUND");
      }
      case "book.save": {
        const input = body.book && typeof body.book === "object" ? (body.book as Record<string, unknown>) : {};
        const r = await saveBook({ ...input, classIds: [student.classId] });
        return r.ok ? { ok: true as const, value: { book: r.value } } : r;
      }
      case "book.remove": {
        const r = await removeBook(body.id);
        return r.ok ? { ok: true as const, value: { ok: true } } : r;
      }
      case "book.step": {
        const r = await bookStep(student, { book: body.book, op: body.op, key: body.item, given: body.given, result: body.result, on: body.on, text: body.text, reason: body.reason, ink: body.ink });
        return r.ok ? { ok: true as const, value: { book: r.value } } : r;
      }
      case "book.answers": {
        if (!aiReady()) return fail("AI_NOT_SET");
        const limit = await soloDailyLimit(service.id, accountId, "photo", service.ai);
        if (!limit.ok) return fail(limit.error);
        const r = await readAnswerKey(body.parts, body.image);
        if (!r.ok) {
          await soloDailyRefund(service.id, accountId, "photo");
          return r;
        }
        return { ok: true as const, value: { read: r.value, left: limit.left } };
      }
      default:
        return fail("UNKNOWN_ACTION");
    }
  });
}
