import type { ReactNode } from "react";

/**
 * 앱 지도 나무: 앱 → 화면 → 구역(parent로 품은 구역 밑에, 깊이대로) → 요소(동작).
 * 가지는 <details>로 접고 펴서 서버 그림(웹 공개 페이지)·앱 둘 다 자바스크립트 없이도 열린다.
 * 화면 줄의 끝 버튼, 구역·요소 줄의 끝 버튼은 쓰는 곳이 slot으로 넣는다.
 */
export type TreeAction = { id: string; label: string; sub?: string; admin?: boolean };
export type TreePart = { id: string; label: string; parent?: string | null; kind?: "screen" | "part"; actions?: TreeAction[] };
export type TreeScreen = { id: string; label: string; image?: string; parts: TreePart[]; dim?: boolean };

type Slots = {
  screenEnd?: (s: TreeScreen) => ReactNode;
  partEnd?: (s: TreeScreen, p: TreePart) => ReactNode;
  actionEnd?: (s: TreeScreen, p: TreePart, a: TreeAction) => ReactNode;
};

export function StructureTree({
  root,
  screens,
  onImage,
  ...slots
}: Slots & {
  root: string;
  screens: TreeScreen[];
  /** 작은 캡처를 눌렀을 때(데모로 열기 등). 없으면 캡처는 그림만. */
  onImage?: (s: TreeScreen) => void;
}) {
  return (
    <div className="text-[15px]">
      <p className="flex items-center gap-2 pb-2 font-semibold">
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-marigold" />
        <span className="truncate">{root}</span>
        <span className="shrink-0 text-[12px] font-normal text-muted">화면 {screens.length}</span>
      </p>
      <ul className="ml-[4px] border-l-2 border-line">
        {screens.map((s) => (
          <li key={s.id} className={`relative pl-4 ${s.dim ? "opacity-30" : ""}`}>
            <span aria-hidden="true" className="absolute left-0 top-[30px] h-0.5 w-3 bg-line" />
            <details className="group py-1">
              <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3">
                <Thumb screen={s} onImage={onImage} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{s.label}</span>
                  <span className="block text-[12px] text-muted">
                    구역 {s.parts.length}
                    {s.parts.some((p) => p.actions) && ` · 요소 ${s.parts.reduce((n, p) => n + (p.actions?.length ?? 0), 0)}`}
                  </span>
                </span>
                {slots.screenEnd?.(s)}
                <span aria-hidden="true" className="shrink-0 text-muted transition-transform group-open:rotate-90">
                  ›
                </span>
              </summary>
              <Branch screen={s} parent={null} slots={slots} />
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 한 부모 밑의 구역들(그 아래는 다시 Branch). */
function Branch({ screen, parent, slots }: { screen: TreeScreen; parent: string | null; slots: Slots }) {
  const known = new Set(screen.parts.map((p) => p.id));
  const kids = screen.parts.filter((p) => (p.parent && known.has(p.parent) ? p.parent : null) === parent);
  if (kids.length === 0) return null;
  return (
    <ul className="ml-[12px] border-l-2 border-line">
      {kids.map((p) => {
        const hasKids = screen.parts.some((x) => x.parent === p.id);
        const actions = p.actions ?? [];
        const row = (
          <>
            {p.kind === "screen" && <span className="shrink-0 rounded-full border border-marigold/60 px-2 py-0.5 text-[11px] text-marigold">화면</span>}
            <span className={`min-w-0 flex-1 truncate ${parent === null || p.kind === "screen" ? "text-ink" : "text-ink/80"}`}>{p.label}</span>
            {p.actions && <span className="shrink-0 text-[12px] text-muted">{actions.length}</span>}
            {slots.partEnd?.(screen, p)}
          </>
        );
        return (
          <li key={p.id} className="relative pl-4">
            <span aria-hidden="true" className="absolute left-0 top-[22px] h-0.5 w-3 bg-line" />
            {hasKids || actions.length > 0 ? (
              <details className="group/part">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2">
                  {row}
                  <span aria-hidden="true" className="shrink-0 text-muted transition-transform group-open/part:rotate-90">
                    ›
                  </span>
                </summary>
                {actions.length > 0 && (
                  <ul className="mb-1 ml-[6px] border-l border-dashed border-line">
                    {actions.map((a) => (
                      <li key={a.id} className="relative flex min-h-[40px] items-center gap-2 pl-4 text-[14px]">
                        <span aria-hidden="true" className="absolute left-0 top-1/2 h-px w-3 bg-line" />
                        <span className="min-w-0 flex-1 truncate">{a.label}</span>
                        {a.admin && <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">관리</span>}
                        {a.sub && <span className="shrink-0 text-[12px] text-muted">{a.sub}</span>}
                        {slots.actionEnd?.(screen, p, a)}
                      </li>
                    ))}
                  </ul>
                )}
                <Branch screen={screen} parent={p.id} slots={slots} />
              </details>
            ) : (
              <div className="flex min-h-[44px] items-center gap-2">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Thumb({ screen, onImage }: { screen: TreeScreen; onImage?: (s: TreeScreen) => void }) {
  const box = "block h-12 w-[27px] shrink-0 overflow-hidden rounded-md border border-line bg-surface";
  const img = screen.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- 정적 내보내기·외부 원본이라 next/image를 쓰지 않는다
    <img src={screen.image} alt="" className="h-full w-full object-cover object-top" />
  ) : null;
  if (!onImage) return <span className={box}>{img}</span>;
  return (
    <button
      aria-label={`${screen.label} 데모로 열기`}
      className={box}
      onClick={(e) => {
        e.preventDefault();
        onImage(screen);
      }}
    >
      {img}
    </button>
  );
}
