"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import {
  COLORS,
  COLOR_LABEL,
  DESIGN_LIMITS,
  NODE_LABEL,
  NODE_TYPES,
  RADII,
  SPACES,
  TEXT_SIZES,
  designToJsx,
  findNode,
  insertNode,
  moveNode,
  newNode,
  parentOf,
  removeNode,
  updateNode,
  wrapInFrame,
  type ColorToken,
  type DesignNode,
} from "@/lib/ideas/design";
import { Button, ErrorLine, inputClass } from "../../ui";
import { useWide } from "@/lib/wide";

/**
 * 캔버스(디자이너용) — 재료는 앱의 실제 컴포넌트(Button·입력칸)와 토큰(색·글자·간격·둥글기)만.
 * 그린 것은 designToJsx로 그대로 코드가 되고(코드 보기), 움직임이 필요한 부분은 "에이전트에게"로 넘긴다.
 * DesignView = 보이기(공간 블록·편집 캔버스 공용), DesignEditor = 그리는 화면(전체 화면 층).
 */

const v = (c: ColorToken | "none" | undefined) => (c && c !== "none" ? `var(--${c})` : "transparent");
const ALIGN = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;
const JUSTIFY = { start: "flex-start", center: "center", end: "flex-end", between: "space-between" } as const;
const rid = () => Math.random().toString(36).slice(2, 10);

type Pick = { selected: string | null; onPick: (id: string) => void } | null;

export function DesignView({ node, pick = null }: { node: DesignNode; pick?: Pick }) {
  const chosen = pick?.selected === node.id;
  const editStyle: CSSProperties = pick ? { outline: chosen ? "2px solid var(--marigold)" : "1px dashed transparent", outlineOffset: 2, cursor: "pointer" } : {};
  const anim: CSSProperties = node.anim === "none" ? {} : { animation: `${node.anim === "fade" ? "design-fade" : "design-rise"} 0.35s ease-out both` };
  const grow: CSSProperties = node.grow ? { flex: "1 1 0%", minWidth: 0 } : {};
  const onClick = pick
    ? (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        pick.onPick(node.id);
      }
    : undefined;
  const common = { "data-node": node.id, onClick, style: { ...editStyle, ...anim, ...grow } };

  switch (node.type) {
    case "frame":
      return (
        <div
          {...common}
          style={{
            display: "flex",
            flexDirection: node.dir === "row" ? "row" : "column",
            gap: node.gap,
            padding: node.pad,
            alignItems: ALIGN[node.align ?? "stretch"],
            justifyContent: JUSTIFY[node.justify ?? "start"],
            flexWrap: node.wrap ? "wrap" : "nowrap",
            background: v(node.fill),
            border: node.border && node.border !== "none" ? `1px solid ${v(node.border)}` : undefined,
            borderRadius: node.radius,
            minHeight: pick && (node.children ?? []).length === 0 ? 48 : undefined,
            ...common.style,
          }}
        >
          {(node.children ?? []).map((c) => (
            <DesignView key={c.id} node={c} pick={pick} />
          ))}
        </div>
      );
    case "text":
      return (
        <p
          {...common}
          style={{
            margin: 0,
            fontSize: node.size,
            fontWeight: node.bold ? 600 : 400,
            color: v(node.color),
            textAlign: node.talign === "end" ? "right" : (node.talign ?? "left"),
            whiteSpace: "pre-wrap",
            ...common.style,
          }}
        >
          {node.text}
        </p>
      );
    case "button":
      return (
        <Button {...common} tone={node.variant === "quiet" ? "quiet" : "primary"} className="h-11 shrink-0 whitespace-nowrap px-5 transition active:scale-[0.97]" type="button">
          {node.label}
        </Button>
      );
    case "input":
      return <input {...common} style={{ minWidth: 0, ...common.style }} className={inputClass} placeholder={node.placeholder} readOnly={Boolean(pick)} aria-label={node.placeholder || "입력"} />;
    case "image":
      return node.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...common} alt="" src={node.src} style={{ width: "100%", height: node.h, objectFit: node.fit, borderRadius: node.radius, display: "block", ...common.style }} />
      ) : (
        <div
          {...common}
          style={{
            height: node.h,
            borderRadius: node.radius,
            border: "1px dashed var(--line)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--muted)",
            fontSize: 13,
            ...common.style,
          }}
        >
          그림
        </div>
      );
    case "divider":
      // 세로 틀에서는 가로줄, 가로 틀에서는 세로줄(늘이기 + 1px).
      return (
        <hr {...common} style={{ border: 0, background: v(node.color), margin: 0, alignSelf: "stretch", width: "auto", height: "auto", minWidth: 1, minHeight: 1, flex: "0 0 1px", ...common.style }} />
      );
  }
}

// ── 편집기 ──

function Seg<T extends string | number>({ value, options, onPick }: { value: T | undefined; options: readonly { v: T; label: ReactNode }[]; onPick: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          aria-pressed={value === o.v}
          className={`min-w-9 rounded-lg border px-2 py-1 text-[12px] ${value === o.v ? "border-marigold text-marigold" : "border-line text-ink"}`}
          onClick={() => onPick(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[12px] text-muted">{label}</p>
      {children}
    </div>
  );
}

const swatch = (c: ColorToken | "none") => ({
  v: c,
  label: (
    <span className="flex items-center gap-1">
      <span className="inline-block h-3 w-3 rounded-full border border-line" style={{ background: v(c) }} />
      {c === "none" ? "없음" : COLOR_LABEL[c]}
    </span>
  ),
});
const COLOR_OPTS = COLORS.map((c) => swatch(c) as { v: ColorToken; label: ReactNode });
const FILL_OPTS = [swatch("none"), ...COLORS.map(swatch)];

/** 그림 파일 → 긴 변 800px JPEG(투명하면 PNG), 한도 안으로 줄인다. */
async function imageData(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const side of [800, 600, 400, 300]) {
      const scale = Math.min(1, side / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const out = canvas.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", 0.8);
      if (out.length <= DESIGN_LIMITS.image) return out;
    }
    throw new Error("PHOTO_TOO_BIG");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Inspector({ node, patch }: { node: DesignNode; patch: (c: Partial<DesignNode>) => void }) {
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="space-y-3">
      <p className="text-[14px] font-semibold">{NODE_LABEL[node.type]}</p>
      {node.type === "frame" && (
        <>
          <Row label="방향">
            <Seg
              value={node.dir}
              options={[
                { v: "col", label: "세로 ↓" },
                { v: "row", label: "가로 →" },
              ]}
              onPick={(dir) => patch({ dir })}
            />
          </Row>
          <Row label="사이 간격">
            <Seg value={node.gap} options={SPACES.map((s) => ({ v: s, label: s }))} onPick={(gap) => patch({ gap })} />
          </Row>
          <Row label="안쪽 여백">
            <Seg value={node.pad} options={SPACES.map((s) => ({ v: s, label: s }))} onPick={(pad) => patch({ pad })} />
          </Row>
          <Row label="정렬(가로지르는 쪽)">
            <Seg
              value={node.align}
              options={[
                { v: "start", label: "앞" },
                { v: "center", label: "가운데" },
                { v: "end", label: "끝" },
                { v: "stretch", label: "늘이기" },
              ]}
              onPick={(align) => patch({ align })}
            />
          </Row>
          <Row label="배치(따라가는 쪽)">
            <Seg
              value={node.justify}
              options={[
                { v: "start", label: "앞" },
                { v: "center", label: "가운데" },
                { v: "end", label: "끝" },
                { v: "between", label: "양끝" },
              ]}
              onPick={(justify) => patch({ justify })}
            />
          </Row>
          <Row label="줄 넘김">
            <Seg
              value={node.wrap ? "y" : "n"}
              options={[
                { v: "n", label: "안 함" },
                { v: "y", label: "넘김" },
              ]}
              onPick={(w) => patch({ wrap: w === "y" })}
            />
          </Row>
          <Row label="배경">
            <Seg value={node.fill} options={FILL_OPTS} onPick={(fill) => patch({ fill })} />
          </Row>
          <Row label="테두리">
            <Seg value={node.border} options={FILL_OPTS} onPick={(border) => patch({ border })} />
          </Row>
          <Row label="둥글기">
            <Seg value={node.radius} options={RADII.map((r) => ({ v: r, label: r === 999 ? "원" : r }))} onPick={(radius) => patch({ radius })} />
          </Row>
        </>
      )}
      {node.type === "text" && (
        <>
          <textarea className={`${inputClass} h-20 w-full resize-none py-2`} aria-label="글" value={node.text ?? ""} onChange={(e) => patch({ text: e.target.value })} />
          <Row label="크기">
            <Seg value={node.size} options={TEXT_SIZES.map((s) => ({ v: s, label: s }))} onPick={(size) => patch({ size })} />
          </Row>
          <Row label="굵기">
            <Seg
              value={node.bold ? "b" : "n"}
              options={[
                { v: "n", label: "보통" },
                { v: "b", label: "굵게" },
              ]}
              onPick={(b) => patch({ bold: b === "b" })}
            />
          </Row>
          <Row label="색">
            <Seg value={node.color} options={COLOR_OPTS} onPick={(color) => patch({ color })} />
          </Row>
          <Row label="맞춤">
            <Seg
              value={node.talign}
              options={[
                { v: "start", label: "왼쪽" },
                { v: "center", label: "가운데" },
                { v: "end", label: "오른쪽" },
              ]}
              onPick={(talign) => patch({ talign })}
            />
          </Row>
        </>
      )}
      {node.type === "button" && (
        <>
          <input className={`${inputClass} h-10 w-full`} aria-label="버튼 이름" value={node.label ?? ""} onChange={(e) => patch({ label: e.target.value })} />
          <Row label="모양">
            <Seg
              value={node.variant}
              options={[
                { v: "primary", label: "주 버튼" },
                { v: "quiet", label: "보조" },
              ]}
              onPick={(variant) => patch({ variant })}
            />
          </Row>
        </>
      )}
      {node.type === "input" && <input className={`${inputClass} h-10 w-full`} aria-label="안 글" value={node.placeholder ?? ""} onChange={(e) => patch({ placeholder: e.target.value })} />}
      {node.type === "image" && (
        <>
          <label className="block cursor-pointer rounded-xl border border-dashed border-line px-3 py-3 text-center text-[13px]">
            그림 고르기
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  patch({ src: await imageData(file) });
                  setError(null);
                } catch (caught) {
                  setError(caught);
                }
              }}
            />
          </label>
          <Row label="높이">
            <Seg value={node.h} options={[80, 120, 160, 240, 320, 480].map((h) => ({ v: h, label: h }))} onPick={(h) => patch({ h })} />
          </Row>
          <Row label="채우기">
            <Seg
              value={node.fit}
              options={[
                { v: "cover", label: "꽉" },
                { v: "contain", label: "다 보이게" },
              ]}
              onPick={(fit) => patch({ fit })}
            />
          </Row>
          <Row label="둥글기">
            <Seg value={node.radius} options={RADII.map((r) => ({ v: r, label: r === 999 ? "원" : r }))} onPick={(radius) => patch({ radius })} />
          </Row>
          <ErrorLine error={error} />
        </>
      )}
      {node.type === "divider" && (
        <Row label="색">
          <Seg value={node.color} options={COLOR_OPTS} onPick={(color) => patch({ color })} />
        </Row>
      )}
      {node.type !== "divider" && node.type !== "text" && (
        <Row label="부모 안에서">
          <Seg
            value={node.grow ? "y" : "n"}
            options={[
              { v: "n", label: "내용만큼" },
              { v: "y", label: "남은 자리 채움" },
            ]}
            onPick={(g) => patch({ grow: g === "y" })}
          />
        </Row>
      )}
      <Row label="나타날 때">
        <Seg
          value={node.anim}
          options={[
            { v: "none", label: "없음" },
            { v: "fade", label: "스르르" },
            { v: "rise", label: "올라오기" },
          ]}
          onPick={(anim) => patch({ anim })}
        />
      </Row>
    </div>
  );
}

function Layers({ node, selected, onPick, depth = 0 }: { node: DesignNode; selected: string | null; onPick: (id: string) => void; depth?: number }) {
  const name = node.type === "text" ? node.text?.slice(0, 16) || "글" : node.type === "button" ? node.label : NODE_LABEL[node.type];
  return (
    <>
      <li>
        <button
          className={`w-full truncate rounded-md py-1 pr-2 text-left text-[13px] ${selected === node.id ? "bg-surface text-marigold" : "text-ink"}`}
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => onPick(node.id)}
        >
          <span className="text-muted">{node.type === "frame" ? (node.dir === "row" ? "⇢ " : "⇣ ") : "· "}</span>
          {name}
        </button>
      </li>
      {(node.children ?? []).map((c) => (
        <Layers key={c.id} node={c} selected={selected} onPick={onPick} depth={depth + 1} />
      ))}
    </>
  );
}

export function DesignEditor({
  title,
  initial,
  busy,
  error,
  aiReady,
  onClose,
  onSave,
  onAgent,
}: {
  title: string;
  initial: DesignNode;
  busy: boolean;
  error: unknown;
  aiReady: boolean;
  onClose: () => void;
  onSave: (design: DesignNode) => void;
  onAgent: (design: DesignNode, prompt: string) => void;
}) {
  const wide = useWide();
  const [root, setRoot] = useState(initial);
  const [selected, setSelected] = useState<string | null>(initial.id);
  const [frameW, setFrameW] = useState<"phone" | "wide">("phone");
  const [panel, setPanel] = useState<"add" | "layers" | "props" | "code" | "agent">("add");
  const [ask, setAsk] = useState("이 디자인대로 동작하게 만들어줘");
  const node = selected ? findNode(root, selected) : null;
  const isRoot = node?.id === root.id;

  const add = (type: (typeof NODE_TYPES)[number]) => {
    const id = `n-${rid()}`;
    setRoot((r) => insertNode(r, selected, newNode(type, id)));
    setSelected(id);
  };
  const patch = (c: Partial<DesignNode>) => node && setRoot((r) => updateNode(r, node.id, (n) => ({ ...n, ...c })));

  const palette = (
    <div className="grid grid-cols-3 gap-2">
      {NODE_TYPES.map((t) => (
        <button key={t} className="rounded-xl border border-line px-2 py-3 text-[13px]" onClick={() => add(t)}>
          {NODE_LABEL[t]}
        </button>
      ))}
    </div>
  );
  const actions = node && !isRoot && (
    <div className="flex flex-wrap gap-1.5">
      {[
        ["↑", () => setRoot((r) => moveNode(r, node.id, -1))],
        ["↓", () => setRoot((r) => moveNode(r, node.id, 1))],
        ["틀로 감싸기", () => setRoot((r) => wrapInFrame(r, node.id, `n-${rid()}`))],
        ["위 틀", () => setSelected(parentOf(root, node.id)?.id ?? null)],
      ].map(([label, run]) => (
        <button key={label as string} className="rounded-lg border border-line px-2.5 py-1 text-[12px]" onClick={run as () => void}>
          {label as string}
        </button>
      ))}
      <button
        className="rounded-lg border border-rose/60 px-2.5 py-1 text-[12px] text-rose"
        onClick={() => {
          setSelected(parentOf(root, node.id)?.id ?? root.id);
          setRoot((r) => removeNode(r, node.id));
        }}
      >
        빼기
      </button>
    </div>
  );
  const props = node ? (
    <div className="space-y-3">
      {actions}
      <Inspector key={node.id} node={node} patch={patch} />
    </div>
  ) : null;
  const code = <pre className="max-h-[60vh] overflow-auto whitespace-pre rounded-xl border border-line bg-night p-3 text-[11px] leading-snug">{designToJsx(root)}</pre>;
  const agent = (
    <div className="space-y-2">
      <textarea className={`${inputClass} h-24 w-full resize-none py-2`} aria-label="에이전트에게" value={ask} onChange={(e) => setAsk(e.target.value)} />
      {!aiReady && <p className="text-[12px] text-muted">AI 꺼짐</p>}
      <Button className="h-11 w-full" disabled={busy || !aiReady || !ask.trim()} onClick={() => onAgent(root, ask.trim())}>
        {busy ? "만드는 중…" : "에이전트에게 넘기기"}
      </Button>
    </div>
  );

  const canvas = (
    <div className="min-h-0 flex-1 overflow-auto bg-surface/40 p-6" onClick={() => setSelected(root.id)}>
      <div className="mx-auto" style={{ maxWidth: frameW === "phone" ? 390 : 960 }}>
        <DesignView node={root} pick={{ selected, onPick: (id) => (setSelected(id), !wide && setPanel("props")) }} />
      </div>
    </div>
  );

  const tabs = [
    ["add", "재료"],
    ["layers", "층"],
    ["props", "속성"],
    ["code", "코드"],
    ["agent", "에이전트"],
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-night">
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-4 pb-3 pt-[max(env(safe-area-inset-top),12px)]">
        <button aria-label="닫기" className="text-[20px]" onClick={onClose}>
          ✕
        </button>
        <h2 className="min-w-0 flex-1 truncate font-serif text-[18px]">{title}</h2>
        <div className="flex gap-1">
          {(["phone", "wide"] as const).map((w) => (
            <button
              key={w}
              aria-pressed={frameW === w}
              className={`rounded-lg border px-2.5 py-1 text-[12px] ${frameW === w ? "border-marigold text-marigold" : "border-line"}`}
              onClick={() => setFrameW(w)}
            >
              {w === "phone" ? "폰" : "넓게"}
            </button>
          ))}
        </div>
        <Button className="h-9 px-4 text-[13px]" disabled={busy} onClick={() => onSave(root)}>
          저장
        </Button>
      </header>
      <div className="px-4">
        <ErrorLine error={error} />
      </div>
      {wide ? (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[260px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-line p-4">
            {palette}
            <ul className="space-y-0.5">
              <Layers node={root} selected={selected} onPick={setSelected} />
            </ul>
          </aside>
          {canvas}
          <aside className="w-[320px] shrink-0 space-y-4 overflow-y-auto border-l border-line p-4">
            <div className="flex gap-1">
              {(["props", "code", "agent"] as const).map((p) => (
                <button
                  key={p}
                  aria-pressed={panel === p || (p === "props" && (panel === "add" || panel === "layers"))}
                  className={`rounded-full border px-3 py-1 text-[13px] ${panel === p || (p === "props" && (panel === "add" || panel === "layers")) ? "border-marigold text-marigold" : "border-line"}`}
                  onClick={() => setPanel(p)}
                >
                  {tabs.find((t) => t[0] === p)![1]}
                </button>
              ))}
            </div>
            {panel === "code" ? code : panel === "agent" ? agent : props}
          </aside>
        </div>
      ) : (
        <>
          {canvas}
          <div className="h-[42dvh] shrink-0 overflow-y-auto border-t border-line px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
            <nav className="sticky top-0 flex gap-1 bg-night py-2">
              {tabs.map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={panel === id}
                  className={`rounded-full border px-3 py-1 text-[13px] ${panel === id ? "border-marigold text-marigold" : "border-line"}`}
                  onClick={() => setPanel(id)}
                >
                  {label}
                </button>
              ))}
            </nav>
            {panel === "add" && palette}
            {panel === "layers" && (
              <ul className="space-y-0.5">
                <Layers node={root} selected={selected} onPick={(id) => (setSelected(id), setPanel("props"))} />
              </ul>
            )}
            {panel === "props" && props}
            {panel === "code" && code}
            {panel === "agent" && agent}
          </div>
        </>
      )}
    </div>
  );
}
