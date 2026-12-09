/**
 * 구조도 화면 계산 — 순수 함수만. StructureMap.tsx가 쓴다.
 *
 * 층 0: 앱 · 층 1: 화면이 있는 기능(탭이 있는 모듈) · 층 2: 함께 쓰는 기능(탭 없는 모듈 + 공용 기능: 알림·결제·계정·신고·차단)
 * 층 1 기능은 가운데 줄기에서 좌우로 갈라지고, 층 2와는 links로 잇는다.
 */
import type { StructureFeatureView } from "./room";

export type MapNode = { id: string; name: string; sub: string; x: number; y: number; w: number; h: number; layer: 0 | 1 | 2; featureId: string | null };
export type MapEdge = { from: string; to: string; kind: "tree" | "link"; d: string };
export type MapLayout = { width: number; height: number; nodes: MapNode[]; edges: MapEdge[]; sharedTop: number };

/**
 * 사용자가 보는 이름: 탭이 하나면 그 탭 이름(예: 동호회 모듈 → "홈"), 아래에 모듈 이름.
 * 탭이 없거나 여럿이면 모듈 이름.
 */
export function featureName(f: { label: string; tabs: { label: string }[] }): { name: string; sub: string } {
  const { name, sub } = splitLabel(f.label);
  if (f.tabs.length === 1 && f.tabs[0].label !== name) return { name: f.tabs[0].label, sub: sub ? `${name} · ${sub}` : name };
  return { name, sub: sub || f.tabs.map((t) => t.label).join(" · ") };
}

/** "동호회(가입·공지·게시판)" → { name: "동호회", sub: "가입·공지·게시판" } */
export function splitLabel(label: string): { name: string; sub: string } {
  const m = /^([^(]+)\((.+)\)$/.exec(label.trim());
  return m ? { name: m[1].trim(), sub: m[2].trim() } : { name: label.trim(), sub: "" };
}

const SHARED_LABEL: Record<string, string> = { notify: "알림", pay: "결제", account: "계정·프로필", safety: "신고·차단" };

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
  const nodeH = 66;
  const gapY = 18;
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
