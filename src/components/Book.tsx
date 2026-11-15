"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Capacitor } from "@capacitor/core";
import { clientTenant } from "@community/core/tenantClient.ts";
import { readTenantState, serverTenantState, subscribeTenant } from "@/lib/tenant/client";
import { bookApi, type BookHome } from "@/lib/book/client";
import { dayLabel, passDetail, timeLabel, type SessionCard } from "@/lib/book/rules";
import { Button, Chip, ErrorLine, Sheet } from "./ui";

/**
 * 예약 탭(`book` 모듈): 내 이용권 → 내 예약 → 날짜 → 그날 수업(남은 자리·예약·대기·취소).
 * 마감 뒤 취소는 횟수를 돌려받지 못한다고 한 번 묻는다.
 */
export function Book() {
  const tenant = useSyncExternalStore(subscribeTenant, readTenantState, serverTenantState);
  const t = clientTenant();
  const payLink = tenant.config.modules.pay && !Capacitor.isNativePlatform() ? `/pay${t ? `?t=${encodeURIComponent(t)}` : ""}` : null;
  const [home, setHome] = useState<BookHome | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<SessionCard | null>(null);
  const [notice, setNotice] = useState("");
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    bookApi.home().then(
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

  const days = useMemo(() => [...new Set((home?.sessions ?? []).map((s) => s.ymd))], [home]);
  const picked = day && days.includes(day) ? day : days[0] ?? null;
  const mine = (home?.sessions ?? []).filter((s) => s.mine);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setNotice("");
    try {
      setNotice(await work());
      setError(null);
      reload();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  const bookIt = (s: SessionCard) =>
    run(async () => ((await bookApi.book(s.id)).status === "waiting" ? "대기했어요" : "예약했어요"));
  const cancelIt = (s: SessionCard) =>
    run(async () => {
      const result = await bookApi.cancel(s.id);
      return s.mine === "waiting" ? "대기를 취소했어요" : result.refunded ? "취소했어요 · 1회 돌려받음" : "취소했어요";
    });

  if (!home) {
    return (
      <div className="flex-1 px-5">
        {error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>}
      </div>
    );
  }

  return (
    <div className="flex-1 space-y-8 overflow-y-auto px-5 pb-10">
      <section className="space-y-2">
        {home.passes.length === 0 ? (
          <div className="rounded-2xl border border-line px-4 py-4">
            <div className="flex items-center justify-between">
              <p className="text-[15px] text-muted">이용권 없음</p>
              {payLink && (
                <a className="text-[14px] text-marigold" href={payLink}>
                  이용권 사기
                </a>
              )}
            </div>
            {home.products.length > 0 && (
              <ul className="mt-3 space-y-1 text-[14px]">
                {home.products.map((p) => (
                  <li key={p.id} className="flex justify-between">
                    <span>{p.name}</span>
                    {p.price > 0 && <span className="text-muted">{p.price.toLocaleString("ko-KR")}원</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          home.passes.map((pass) => (
            <div key={pass.id} className="flex items-center justify-between rounded-2xl border border-line px-4 py-4">
              <span className="text-[15px]">{pass.name}</span>
              <span className="text-[14px] text-muted">{passDetail(pass)}</span>
            </div>
          ))
        )}
      </section>

      {notice && <p className="text-[14px] text-marigold">{notice}</p>}
      <ErrorLine error={error} />

      {mine.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-serif text-[20px]">내 예약</h2>
          <ul className="divide-y divide-line">
            {mine.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-3">
                <span className="text-[15px]">
                  {dayLabel(s.ymd)} {timeLabel(s.at)} · {s.title}
                  {s.mine === "waiting" && <span className="ml-2 text-[13px] text-marigold">대기</span>}
                </span>
                {s.open && (
                  <button className="text-[14px] text-muted hover:text-ink" disabled={busy} onClick={() => (s.mine === "booked" && !s.refundable ? setConfirm(s) : void cancelIt(s))}>
                    취소
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        {days.length === 0 ? (
          <p className="text-muted">열린 수업 없음</p>
        ) : (
          <>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {days.map((ymd) => (
                <Chip key={ymd} on={ymd === picked} onClick={() => setDay(ymd)}>
                  {dayLabel(ymd)}
                </Chip>
              ))}
            </div>
            <ul className="space-y-2">
              {home.sessions
                .filter((s) => s.ymd === picked)
                .map((s) => {
                  const left = Math.max(0, s.capacity - s.booked);
                  return (
                    <li key={s.id} className="flex items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[16px]">
                          <span className="font-semibold">{timeLabel(s.at)}</span> {s.title}
                        </p>
                        <p className="text-[13px] text-muted">
                          {s.staff && `${s.staff} · `}
                          {left > 0 ? `${left}/${s.capacity}자리` : s.waiting > 0 ? `마감 · 대기 ${s.waiting}` : "마감"}
                        </p>
                      </div>
                      {s.mine ? (
                        <Button tone="quiet" className="h-10 shrink-0 px-4 text-[14px]" disabled={busy || !s.open} onClick={() => (s.mine === "booked" && !s.refundable ? setConfirm(s) : void cancelIt(s))}>
                          {s.mine === "waiting" ? "대기 취소" : "예약 취소"}
                        </Button>
                      ) : (
                        <Button className="h-10 shrink-0 px-4 text-[14px]" disabled={busy || !s.open || home.passes.length === 0 || (left === 0 && !home.settings.waitlist)} onClick={() => void bookIt(s)}>
                          {!s.open ? "마감" : left > 0 ? "예약" : home.settings.waitlist ? "대기" : "마감"}
                        </Button>
                      )}
                    </li>
                  );
                })}
            </ul>
          </>
        )}
      </section>

      <Sheet open={confirm !== null} onClose={() => setConfirm(null)}>
        <h2 className="font-serif text-[22px]">취소할까요?</h2>
        <p className="mt-2 text-[15px] text-muted">수업 {home.settings.cancelHours}시간 전이 지나 횟수는 돌려받지 못해요.</p>
        <div className="mt-6 flex flex-col gap-3">
          <Button
            tone="danger"
            onClick={() => {
              const s = confirm;
              setConfirm(null);
              if (s) void cancelIt(s);
            }}
          >
            취소하기
          </Button>
          <Button tone="quiet" onClick={() => setConfirm(null)}>
            그대로 두기
          </Button>
        </div>
      </Sheet>
    </div>
  );
}
