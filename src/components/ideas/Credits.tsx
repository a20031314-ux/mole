/** AI 크레딧 표시 — 버튼에 붙는 값, 남은 양(누르면 추이), 추이 시트(최근 30일 기능별 막대 · 소진 예상). */

import { useEffect, useState } from "react";
import { creditApi } from "@/lib/ideas/client";
import { AI_FEATURE_NAMES, type AiFeature, type CreditsUsage } from "@/lib/ideas/credits";
import { ErrorLine, Sheet } from "../ui";

export function CreditCost({ value }: { value: number }) {
  return (
    <span className="ml-1.5 tabular-nums text-muted" aria-label={`${value}크레딧`}>
      · {value}
    </span>
  );
}

/** 남은 크레딧. 누르면 추이 시트. */
export function CreditLeft({ cardId, value }: { cardId: string; value: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-[13px] tabular-nums text-muted underline-offset-4 hover:underline" onClick={() => setOpen(true)}>
        크레딧 {value.toLocaleString("ko-KR")}
      </button>
      {open && <CreditSheet cardId={cardId} onClose={() => setOpen(false)} />}
    </>
  );
}

// 기능마다 한 가지 색(토큰만). 순서는 막대에 쌓는 순서.
const FEATURES: { id: AiFeature; color: string }[] = [
  { id: "draft", color: "fill-marigold" },
  { id: "group", color: "fill-ink" },
  { id: "summary", color: "fill-muted" },
];
const SWATCH: Record<AiFeature, string> = { draft: "bg-marigold", group: "bg-ink", summary: "bg-muted" };

function CreditSheet({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const [usage, setUsage] = useState<CreditsUsage | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [only, setOnly] = useState<AiFeature | null>(null);

  useEffect(() => {
    let alive = true;
    creditApi.usage(cardId).then(
      (next) => alive && setUsage(next),
      (e: unknown) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
  }, [cardId]);

  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        {!usage ? (
          error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>
        ) : (
          <>
            <div>
              <p className="text-[13px] text-muted">남은 크레딧</p>
              <p className="text-[28px] font-semibold tabular-nums">{usage.left.toLocaleString("ko-KR")}</p>
              <p className="text-[13px] tabular-nums text-muted">
                무료 {usage.free.toLocaleString("ko-KR")} / {usage.monthlyFree.toLocaleString("ko-KR")} · 충전 {usage.paid.toLocaleString("ko-KR")}
                {usage.daysLeft !== null && ` · 지금 속도면 약 ${usage.daysLeft.toLocaleString("ko-KR")}일`}
              </p>
            </div>
            <UsageBars usage={usage} only={only} />
            <ul className="space-y-1">
              {FEATURES.map((f) => {
                const total = usage.days.reduce((sum, d) => sum + d.byFeature[f.id], 0);
                const picked = only === f.id;
                return (
                  <li key={f.id}>
                    <button
                      type="button"
                      aria-pressed={picked}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[14px] ${picked ? "bg-night" : ""}`}
                      onClick={() => setOnly(picked ? null : f.id)}
                    >
                      <span className={`h-2.5 w-2.5 rounded-sm ${SWATCH[f.id]}`} />
                      <span>{AI_FEATURE_NAMES[f.id]}</span>
                      <span className="text-muted">· {usage.prices[f.id]}</span>
                      <span className="ml-auto tabular-nums">{total.toLocaleString("ko-KR")}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** 최근 30일 날마다 막대(기능별로 쌓음). 하나를 고르면 그 기능만. */
function UsageBars({ usage, only }: { usage: CreditsUsage; only: AiFeature | null }) {
  const shown = only ? FEATURES.filter((f) => f.id === only) : FEATURES;
  const totals = usage.days.map((d) => shown.reduce((sum, f) => sum + d.byFeature[f.id], 0));
  const peak = Math.max(1, ...totals);
  const width = 300;
  const height = 96;
  const band = width / usage.days.length;
  const sum = totals.reduce((a, b) => a + b, 0);
  return (
    <figure>
      <svg viewBox={`0 0 ${width} ${height + 14}`} className="w-full" role="img" aria-label={`최근 ${usage.days.length}일 ${sum}크레딧`}>
        <line x1={0} x2={width} y1={height} y2={height} className="stroke-line" />
        {usage.days.map((d, i) => {
          let top = height;
          return (
            <g key={d.day}>
              <title>{`${d.day.slice(5)} · ${totals[i]}`}</title>
              {shown.map((f) => {
                const h = (d.byFeature[f.id] / peak) * (height - 4);
                if (h <= 0) return null;
                top -= h;
                return <rect key={f.id} x={i * band + band * 0.15} y={top} width={band * 0.7} height={h} className={f.color} />;
              })}
            </g>
          );
        })}
        <text x={0} y={height + 12} className="fill-muted text-[9px]">
          {usage.days[0]?.day.slice(5).replace("-", ".")}
        </text>
        <text x={width} y={height + 12} textAnchor="end" className="fill-muted text-[9px]">
          오늘
        </text>
      </svg>
      <figcaption className="text-right text-[12px] tabular-nums text-muted">
        {usage.days.length}일 {sum.toLocaleString("ko-KR")} · 최고 {peak.toLocaleString("ko-KR")}/일
      </figcaption>
    </figure>
  );
}
