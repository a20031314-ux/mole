"use client";

import { useEffect, useState } from "react";
import { compViewApi, type CompPublic } from "@/lib/comp/client";
import { dayText, FORMAT_LABELS } from "@/lib/comp/rules";
import { loadTenantConfig } from "@/lib/tenant/client";
import { errorText } from "../ui";
import { CompBoard, stateLabel } from "./CompBoard";

/** 대회 공개 보기(/comp?t=<가게>&k=<열쇠>): 우승·대진표·조별 순위표. 로그인 없음, 1분마다 새로. */
export function CompPublicView() {
  const [data, setData] = useState<{ place: string; comp: CompPublic } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadTenantConfig({ install: false }); // 가게 색·창 제목(설치 안내는 띄우지 않음)
    const key = new URLSearchParams(window.location.search).get("k") ?? "";
    const load = () => compViewApi.view(key).then(setData, (e) => setError(errorText(e)));
    void load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && void load(), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (error && !data) return <p className="p-8 text-center text-muted">{error}</p>;
  if (!data) return <p className="p-8 text-center text-muted">…</p>;
  const { comp } = data;

  return (
    <main className="mx-auto min-h-dvh max-w-4xl space-y-5 px-5 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <header>
        <p className="text-[13px] text-muted">{data.place}</p>
        <h1 className="font-serif text-[26px]">{comp.name}</h1>
        <p className="text-[13px] text-muted">{[dayText(comp.day), FORMAT_LABELS[comp.format], `${comp.players.length}명`, stateLabel(comp)].filter(Boolean).join(" · ")}</p>
      </header>
      {comp.matches.length === 0 ? <p className="text-muted">편성 전</p> : <CompBoard comp={comp} />}
    </main>
  );
}
