"use client";

import { useEffect, useState } from "react";
import { browserKind, escapeUrl } from "@/lib/install";
import { pushServerReady, readPushState, turnPushOff, turnPushOn, type PushState } from "@/lib/push/client";
import { parentPushTarget, recordShareApi, type RecordParentView } from "@/lib/record/client";
import { loadTenantConfig } from "@/lib/tenant/client";
import { Button, ErrorLine, errorText } from "../ui";
import { AttendCard } from "./AttendCard";
import { RecordReport } from "./RecordReport";

/**
 * 기록 학부모 리포트(/record/report?t=<가게>&k=<열쇠>): 출석 알림 켜기, 코치 한 줄, 이번 달 출석,
 * 문장, 목표 점수·집중 종목, 종목별 추이(반 평균·목표 점선). 로그인 없음. 다른 학생 이름은 보이지 않는다.
 */
export function RecordParent() {
  const [data, setData] = useState<RecordParentView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState("");

  useEffect(() => {
    void loadTenantConfig({ install: false }); // 가게 색·창 제목(설치 안내는 띄우지 않음)
    const found = new URLSearchParams(window.location.search).get("k") ?? "";
    recordShareApi.report(found).then(
      (report) => {
        setKey(found);
        setData(report);
      },
      (e) => setError(errorText(e)),
    );
  }, []);

  if (error) return <p className="p-8 text-center text-muted">{error}</p>;
  if (!data) return <p className="p-8 text-center text-muted">…</p>;

  return (
    <main className="mx-auto min-h-dvh max-w-xl space-y-5 px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <header>
        <p className="text-[13px] text-muted">{data.place}</p>
        <h1 className="font-serif text-[26px]">
          {data.name}
          {data.className && <span className="ml-2 text-[15px] text-muted">{data.className}</span>}
        </h1>
        {data.sessions.length > 0 && (
          <p className="text-[13px] text-muted">
            {data.sessions[0]} ~ {data.sessions.at(-1)} · {data.sessions.length}회
          </p>
        )}
      </header>
      <ParentPushRow shareKey={key} />
      {data.note && (
        <section className="rounded-2xl border border-marigold/50 bg-marigold/10 p-4">
          <p className="text-[12px] text-muted">코치</p>
          <p className="text-[15px] leading-relaxed">{data.note.text}</p>
        </section>
      )}
      {(data.attendance.stats.rate !== null || data.attendance.prev.stats.rate !== null || data.attendance.stats.excused > 0) && <AttendCard attendance={data.attendance} />}
      <RecordReport
        events={data.events}
        sessions={data.sessions}
        summaries={data.summaries}
        classAverages={data.classAverages}
        score={data.score}
        standardName={data.standardName}
        goals={data.goals}
        sentence={data.sentence}
      />
    </main>
  );
}

/**
 * 출석 알림 — 이 기기를 이 학생 보호자 알림에 묶는다.
 * 안드로이드 카톡·네이버 등 앱 안 브라우저(웹 알림이 안 됨)면 "브라우저로 열기"로 같은 주소를 바깥 브라우저에서 연다.
 * 아이폰은 홈 화면에 추가한 웹앱에서만 알림이 되는데 학부모 링크는 설치하지 않으니 숨김.
 */
function ParentPushRow({ shareKey }: { shareKey: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [escape, setEscape] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!shareKey) return;
    void (async () => {
      const kind = browserKind(navigator.userAgent);
      if (kind.kind === "inapp" && kind.os === "android") {
        const url = (await pushServerReady()) ? escapeUrl(kind, window.location.href) : null;
        setEscape(url);
        setState("unsupported");
        return;
      }
      setState(await readPushState(parentPushTarget(shareKey)).catch(() => "unsupported" as const));
    })();
  }, [shareKey]);

  if (escape)
    return (
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-3">
        <span className="flex flex-col text-[15px]">
          출석 알림
          <span className="text-[13px] text-muted">브라우저에서 켤 수 있어요</span>
        </span>
        <a className="inline-flex h-10 shrink-0 items-center rounded-full bg-marigold px-4 text-[14px] font-semibold text-night" href={escape}>
          브라우저로 열기
        </a>
      </div>
    );
  if (!state || state === "unsupported" || state === "install") return null;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const target = parentPushTarget(shareKey);
      setState(state === "on" ? await turnPushOff(target) : await turnPushOn(target));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-3">
        <span className="flex flex-col text-[15px]">
          출석 알림
          {state === "denied" && <span className="text-[13px] text-muted">브라우저 설정에서 알림이 막혀 있어요</span>}
        </span>
        <Button className="h-10 px-4 text-[14px]" tone={state === "on" ? "quiet" : "primary"} disabled={busy || state === "denied"} onClick={() => void toggle()}>
          {state === "on" ? "끄기" : "켜기"}
        </Button>
      </div>
      <ErrorLine error={error} />
    </div>
  );
}
