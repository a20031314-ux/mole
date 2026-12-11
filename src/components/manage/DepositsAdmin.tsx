"use client";

import { useEffect, useState } from "react";
import type { DepositRequest, StrayDeposit } from "@community/core/server/depositStore.ts";
import { Button, ErrorLine } from "../ui";
import { Section } from "./parts";

/**
 * 운영자 화면 "입금" — 무통장입금 충전(core/server/depositStore.ts).
 * 열린 신청(금액·입금자 코드·기한)을 은행 앱과 맞춰 "입금 확인"하면 그 지갑에 크레딧이 들어간다.
 * 입금 알림이 들어왔는데 신청과 안 맞은 것은 아래에 남는다.
 */
type View = { open: DepositRequest[]; stray: StrayDeposit[]; account: string; hook: boolean };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const when = (ms: number) => new Date(ms).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function DepositsAdmin({ call }: { call: <T>(body: Record<string, unknown>) => Promise<T> }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    call<View>({ action: "deposits" }).then(
      (next) => alive && setView(next),
      (caught) => alive && setError(caught),
    );
    return () => {
      alive = false;
    };
  }, [call]);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      setView(await call<View>(body));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!view) return error ? <ErrorLine error={error} /> : null;
  if (!view.account && view.open.length === 0 && view.stray.length === 0) return null;

  return (
    <Section title="입금">
      <p className="text-[13px] text-muted">
        {view.account || "통장 없음"} · {view.hook ? "자동 확인 켜짐" : "자동 확인 꺼짐"}
      </p>
      <ErrorLine error={error} />
      {view.open.length === 0 ? (
        <p className="text-[14px] text-muted">기다리는 입금 없음</p>
      ) : (
        <ul className="divide-y divide-line">
          {view.open.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="min-w-0">
                <span className="block text-[16px] tabular-nums">
                  {won(row.amount)} <span className="text-[13px] text-muted">· {row.code}</span>
                </span>
                <span className="block truncate text-[12px] text-muted">
                  {row.credits.toLocaleString("ko-KR")}크레딧 · {row.tenant}/{row.wallet} · ~{when(row.expiresAt)}
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                <Button className="h-9 px-3 text-[13px]" disabled={busy} onClick={() => act({ action: "deposits.confirm", id: row.id })}>
                  입금 확인
                </Button>
                <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={() => act({ action: "deposits.cancel", id: row.id })}>
                  취소
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {view.stray.length > 0 && (
        <>
          <h3 className="pt-2 text-[14px] text-muted">안 맞은 입금</h3>
          <ul className="divide-y divide-line">
            {view.stray.map((row) => (
              <li key={`${row.at}-${row.raw}`} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block text-[15px] tabular-nums">
                    {row.amount ? won(row.amount) : "금액 모름"} {row.name && <span className="text-[13px] text-muted">· {row.name}</span>}
                  </span>
                  <span className="block truncate text-[12px] text-muted">
                    {when(row.at)} · {row.raw}
                  </span>
                </span>
                <Button tone="quiet" className="h-9 shrink-0 px-3 text-[13px]" disabled={busy} onClick={() => act({ action: "deposits.dismiss", at: row.at, raw: row.raw })}>
                  지우기
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}
