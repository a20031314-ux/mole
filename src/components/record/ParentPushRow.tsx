"use client";

import { useEffect, useState } from "react";
import { browserKind, escapeUrl } from "@/lib/install";
import { pushServerReady, readPushState, turnPushOff, turnPushOn, type PushState, type PushTarget } from "@/lib/push/client";
import { Button, ErrorLine } from "../ui";

/**
 * 출석 알림 — 이 기기를 이 학생 보호자 알림에 묶는다.
 * 안드로이드 카톡·네이버 등 앱 안 브라우저(웹 알림이 안 됨)면 "브라우저로 열기"로 같은 주소를 바깥 브라우저에서 연다.
 * 아이폰은 홈 화면에 추가한 웹앱에서만 알림이 되는데 학부모 링크는 설치하지 않으니 숨김.
 */
export function ParentPushRow({ target }: { target: PushTarget }) {
  const [state, setState] = useState<PushState | null>(null);
  const [escape, setEscape] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    void (async () => {
      const kind = browserKind(navigator.userAgent);
      if (kind.kind === "inapp" && kind.os === "android") {
        const url = (await pushServerReady()) ? escapeUrl(kind, window.location.href) : null;
        setEscape(url);
        setState("unsupported");
        return;
      }
      setState(await readPushState(target).catch(() => "unsupported" as const));
    })();
  }, [target]);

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
