"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { findSection, helpPath, parseHelp, type HelpBlock, type HelpInline } from "@/lib/help/markdown";
import { Icon, Sheet } from "./ui";

/**
 * 도움말 — 화면 머리 오른쪽 "?"를 누르면 그 화면의 설명(public/help/<화면 id>.md)을 시트로 연다.
 * 글은 코드가 아니라 마크다운 파일이라 고쳐서 올리면 바로 바뀐다(docs/HELP.md).
 * 파일이 없는 화면은 버튼도 안 보인다. section = 지금 보는 칸 이름(예: "할 일") — 그 칸 제목부터 보인다.
 */

// 한 번 읽은 글은 앱을 쓰는 동안 다시 받지 않는다(없음 = null).
const cache = new Map<string, Promise<HelpBlock[] | null>>();
function loadHelp(screen: string): Promise<HelpBlock[] | null> {
  let hit = cache.get(screen);
  if (!hit) {
    hit = fetch(helpPath(screen))
      .then((r) => (r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? r.text() : null))
      .then((text) => (text ? parseHelp(text) : null))
      .catch(() => null);
    cache.set(screen, hit);
  }
  return hit;
}

export function HelpButton({ screen, section }: { screen: string; section?: string | null }) {
  const [blocks, setBlocks] = useState<{ screen: string; blocks: HelpBlock[] | null } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadHelp(screen).then((b) => alive && setBlocks({ screen, blocks: b }));
    return () => {
      alive = false;
    };
  }, [screen]);
  const current = blocks?.screen === screen ? blocks.blocks : null;
  if (!current) return null;
  return (
    <>
      <button aria-label="도움말" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-[14px] font-semibold text-muted" onClick={() => setOpen(true)}>
        ?
      </button>
      {open && <HelpSheet blocks={current} section={section} onClose={() => setOpen(false)} />}
    </>
  );
}

function Inline({ parts }: { parts: HelpInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.bold ? (
          <strong key={i} className="font-semibold text-ink">
            {p.text}
          </strong>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

function HelpSheet({ blocks, section, onClose }: { blocks: HelpBlock[]; section?: string | null; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const target = findSection(blocks, section);
  useEffect(() => {
    if (!target || !box.current) return;
    const el = box.current.querySelector<HTMLElement>(`[data-help="${CSS.escape(target)}"]`);
    // box가 relative라 offsetTop은 box 안에서의 위치.
    if (el) box.current.scrollTop = el.offsetTop;
  }, [target]);
  const title = blocks.find((b) => b.kind === "title");
  return (
    <Sheet open onClose={onClose}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-serif text-[22px]">{title?.kind === "title" ? title.text : "도움말"}</h2>
        <button aria-label="닫기" className="text-muted" onClick={onClose}>
          <Icon.close className="h-6 w-6" />
        </button>
      </div>
      <div ref={box} className="relative max-h-[70dvh] space-y-3 overflow-y-auto pb-4 text-[15px] leading-relaxed text-muted">
        {blocks.map((b, i) => {
          if (b.kind === "title") return null;
          if (b.kind === "heading")
            return (
              <h3
                key={i}
                data-help={b.id}
                className={`${b.level === 2 ? "pt-3 text-[17px]" : "pt-1 text-[15px]"} font-semibold ${b.id === target ? "text-marigold" : "text-ink"}`}
              >
                {b.text}
              </h3>
            );
          if (b.kind === "list")
            return (
              <ul key={i} className="list-disc space-y-1 pl-5">
                {b.items.map((item, j) => (
                  <li key={j}>
                    <Inline parts={item} />
                  </li>
                ))}
              </ul>
            );
          return (
            <p key={i}>
              <Inline parts={b.parts} />
            </p>
          );
        })}
      </div>
    </Sheet>
  );
}
