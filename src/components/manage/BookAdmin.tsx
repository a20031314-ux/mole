"use client";

import { useCallback, useEffect, useState } from "react";
import { copyText } from "@/lib/copy";
import QRCode from "qrcode";
import { bookAdmin, type BoardRow, type BookPerson } from "@/lib/book/client";
import { WEEKDAY_LABELS, dayLabel, dayStart, passDetail, timeLabel, ymdOf, type BookSettings, type MemberPass, type PassProduct, type Slot, type Visit } from "@/lib/book/rules";
import { Button, Chip, ErrorLine, Field, inputClass } from "../ui";
import { Section, Tabs } from "./parts";

/**
 * 가게 관리자 "예약" 탭(`book` 모듈):
 * 오늘(날짜별 수업 명단 → 출석 표시·관리자 취소, 그날 출석 기록) · 회원 이용권(발급·남은 횟수·끝 날짜 고치기)
 * · 시간표(요일·시각·길이·정원·강사) · 이용권 종류 · 출석 QR(인쇄·키 바꾸기) · 설정(취소 마감·예약 열림·대기).
 * manage가 false(강사·코치)면 오늘(출석만)·회원 이용권 보기·출석 QR 보기만(src/lib/roles.ts book.desk).
 */
type Sub = "today" | "people" | "slots" | "products" | "qr" | "settings";
const DAY = 24 * 3600_000;

export function BookAdmin({ tenant, manage = true }: { tenant: string; manage?: boolean }) {
  const [sub, setSub] = useState<Sub>("today");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Tabs
        tabs={[
          { id: "today" as const, label: "오늘" },
          { id: "people" as const, label: "회원 이용권" },
          ...(manage ? [{ id: "slots" as const, label: "시간표" }, { id: "products" as const, label: "이용권 종류" }] : []),
          { id: "qr" as const, label: "출석 QR" },
          ...(manage ? [{ id: "settings" as const, label: "설정" }] : []),
        ]}
        value={sub}
        onChange={setSub}
      />
      <ErrorLine error={error} />
      {sub === "today" && <Today busy={busy} run={run} onError={setError} manage={manage} />}
      {sub === "people" && <People busy={busy} run={run} onError={setError} manage={manage} />}
      {sub === "slots" && manage && <Slots busy={busy} run={run} onError={setError} />}
      {sub === "products" && manage && <Products busy={busy} run={run} onError={setError} />}
      {sub === "qr" && <Desk tenant={tenant} busy={busy} run={run} onError={setError} manage={manage} />}
      {sub === "settings" && manage && <Settings busy={busy} run={run} onError={setError} />}
    </div>
  );
}

type PartProps = { busy: boolean; run: (work: () => Promise<unknown>) => Promise<void>; onError: (error: unknown) => void; manage?: boolean };

// ── 오늘 ──────────────────────────────────────────────

function Today({ busy, run, onError, manage }: PartProps) {
  const [ymd, setYmd] = useState(() => ymdOf(Date.now()));
  const [rows, setRows] = useState<BoardRow[] | null>(null);
  const [visits, setVisits] = useState<(Visit & { name?: string })[]>([]);
  const fetchDay = useCallback(() => Promise.all([bookAdmin.board(ymd), bookAdmin.visits(ymd.slice(0, 6))]), [ymd]);
  const apply = useCallback(
    ([board, log]: Awaited<ReturnType<typeof fetchDay>>) => {
      setRows(board.sessions);
      setVisits(log.visits.filter((v) => ymdOf(v.at) === ymd));
    },
    [ymd],
  );
  const load = async () => apply(await fetchDay());
  useEffect(() => {
    fetchDay().then(apply, onError);
  }, [fetchDay, apply, onError]);

  const shift = (days: number) => setYmd(ymdOf(dayStart(ymd) + days * DAY + 12 * 3600_000));

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button tone="quiet" className="h-9 px-3" onClick={() => shift(-1)} aria-label="전날">
          ‹
        </Button>
        <span className="font-serif text-[20px]">{dayLabel(ymd)}</span>
        <Button tone="quiet" className="h-9 px-3" onClick={() => shift(1)} aria-label="다음 날">
          ›
        </Button>
      </div>
      {rows === null ? (
        <p className="text-muted">…</p>
      ) : rows.length === 0 ? (
        <p className="text-muted">수업 없음</p>
      ) : (
        rows.map(({ session, booked, waiting }) => (
          <Section key={session.id} title={`${timeLabel(session.at)} ${session.title}`}>
            <p className="text-[13px] text-muted">
              {session.staff && `${session.staff} · `}
              예약 {booked.length}/{session.capacity}
              {waiting.length > 0 && ` · 대기 ${waiting.length}`} · 출석 {booked.filter((b) => b.attended).length}
            </p>
            <ul className="divide-y divide-line">
              {booked.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span>{b.name}</span>
                  <span className="flex items-center gap-3">
                    <Chip on={Boolean(b.attended)} onClick={() => void run(async () => (await bookAdmin.attend(session.id, b.id, !b.attended), await load()))}>
                      {b.attended ? "출석" : "출석 전"}
                    </Chip>
                    {manage && (
                      <button className="text-[13px] text-muted hover:text-rose" disabled={busy} onClick={() => void run(async () => (await bookAdmin.kick(session.id, b.id), await load()))}>
                        취소
                      </button>
                    )}
                  </span>
                </li>
              ))}
              {waiting.map((w, i) => (
                <li key={w.id} className="flex justify-between py-2 text-muted">
                  <span>{w.name}</span>
                  <span className="text-[13px]">대기 {i + 1}</span>
                </li>
              ))}
            </ul>
          </Section>
        ))
      )}
      {visits.length > 0 && (
        <Section title={`출석 ${visits.length}`}>
          <ul className="divide-y divide-line text-[14px]">
            {visits.map((v) => (
              <li key={`${v.account}-${v.at}`} className="flex justify-between py-2">
                <span>{v.name}</span>
                <span className="text-muted">
                  {timeLabel(v.at)} · {v.sessionId ? "수업" : "자유 이용"} · {v.via === "qr" ? "QR" : "직접"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

// ── 회원 이용권 ────────────────────────────────────────

function People({ busy, run, onError, manage }: PartProps) {
  const [people, setPeople] = useState<BookPerson[] | null>(null);
  const [products, setProducts] = useState<PassProduct[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const apply = ([p, list]: [{ people: BookPerson[] }, { products: PassProduct[] }]) => {
    setPeople(p.people);
    setProducts(list.products.filter((x) => x.active));
  };
  // 강사·코치는 이용권 종류를 못 읽는다(발급 안 함).
  const fetchAll = useCallback(() => Promise.all([bookAdmin.people(), manage ? bookAdmin.products() : Promise.resolve({ products: [] as PassProduct[] })]), [manage]);
  const load = async () => apply(await fetchAll());
  useEffect(() => {
    fetchAll().then(([p, list]) => {
      setPeople(p.people);
      setProducts(list.products.filter((x) => x.active));
    }, onError);
  }, [fetchAll, onError]);

  if (people === null) return <p className="text-muted">…</p>;
  const shown = people.filter((p) => !query.trim() || (p.name ?? "").includes(query.trim()));
  return (
    <div className="space-y-3">
      <input className={inputClass} placeholder="이름 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
      {shown.length === 0 && <p className="text-muted">회원 없음</p>}
      <ul className="divide-y divide-line">
        {shown.map((person) => (
          <li key={person.id} className="py-3">
            <button className="flex w-full items-center justify-between gap-3 text-left" onClick={() => setOpen(open === person.id ? null : person.id)}>
              <span className="text-[15px]">{person.name}</span>
              <span className="text-[13px] text-muted">{person.passes.length ? person.passes.map((p) => `${p.name} ${passDetail(p)}`).join(" / ") : "이용권 없음"}</span>
            </button>
            {open === person.id && <PersonPasses person={person} products={products} busy={busy} run={run} onChanged={load} manage={Boolean(manage)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PersonPasses({ person, products, busy, run, onChanged, manage }: { person: BookPerson; products: PassProduct[]; busy: boolean; run: PartProps["run"]; onChanged: () => Promise<void>; manage: boolean }) {
  const [passes, setPasses] = useState<MemberPass[] | null>(null);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [start, setStart] = useState(() => toInput(ymdOf(Date.now())));
  useEffect(() => {
    void bookAdmin.passes(person.id).then((r) => setPasses(r.passes));
  }, [person.id]);

  const done = async (next: MemberPass[]) => {
    setPasses(next);
    await onChanged();
  };

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-line p-3">
      {!manage ? null : products.length > 0 ? (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="이용권">
            <select className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="시작">
            <input type="date" className={inputClass} value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Button disabled={busy || !productId} onClick={() => void run(async () => done((await bookAdmin.issue(person.id, productId, fromInput(start))).passes))}>
            발급
          </Button>
        </div>
      ) : (
        <p className="text-[14px] text-muted">이용권 종류 없음</p>
      )}
      {passes === null ? (
        <p className="text-muted">…</p>
      ) : (
        <ul className="space-y-2">
          {passes.map((pass) =>
            !manage ? (
              <li key={pass.id} className="flex justify-between text-[14px]">
                <span>{pass.name}</span>
                <span className="text-muted">{passDetail(pass)}</span>
              </li>
            ) : (
              <PassRow key={pass.id} pass={pass} busy={busy} onSave={(change) => run(async () => done((await bookAdmin.adjust(person.id, pass.id, change)).passes))} onRemove={() => run(async () => done((await bookAdmin.removePass(person.id, pass.id)).passes))} />
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function PassRow({ pass, busy, onSave, onRemove }: { pass: MemberPass; busy: boolean; onSave: (change: { left?: number; end?: string }) => void; onRemove: () => void }) {
  const [left, setLeft] = useState(String(pass.left ?? ""));
  const [end, setEnd] = useState(toInput(ymdOf(pass.end)));
  const changed = (pass.kind === "count" && left !== String(pass.left)) || end !== toInput(ymdOf(pass.end));
  return (
    <li className="flex flex-wrap items-end gap-2 text-[14px]">
      <span className="min-w-24 pb-2">{pass.name}</span>
      {pass.kind === "count" && (
        <Field label={`남은 횟수 / ${pass.total}`}>
          <input className={`${inputClass} w-20`} inputMode="numeric" value={left} onChange={(e) => setLeft(e.target.value.replace(/\D/g, ""))} />
        </Field>
      )}
      <Field label="끝">
        <input type="date" className={inputClass} value={end} onChange={(e) => setEnd(e.target.value)} />
      </Field>
      <Button tone="quiet" disabled={busy || !changed} onClick={() => onSave({ left: pass.kind === "count" ? Number(left) : undefined, end: fromInput(end) })}>
        저장
      </Button>
      <button className="pb-2 text-[13px] text-muted hover:text-rose" disabled={busy} onClick={onRemove}>
        지우기
      </button>
    </li>
  );
}

const toInput = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
const fromInput = (value: string) => value.replaceAll("-", "");

// ── 시간표 ────────────────────────────────────────────

const EMPTY_SLOT: Partial<Slot> = { title: "", weekdays: [], start: "19:00", minutes: 50, capacity: 10, staff: "", active: true };

function Slots({ busy, run, onError }: PartProps) {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [draft, setDraft] = useState<Partial<Slot> | null>(null);
  useEffect(() => {
    bookAdmin.slots().then((r) => setSlots(r.slots), onError);
  }, [onError]);
  if (slots === null) return <p className="text-muted">…</p>;

  const save = (slot: Partial<Slot>) =>
    run(async () => {
      setSlots((await bookAdmin.saveSlot(slot)).slots);
      setDraft(null);
    });

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        {slots.map((slot) => (
          <li key={slot.id} className="flex items-center justify-between gap-3 py-3">
            <button className="min-w-0 text-left" onClick={() => setDraft(slot)}>
              <p className={slot.active ? "" : "text-muted line-through"}>
                {slot.start} {slot.title}
              </p>
              <p className="text-[13px] text-muted">
                {slot.weekdays.map((d) => WEEKDAY_LABELS[d]).join("·")} · {slot.minutes}분 · 정원 {slot.capacity}
                {slot.staff && ` · ${slot.staff}`}
              </p>
            </button>
            <Chip on={slot.active} onClick={() => void save({ ...slot, active: !slot.active })}>
              {slot.active ? "켜짐" : "꺼짐"}
            </Chip>
          </li>
        ))}
      </ul>
      {draft ? (
        <SlotForm
          slot={draft}
          busy={busy}
          onSave={save}
          onCancel={() => setDraft(null)}
          onRemove={draft.id ? () => run(async () => (setSlots((await bookAdmin.removeSlot(draft.id!)).slots), setDraft(null))) : undefined}
        />
      ) : (
        <Button tone="quiet" onClick={() => setDraft(EMPTY_SLOT)}>
          수업 더하기
        </Button>
      )}
    </div>
  );
}

function SlotForm({ slot, busy, onSave, onCancel, onRemove }: { slot: Partial<Slot>; busy: boolean; onSave: (slot: Partial<Slot>) => void; onCancel: () => void; onRemove?: () => void }) {
  const [form, setForm] = useState(slot);
  const set = (patch: Partial<Slot>) => setForm((f) => ({ ...f, ...patch }));
  const days = form.weekdays ?? [];
  return (
    <div className="space-y-3 rounded-2xl border border-line p-4">
      <Field label="수업 이름">
        <input className={inputClass} maxLength={30} value={form.title ?? ""} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <div className="flex flex-wrap gap-2">
        {WEEKDAY_LABELS.map((label, d) => (
          <Chip key={label} on={days.includes(d)} onClick={() => set({ weekdays: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] })}>
            {label}
          </Chip>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="시작">
          <input type="time" className={inputClass} value={form.start ?? ""} onChange={(e) => set({ start: e.target.value })} />
        </Field>
        <Field label="길이(분)">
          <input className={inputClass} inputMode="numeric" value={form.minutes ?? ""} onChange={(e) => set({ minutes: Number(e.target.value.replace(/\D/g, "")) })} />
        </Field>
        <Field label="정원">
          <input className={inputClass} inputMode="numeric" value={form.capacity ?? ""} onChange={(e) => set({ capacity: Number(e.target.value.replace(/\D/g, "")) })} />
        </Field>
      </div>
      <Field label="강사·코치">
        <input className={inputClass} maxLength={20} value={form.staff ?? ""} onChange={(e) => set({ staff: e.target.value })} />
      </Field>
      <div className="flex gap-2">
        <Button disabled={busy} onClick={() => onSave(form)}>
          저장
        </Button>
        <Button tone="quiet" onClick={onCancel}>
          닫기
        </Button>
        {onRemove && (
          <button className="ml-auto text-[14px] text-muted hover:text-rose" disabled={busy} onClick={onRemove}>
            지우기
          </button>
        )}
      </div>
    </div>
  );
}

// ── 이용권 종류 ────────────────────────────────────────

function Products({ busy, run, onError }: PartProps) {
  const [products, setProducts] = useState<PassProduct[] | null>(null);
  const [form, setForm] = useState<Partial<PassProduct>>({ name: "", kind: "count", count: 10, days: 90, price: 0 });
  useEffect(() => {
    bookAdmin.products().then((r) => setProducts(r.products), onError);
  }, [onError]);
  if (products === null) return <p className="text-muted">…</p>;
  const set = (patch: Partial<PassProduct>) => setForm((f) => ({ ...f, ...patch }));
  const num = (value: string) => Number(value.replace(/\D/g, ""));

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        {products.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-3 py-3">
            <button className="text-left" onClick={() => setForm(p)}>
              <p className={p.active ? "" : "text-muted line-through"}>{p.name}</p>
              <p className="text-[13px] text-muted">
                {p.kind === "count" ? `${p.count}회 · ${p.days}일` : `${p.days}일 무제한`}
                {p.price > 0 && ` · ${p.price.toLocaleString("ko-KR")}원`}
              </p>
            </button>
            <Chip on={p.active} onClick={() => void run(async () => setProducts((await bookAdmin.saveProduct({ ...p, active: !p.active })).products))}>
              {p.active ? "판매 중" : "꺼짐"}
            </Chip>
          </li>
        ))}
      </ul>
      <div className="space-y-3 rounded-2xl border border-line p-4">
        <Field label="이름">
          <input className={inputClass} maxLength={30} value={form.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <div className="flex gap-2">
          <Chip on={form.kind === "count"} onClick={() => set({ kind: "count", count: form.count ?? 10 })}>
            횟수권
          </Chip>
          <Chip on={form.kind === "period"} onClick={() => set({ kind: "period" })}>
            기간권
          </Chip>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {form.kind === "count" && (
            <Field label="횟수">
              <input className={inputClass} inputMode="numeric" value={form.count ?? ""} onChange={(e) => set({ count: num(e.target.value) })} />
            </Field>
          )}
          <Field label="기간(일)">
            <input className={inputClass} inputMode="numeric" value={form.days ?? ""} onChange={(e) => set({ days: num(e.target.value) })} />
          </Field>
          <Field label="가격(원)">
            <input className={inputClass} inputMode="numeric" value={form.price ?? ""} onChange={(e) => set({ price: num(e.target.value) })} />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setProducts((await bookAdmin.saveProduct(form)).products);
                setForm({ name: "", kind: "count", count: 10, days: 90, price: 0 });
              })
            }
          >
            {form.id ? "저장" : "더하기"}
          </Button>
          {form.id && (
            <Button tone="quiet" onClick={() => setForm({ name: "", kind: "count", count: 10, days: 90, price: 0 })}>
              새로
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── 출석 QR ───────────────────────────────────────────

function Desk({ tenant, busy, run, onError, manage }: PartProps & { tenant: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const url = key ? `${window.location.origin}/checkin?t=${encodeURIComponent(tenant)}&k=${encodeURIComponent(key)}` : "";
  useEffect(() => {
    bookAdmin.desk().then((r) => setKey(r.key), onError);
  }, [onError]);
  useEffect(() => {
    if (!url) return;
    void QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: "M" }).then(setImage);
  }, [url]);

  function print() {
    if (!image) return;
    const page = window.open("", "_blank");
    if (!page) return;
    page.document.write(`<!doctype html><title>출석 QR</title><body style="margin:0;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;font-family:sans-serif"><h1 style="font-size:40px">출석</h1><img src="${image}" style="width:70vmin"><p style="font-size:20px">휴대폰 카메라로 찍어 주세요</p><script>onload=()=>print()</script></body>`);
    page.document.close();
  }

  return (
    <div className="space-y-4">
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- 화면에서 만든 QR 이미지
        <img src={image} alt="출석 QR" width={240} height={240} className="rounded-xl bg-white p-2" />
      ) : (
        <p className="text-muted">…</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!image} onClick={print}>
          인쇄
        </Button>
        <Button tone="quiet" disabled={!url} onClick={() => void copyText(url)}>
          주소 복사
        </Button>
        {manage && (
          <Button tone="quiet" disabled={busy} onClick={() => void run(async () => setKey((await bookAdmin.rotateDesk()).key))}>
            QR 바꾸기
          </Button>
        )}
      </div>
    </div>
  );
}

// ── 설정 ──────────────────────────────────────────────

function Settings({ busy, run, onError }: PartProps) {
  const [settings, setSettings] = useState<BookSettings | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    bookAdmin.settings().then((r) => setSettings(r.settings), onError);
  }, [onError]);
  if (!settings) return <p className="text-muted">…</p>;
  const set = (patch: Partial<BookSettings>) => {
    setSaved(false);
    setSettings({ ...settings, ...patch });
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Field label="취소 마감(시작 몇 시간 전)">
          <input className={inputClass} inputMode="numeric" value={settings.cancelHours} onChange={(e) => set({ cancelHours: Number(e.target.value.replace(/\D/g, "")) })} />
        </Field>
        <Field label="예약 받는 날(일)">
          <input className={inputClass} inputMode="numeric" value={settings.openDays} onChange={(e) => set({ openDays: Number(e.target.value.replace(/\D/g, "")) })} />
        </Field>
      </div>
      <Chip on={settings.waitlist} onClick={() => set({ waitlist: !settings.waitlist })}>
        대기 받기
      </Chip>
      <div className="flex items-center gap-3">
        <Button disabled={busy} onClick={() => void run(async () => (setSettings((await bookAdmin.saveSettings(settings)).settings), setSaved(true)))}>
          저장
        </Button>
        {saved && <span className="text-[14px] text-muted">저장됨</span>}
      </div>
    </div>
  );
}
