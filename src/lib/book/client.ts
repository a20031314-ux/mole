import { postAction } from "@community/core/api.ts";
import type { BookSettings, MemberPass, PassProduct, Session, SessionCard, Slot, Visit } from "./rules";

/** 앱 → /api/book. 서버 동작 설명은 app/api/book/route.ts 머리 주석. */
const call = <T,>(action: string, body: Record<string, unknown> = {}) => postAction<T>("/api/book", { action, ...body });

export type BookHome = { passes: MemberPass[]; ended: MemberPass[]; sessions: SessionCard[]; settings: BookSettings; products: PassProduct[] };
export type BoardPerson = { id: string; name?: string; at: number; attended?: number | null };
export type BoardRow = { session: Session; booked: BoardPerson[]; waiting: BoardPerson[] };
export type BookPerson = { id: string; name?: string; passes: MemberPass[] };
export type CheckinResult = { already: boolean; session: Session | null; pass: MemberPass | null };

export const bookApi = {
  home: () => call<BookHome>("home"),
  book: (id: string) => call<{ status: "booked" | "waiting" }>("book", { id }),
  cancel: (id: string) => call<{ refunded: boolean }>("cancel", { id }),
  checkin: (key: string) => call<CheckinResult>("checkin", { key }),
  visits: () => call<{ visits: Visit[] }>("visits"),
};

export const bookAdmin = {
  board: (ymd: string) => call<{ ymd: string; sessions: BoardRow[] }>("board", { ymd }),
  slots: () => call<{ slots: Slot[] }>("slots"),
  saveSlot: (slot: Partial<Slot>) => call<{ slots: Slot[] }>("slot.save", { slot }),
  removeSlot: (id: string) => call<{ slots: Slot[] }>("slot.remove", { id }),
  products: () => call<{ products: PassProduct[] }>("products"),
  saveProduct: (product: Partial<PassProduct>) => call<{ products: PassProduct[] }>("product.save", { product }),
  removeProduct: (id: string) => call<{ products: PassProduct[] }>("product.remove", { id }),
  people: () => call<{ people: BookPerson[] }>("people"),
  passes: (target: string) => call<{ passes: MemberPass[] }>("passes", { target }),
  issue: (target: string, productId: string, start: string, note = "") => call<{ passes: MemberPass[] }>("pass.issue", { target, productId, start, note }),
  adjust: (target: string, passId: string, change: { left?: number; end?: string; note?: string }) => call<{ passes: MemberPass[] }>("pass.adjust", { target, passId, ...change }),
  removePass: (target: string, passId: string) => call<{ passes: MemberPass[] }>("pass.remove", { target, passId }),
  attend: (id: string, target: string, on: boolean) => call<{ ok: true }>("attend", { id, target, on }),
  kick: (id: string, target: string) => call<{ refunded: boolean }>("kick", { id, target }),
  settings: () => call<{ settings: BookSettings }>("settings"),
  saveSettings: (settings: BookSettings) => call<{ settings: BookSettings }>("settings.save", { settings }),
  desk: () => call<{ key: string }>("desk"),
  rotateDesk: () => call<{ key: string }>("desk.rotate"),
  visits: (yyyymm: string) => call<{ visits: (Visit & { name?: string })[] }>("visits.all", { yyyymm }),
};
