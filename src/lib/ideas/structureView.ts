/**
 * 구조도 화면 계산 — 순수 함수만. components/ideas/structure/*가 쓴다.
 *
 * 화면 구조도: 앱 지도(화면) → 화면 → 구역 → 요소(동작). 화면 이름은 탭 이름.
 * 기능 구조도: 층 0 앱 · 층 1 화면이 있는 기능(모듈) · 층 2 함께 쓰는 기능(화면 없는 모듈 + 공용: 알림·결제·계정·신고·차단). 기능 이름은 모듈 이름.
 * 전체: 화면 → 기능 → 함께 쓰는 기능을 세 줄로 잇는 그래프.
 */
import type { StructureFeatureView, StructureScreenView } from "./room";

export type MapNode = { id: string; name: string; sub: string; x: number; y: number; w: number; h: number; layer: 0 | 1 | 2; featureId: string | null };
export type MapEdge = { from: string; to: string; kind: "tree" | "link"; d: string };
export type MapLayout = { width: number; height: number; nodes: MapNode[]; edges: MapEdge[]; sharedTop: number };

/** 기능 구조도에서 보는 이름: 모듈 이름, 아래에 괄호 안 설명. 화면 이름(탭)은 화면 구조도 몫. */
export function featureName(f: { label: string }): { name: string; sub: string } {
  return splitLabel(f.label);
}

/** "동호회(가입·공지·게시판)" → { name: "동호회", sub: "가입·공지·게시판" } */
export function splitLabel(label: string): { name: string; sub: string } {
  const m = /^([^(]+)\((.+)\)$/.exec(label.trim());
  return m ? { name: m[1].trim(), sub: m[2].trim() } : { name: label.trim(), sub: "" };
}

export const SHARED_LABEL: Record<string, string> = { notify: "알림", pay: "결제", account: "계정·프로필", safety: "신고·차단" };

/** 동작의 읽는 이름: 설명의 첫 마디(12자 이하)면 그것, 아니면 코드 이름. */
export function actionName(a: { name: string; note: string; label?: string }): string {
  if (a.label) return a.label;
  const first = a.note.split(/[.(,—]|\s\/\s/)[0]?.trim() ?? "";
  return first && first.length <= 12 ? first : a.name;
}

export function layoutMap(features: StructureFeatureView[], appName: string, width = 360): MapLayout {
  const nodes: MapNode[] = [];
  const edges: MapEdge[] = [];
  const top = features.filter((f) => f.tabs.length > 0);
  const back = features.filter((f) => f.tabs.length === 0);

  const root: MapNode = { id: "app", name: appName, sub: "", x: width / 2 - 90, y: 8, w: 180, h: 44, layer: 0, featureId: null };
  nodes.push(root);

  const colW = (width - 40) / 2;
  const nodeH = 52;
  const gapY = 16;
  const startY = root.y + root.h + 30;
  const trunk = width / 2;
  top.forEach((f, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const { name, sub } = featureName(f);
    nodes.push({ id: f.id, name, sub, x: col === 0 ? 8 : trunk + 12, y: startY + row * (nodeH + gapY), w: colW, h: nodeH, layer: 1, featureId: f.id });
  });
  const layer1 = nodes.filter((n) => n.layer === 1);
  const lastY = layer1.length > 0 ? Math.max(...layer1.map((n) => n.y + n.h / 2)) : startY;
  if (layer1.length > 0) edges.push({ from: "app", to: "app", kind: "tree", d: `M ${trunk} ${root.y + root.h} L ${trunk} ${lastY}` });
  for (const n of layer1) {
    const cy = n.y + n.h / 2;
    const edgeX = n.x < trunk ? n.x + n.w : n.x;
    edges.push({ from: "app", to: n.id, kind: "tree", d: `M ${trunk} ${cy} L ${edgeX} ${cy}` });
  }

  // 층 2: 탭 없는 모듈 + 공용 기능
  const sharedIds = new Set<string>();
  for (const f of features) for (const l of f.links) if (!features.some((x) => x.id === l.to && x.tabs.length > 0)) sharedIds.add(l.to);
  for (const f of back) sharedIds.add(f.id);
  const shared = [...sharedIds];
  const sharedTop = (layer1.length > 0 ? Math.max(...layer1.map((n) => n.y + n.h)) : startY) + 56;
  const pillW = (width - 32) / 3;
  shared.forEach((id, i) => {
    const f = features.find((x) => x.id === id);
    const { name } = f ? splitLabel(f.label) : { name: SHARED_LABEL[id] ?? id };
    nodes.push({ id: `shared:${id}`, name, sub: "", x: 8 + (i % 3) * (pillW + 8), y: sharedTop + 26 + Math.floor(i / 3) * 46, w: pillW, h: 36, layer: 2, featureId: f ? f.id : null });
  });

  // 층 1 → 층 2 연결(곡선)
  for (const f of features) {
    const from = nodes.find((n) => n.id === f.id);
    if (!from) continue;
    for (const l of f.links) {
      const to = nodes.find((n) => n.id === `shared:${l.to}`);
      if (!to) continue;
      const x1 = from.x + from.w / 2;
      const y1 = from.y + from.h;
      const x2 = to.x + to.w / 2;
      const y2 = to.y;
      const my = (y1 + y2) / 2;
      edges.push({ from: f.id, to: to.id, kind: "link", d: `M ${x1} ${y1} C ${x1} ${my} ${x2} ${my} ${x2} ${y2}` });
    }
  }
  const height = Math.max(...nodes.map((n) => n.y + n.h)) + 12;
  return { width, height, nodes, edges, sharedTop };
}

const GROUP_LABEL: Record<string, string> = {
  room: "프로젝트 방",
  card: "프로젝트 카드",
  skill: "내 기술",
  reward: "리워드",
  hold: "출자·지분",
  perf: "실적",
  slot: "시간표",
  product: "이용권",
  problem: "문제",
  class: "반",
  student: "학생",
  share: "공유 링크",
  event: "종목",
  entry: "기록 입력",
  players: "참가자",
  knockout: "토너먼트",
  unit: "단원",
  concept: "개념",
  grade: "성적",
  report: "리포트",
  photo: "사진",
};

/** 동작을 이름 앞마디로 묶는다: card.start·card.join → "프로젝트 카드". 앞마디 없는 동작은 "기본" 묶음(맨 앞). */
export function groupActions<T extends { name: string }>(actions: T[]): { key: string; label: string; list: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const a of actions) {
    const key = a.name.includes(".") ? a.name.split(".")[0] : "";
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  // 한 개뿐인 묶음은 기본으로 합친다.
  const base = groups.get("") ?? [];
  for (const [key, list] of groups) if (key && list.length === 1) {
    base.push(...list);
    groups.delete(key);
  }
  const out = [...groups].filter(([key]) => key).map(([key, list]) => ({ key, label: GROUP_LABEL[key] ?? key, list }));
  return base.length > 0 ? [{ key: "", label: "기본", list: base }, ...out] : out;
}

export type ActionRef = { feature: StructureFeatureView; action: StructureFeatureView["actions"][number] };

/** 동작 id → 그 동작과 기능. */
export function actionIndex(features: StructureFeatureView[]): Map<string, ActionRef> {
  const out = new Map<string, ActionRef>();
  for (const feature of features) for (const action of feature.actions) out.set(action.id, { feature, action });
  return out;
}

/** 이 화면이 부르는 기능 id(구역들의 동작 앞마디 중 구조도에 있는 것), 처음 나온 순서. */
export function screenFeatures(screen: StructureScreenView, features: StructureFeatureView[]): string[] {
  const ids = new Set(features.map((f) => f.id));
  const out: string[] = [];
  for (const part of screen.parts) for (const a of part.actions) {
    const id = a.split(".")[0];
    if (ids.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 이 동작을 부르는 화면(구역 이름까지). */
export function screensUsing(actionId: string, screens: StructureScreenView[]): { screen: StructureScreenView; part: StructureScreenView["parts"][number] }[] {
  return screens.flatMap((screen) => screen.parts.filter((p) => p.actions.includes(actionId)).map((part) => ({ screen, part })));
}

export type WholeNode = { id: string; kind: "screen" | "feature" | "shared"; ref: string; name: string; x: number; y: number; w: number; h: number };
export type WholeEdge = { from: string; to: string; d: string };
export type WholeLayout = { width: number; height: number; nodes: WholeNode[]; edges: WholeEdge[]; columns: { x: number; w: number; label: string }[] };

/**
 * 전체 구조도: 왼쪽 화면 · 가운데 기능(화면이 부르는 모듈 중 탭이 있는 것) · 오른쪽 함께 쓰는 기능(나머지 모듈 + 공용).
 * 화면 → 기능(동작을 부름), 기능 → 함께 쓰는 기능(links).
 */
export function layoutWhole(screens: StructureScreenView[], features: StructureFeatureView[], width = 360): WholeLayout {
  const colW = (width - 24) / 3;
  const columns = [0, 1, 2].map((i) => ({ x: 4 + i * (colW + 8), w: colW, label: ["화면", "기능", "함께 쓰는 기능"][i] }));
  const h = 40;
  const gap = 12;
  const top = 28;
  const byId = new Map(features.map((f) => [f.id, f]));
  const used = new Map(screens.map((s) => [s.id, screenFeatures(s, features)]));
  const middle: string[] = [];
  const right: string[] = [];
  for (const s of screens) for (const id of used.get(s.id) ?? []) {
    const f = byId.get(id);
    const list = f && f.tabs.length > 0 ? middle : right;
    if (!middle.includes(id) && !right.includes(id)) list.push(id);
  }
  for (const id of middle) for (const l of byId.get(id)?.links ?? []) if (!middle.includes(l.to) && !right.includes(l.to)) right.push(l.to);

  const nodes: WholeNode[] = [];
  const place = (list: { id: string; kind: WholeNode["kind"]; ref: string; name: string }[], col: number) =>
    list.forEach((n, i) => nodes.push({ ...n, x: columns[col].x, y: top + i * (h + gap), w: colW, h }));
  place(screens.map((s) => ({ id: `screen:${s.id}`, kind: "screen", ref: s.id, name: s.label })), 0);
  place(middle.map((id) => ({ id: `feature:${id}`, kind: "feature", ref: id, name: splitLabel(byId.get(id)?.label ?? id).name })), 1);
  place(
    right.map((id) => ({ id: `shared:${id}`, kind: "shared", ref: id, name: byId.get(id) ? splitLabel(byId.get(id)!.label).name : (SHARED_LABEL[id] ?? id) })),
    2,
  );

  const node = (id: string) => nodes.find((n) => n.id === id);
  const curve = (a: WholeNode, b: WholeNode) => {
    const x1 = a.x + a.w;
    const y1 = a.y + a.h / 2;
    const x2 = b.x;
    const y2 = b.y + b.h / 2;
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
  };
  const edges: WholeEdge[] = [];
  for (const s of screens) {
    const from = node(`screen:${s.id}`)!;
    for (const id of used.get(s.id) ?? []) {
      const to = node(`feature:${id}`) ?? node(`shared:${id}`);
      if (to) edges.push({ from: from.id, to: to.id, d: curve(from, to) });
    }
  }
  for (const id of middle) {
    const from = node(`feature:${id}`)!;
    for (const l of byId.get(id)?.links ?? []) {
      const to = node(`shared:${l.to}`);
      if (to) edges.push({ from: from.id, to: to.id, d: curve(from, to) });
    }
  }
  const height = Math.max(top + h, ...nodes.map((n) => n.y + n.h)) + 8;
  return { width, height, nodes, edges, columns };
}

/** 고른 노드와 바로 이어진 노드 id(자기 포함). */
export function neighbors(edges: { from: string; to: string }[], id: string): Set<string> {
  const out = new Set([id]);
  for (const e of edges) {
    if (e.from === id) out.add(e.to);
    if (e.to === id) out.add(e.from);
  }
  return out;
}

/**
 * 데모에서 그 화면을 여는 주소: 데모 주소(가게 쿼리 t 등은 그대로)에 화면의 open(`?tab=ideas` 쿼리 또는 `/settings` 경로)을 덮어쓴다.
 * 데모 주소가 이상하면 그대로 돌려준다.
 */
export function demoAddress(base: string, open: string): string {
  if (!base || !open) return base;
  try {
    const url = new URL(base);
    // "/경로?쿼리"(경로로 화면을 고르는 앱) 또는 "?쿼리"(쿼리로 고르는 앱)
    const q = open.indexOf("?");
    const path = q >= 0 ? open.slice(0, q) : open.startsWith("/") ? open : "";
    if (path) url.pathname = path;
    for (const [key, value] of new URLSearchParams(q >= 0 ? open.slice(q) : "")) url.searchParams.set(key, value);
    return url.toString();
  } catch {
    return base;
  }
}

type Part = StructureScreenView["parts"][number];

/** 구역 트리를 위→아래로 편 순서(부모 바로 밑에 자식, 깊이 우선). depth 0 = 화면 맨 위. */
export function partTree(parts: Part[]): { part: Part; depth: number }[] {
  const kids = new Map<string | null, Part[]>();
  // 예전에 저장한 구조도(parent 없음)·부모를 못 찾는 구역은 맨 위로
  const ids = new Set(parts.map((p) => p.id));
  for (const p of parts) {
    const key = p.parent && ids.has(p.parent) ? p.parent : null;
    kids.set(key, [...(kids.get(key) ?? []), p]);
  }
  const out: { part: Part; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const p of kids.get(parent) ?? []) {
      out.push({ part: p, depth });
      walk(p.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
