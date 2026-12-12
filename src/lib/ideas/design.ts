/**
 * 캔버스 디자인 — 디자이너가 그리는 화면. 재료가 처음부터 코드와 1:1로 묶여 있다.
 *
 *   노드 = 틀(frame, 자동 정렬 = flex) · 글 · 버튼 · 입력칸 · 그림 · 구분선
 *   값은 토큰만: 색(night·surface·line·ink·muted·marigold) · 글자 크기 · 간격 · 둥글기 — 화면 코드(Tailwind 토큰)와 같은 이름.
 *   그린 것은 그대로 코드가 된다(designToJsx). 자유 도형·일러스트는 그림(image)으로 넣고,
 *   움직이는 기능이 필요하면 "에이전트에게"로 넘겨 직접 코드 블록으로 만든다.
 *
 * 공간 블록 kind "design"의 design 값(lib/ideas/space.ts). 앱·서버 공용(순수 함수).
 */

export const COLORS = ["night", "surface", "line", "ink", "muted", "marigold"] as const;
export type ColorToken = (typeof COLORS)[number];
export const COLOR_LABEL: Record<ColorToken, string> = { night: "바탕", surface: "칸", line: "선", ink: "글자", muted: "흐림", marigold: "강조" };

export const SPACES = [0, 4, 8, 12, 16, 24, 32, 48] as const;
export type SpaceToken = (typeof SPACES)[number];
/** px → Tailwind 간격 단위. */
const TW_SPACE: Record<SpaceToken, string> = { 0: "0", 4: "1", 8: "2", 12: "3", 16: "4", 24: "6", 32: "8", 48: "12" };

export const RADII = [0, 8, 12, 16, 24, 999] as const;
export type RadiusToken = (typeof RADII)[number];
const TW_RADIUS: Record<RadiusToken, string> = { 0: "rounded-none", 8: "rounded-lg", 12: "rounded-xl", 16: "rounded-2xl", 24: "rounded-3xl", 999: "rounded-full" };

export const TEXT_SIZES = [12, 13, 15, 17, 20, 24, 32] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

export const NODE_TYPES = ["frame", "text", "button", "input", "image", "divider"] as const;
export type NodeType = (typeof NODE_TYPES)[number];
export const NODE_LABEL: Record<NodeType, string> = { frame: "틀", text: "글", button: "버튼", input: "입력칸", image: "그림", divider: "구분선" };

export type Align = "start" | "center" | "end" | "stretch";
export type Justify = "start" | "center" | "end" | "between";
export type Anim = "none" | "fade" | "rise";

export type DesignNode = {
  id: string;
  type: NodeType;
  anim: Anim;
  // 틀(자동 정렬)
  dir?: "row" | "col";
  gap?: SpaceToken;
  pad?: SpaceToken;
  align?: Align;
  justify?: Justify;
  wrap?: boolean;
  fill?: ColorToken | "none";
  border?: ColorToken | "none";
  radius?: RadiusToken;
  /** 부모 안에서: 남은 자리를 채움 · 내용만큼. */
  grow?: boolean;
  children?: DesignNode[];
  // 글
  text?: string;
  size?: TextSize;
  bold?: boolean;
  color?: ColorToken;
  talign?: "start" | "center" | "end";
  // 버튼
  label?: string;
  variant?: "primary" | "quiet";
  // 입력칸
  placeholder?: string;
  // 그림(data URL)
  src?: string;
  h?: number;
  fit?: "cover" | "contain";
};

export const DESIGN_LIMITS = { nodes: 200, depth: 8, text: 500, image: 120_000, images: 3 } as const;

type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

const pick = <T>(list: readonly T[], value: unknown, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const ID_RE = /^[a-z0-9-]{1,24}$/;

/** 노드를 처음 넣을 때의 모양. */
export function newNode(type: NodeType, id: string): DesignNode {
  switch (type) {
    case "frame":
      return { id, type, anim: "none", dir: "col", gap: 12, pad: 16, align: "stretch", justify: "start", wrap: false, fill: "surface", border: "line", radius: 16, grow: false, children: [] };
    case "text":
      return { id, type, anim: "none", text: "제목", size: 17, bold: true, color: "ink", talign: "start" };
    case "button":
      return { id, type, anim: "none", label: "버튼", variant: "primary", grow: false };
    case "input":
      return { id, type, anim: "none", placeholder: "", grow: true };
    case "image":
      return { id, type, anim: "none", src: "", h: 160, fit: "cover", radius: 12 };
    case "divider":
      return { id, type, anim: "none", color: "line" };
  }
}

/** 빈 캔버스: 세로 틀 하나에 제목·버튼. */
export function starterDesign(rand: () => string): DesignNode {
  const root = newNode("frame", `n-${rand()}`.slice(0, 24));
  root.children = [newNode("text", `n-${rand()}`.slice(0, 24)), { ...newNode("button", `n-${rand()}`.slice(0, 24)), label: "시작" }];
  return root;
}

/** 앱·AI가 보낸 디자인 트리 검사 — 토큰 밖 값은 기본값으로, 개수·깊이·그림 크기는 넘으면 거절. */
export function cleanDesign(input: unknown, rand: () => string): Clean<DesignNode> {
  let count = 0;
  let images = 0;
  const seen = new Set<string>();
  function walk(raw: unknown, depth: number): DesignNode | string {
    if (!raw || typeof raw !== "object") return "BAD_DESIGN";
    if (++count > DESIGN_LIMITS.nodes) return "DESIGN_TOO_BIG";
    if (depth > DESIGN_LIMITS.depth) return "DESIGN_TOO_DEEP";
    const r = raw as Record<string, unknown>;
    const type = r.type as NodeType;
    if (!NODE_TYPES.includes(type)) return "BAD_DESIGN";
    let id = typeof r.id === "string" && ID_RE.test(r.id) ? r.id : `n-${rand()}`.slice(0, 24);
    if (seen.has(id)) id = `n-${rand()}`.slice(0, 24);
    seen.add(id);
    const base = newNode(type, id);
    const node: DesignNode = { ...base, anim: pick(["none", "fade", "rise"] as const, r.anim, "none") };
    if (type === "frame") {
      Object.assign(node, {
        dir: pick(["row", "col"] as const, r.dir, base.dir!),
        gap: pick(SPACES, r.gap, base.gap!),
        pad: pick(SPACES, r.pad, base.pad!),
        align: pick(["start", "center", "end", "stretch"] as const, r.align, base.align!),
        justify: pick(["start", "center", "end", "between"] as const, r.justify, base.justify!),
        wrap: r.wrap === true,
        fill: pick([...COLORS, "none"] as const, r.fill, base.fill!),
        border: pick([...COLORS, "none"] as const, r.border, base.border!),
        radius: pick(RADII, r.radius, base.radius!),
        grow: r.grow === true,
      });
      const children: DesignNode[] = [];
      for (const child of Array.isArray(r.children) ? r.children : []) {
        const done = walk(child, depth + 1);
        if (typeof done === "string") return done;
        children.push(done);
      }
      node.children = children;
    }
    if (type === "text") {
      Object.assign(node, {
        text: str(r.text, DESIGN_LIMITS.text),
        size: pick(TEXT_SIZES, r.size, 15),
        bold: r.bold === true,
        color: pick(COLORS, r.color, "ink"),
        talign: pick(["start", "center", "end"] as const, r.talign, "start"),
      });
    }
    if (type === "button") Object.assign(node, { label: str(r.label, 40) || "버튼", variant: pick(["primary", "quiet"] as const, r.variant, "primary"), grow: r.grow === true });
    if (type === "input") Object.assign(node, { placeholder: str(r.placeholder, 60), grow: r.grow !== false });
    if (type === "image") {
      const src = typeof r.src === "string" ? r.src : "";
      if (src && !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(src)) return "BAD_IMAGE";
      if (src.length > DESIGN_LIMITS.image) return "PHOTO_TOO_BIG";
      if (src && ++images > DESIGN_LIMITS.images) return "DESIGN_TOO_BIG";
      const h = Math.round(Number(r.h));
      Object.assign(node, { src, h: Number.isFinite(h) ? Math.min(600, Math.max(40, h)) : 160, fit: pick(["cover", "contain"] as const, r.fit, "cover"), radius: pick(RADII, r.radius, 12) });
    }
    if (type === "divider") node.color = pick(COLORS, r.color, "line");
    return node;
  }
  const done = walk(input, 0);
  if (typeof done === "string") return { ok: false, error: done };
  if (done.type !== "frame") return { ok: false, error: "BAD_DESIGN" };
  return { ok: true, value: done };
}

// ── 트리 고치기(편집기) ──

export function findNode(root: DesignNode, id: string): DesignNode | null {
  if (root.id === id) return root;
  for (const c of root.children ?? []) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return null;
}

export function parentOf(root: DesignNode, id: string): DesignNode | null {
  for (const c of root.children ?? []) {
    if (c.id === id) return root;
    const found = parentOf(c, id);
    if (found) return found;
  }
  return null;
}

/** 노드 하나를 바꾼 새 트리. */
export function updateNode(root: DesignNode, id: string, change: (n: DesignNode) => DesignNode): DesignNode {
  if (root.id === id) return change(root);
  if (!root.children) return root;
  return { ...root, children: root.children.map((c) => updateNode(c, id, change)) };
}

export function removeNode(root: DesignNode, id: string): DesignNode {
  if (!root.children) return root;
  return { ...root, children: root.children.filter((c) => c.id !== id).map((c) => removeNode(c, id)) };
}

/** 고른 노드가 틀이면 그 안 끝에, 아니면 그 노드 바로 뒤에 넣는다. */
export function insertNode(root: DesignNode, selected: string | null, node: DesignNode): DesignNode {
  const target = selected ? findNode(root, selected) : null;
  if (!target || target.type === "frame") {
    const into = target?.id ?? root.id;
    return updateNode(root, into, (f) => ({ ...f, children: [...(f.children ?? []), node] }));
  }
  const parent = parentOf(root, target.id)!;
  return updateNode(root, parent.id, (f) => {
    const list = [...(f.children ?? [])];
    list.splice(list.findIndex((c) => c.id === target.id) + 1, 0, node);
    return { ...f, children: list };
  });
}

export function moveNode(root: DesignNode, id: string, by: -1 | 1): DesignNode {
  const parent = parentOf(root, id);
  if (!parent) return root;
  return updateNode(root, parent.id, (f) => {
    const list = [...(f.children ?? [])];
    const i = list.findIndex((c) => c.id === id);
    const j = i + by;
    if (j < 0 || j >= list.length) return f;
    [list[i], list[j]] = [list[j], list[i]];
    return { ...f, children: list };
  });
}

/** 고른 노드를 새 틀로 감싼다(자동 정렬 묶기). */
export function wrapInFrame(root: DesignNode, id: string, frameId: string): DesignNode {
  const parent = parentOf(root, id);
  const target = findNode(root, id);
  if (!parent || !target) return root;
  const frame = { ...newNode("frame", frameId), dir: "row" as const, fill: "none" as const, border: "none" as const, pad: 0 as const, children: [target] };
  return updateNode(root, parent.id, (f) => ({ ...f, children: (f.children ?? []).map((c) => (c.id === id ? frame : c)) }));
}

export function countNodes(root: DesignNode): number {
  return 1 + (root.children ?? []).reduce((n, c) => n + countNodes(c), 0);
}

// ── 코드로(1:1) ──

const TW_ALIGN: Record<Align, string> = { start: "items-start", center: "items-center", end: "items-end", stretch: "items-stretch" };
const TW_JUSTIFY: Record<Justify, string> = { start: "justify-start", center: "justify-center", end: "justify-end", between: "justify-between" };
const TW_TALIGN = { start: "text-left", center: "text-center", end: "text-right" } as const;
const esc = (s: string) => s.replace(/[{}<>]/g, (c) => `{"${c}"}`);

/** 디자인 → React + Tailwind(앱 토큰) JSX. 그린 것과 같은 모양이 코드로 나온다. */
export function designToJsx(node: DesignNode, indent = 0): string {
  const pad = "  ".repeat(indent);
  const anim = node.anim === "fade" ? " animate-[fade_0.3s_ease-out]" : node.anim === "rise" ? " animate-[rise_0.3s_ease-out]" : "";
  const grow = node.grow ? " flex-1" : "";
  switch (node.type) {
    case "frame": {
      const cls = [
        "flex",
        node.dir === "row" ? "flex-row" : "flex-col",
        `gap-${TW_SPACE[node.gap ?? 0]}`,
        `p-${TW_SPACE[node.pad ?? 0]}`,
        TW_ALIGN[node.align ?? "stretch"],
        TW_JUSTIFY[node.justify ?? "start"],
        node.wrap ? "flex-wrap" : "",
        node.fill && node.fill !== "none" ? `bg-${node.fill}` : "",
        node.border && node.border !== "none" ? `border border-${node.border}` : "",
        TW_RADIUS[node.radius ?? 0],
      ]
        .filter(Boolean)
        .join(" ");
      const kids = (node.children ?? []).map((c) => designToJsx(c, indent + 1)).join("\n");
      return kids ? `${pad}<div className="${cls}${grow}${anim}">\n${kids}\n${pad}</div>` : `${pad}<div className="${cls}${grow}${anim}" />`;
    }
    case "text":
      return `${pad}<p className="text-[${node.size}px] text-${node.color}${node.bold ? " font-semibold" : ""} ${TW_TALIGN[node.talign ?? "start"]}${anim}">${esc(node.text ?? "")}</p>`;
    case "button":
      return `${pad}<Button tone="${node.variant}" className="h-11 px-5${grow}${anim}">${esc(node.label ?? "")}</Button>`;
    case "input":
      return `${pad}<input className={\`\${inputClass}${grow}\`}${node.placeholder ? ` placeholder="${node.placeholder.replace(/"/g, "&quot;")}"` : ""} />`;
    case "image":
      return `${pad}<img alt="" src="…" className="w-full object-${node.fit} ${TW_RADIUS[node.radius ?? 0]}${anim}" style={{ height: ${node.h} }} />`;
    case "divider":
      return `${pad}<hr className="border-${node.color}" />`;
  }
}
