/**
 * ✏️ 필기(손글씨·표시) — 그림 파일이 아니라 획으로 저장한다(가볍고, 확대해도 안 깨짐).
 * 좌표는 바탕(사진·칸)의 가로·세로를 0~1000으로 나눈 정수, 획마다 펜 종류만 — 색은 화면이 토큰에서 고른다.
 * 저장 모양(글): JSON `[{ "t": 0|1|2, "p": [x, y, x, y, …] }]`
 *   t 0 = 펜(글자색) · 1 = 강조 펜(강조색, 강사 답장 등) · 2 = 형광펜(강조색 반투명·굵게)
 */
export const INK_LIMITS = { chars: 40_000, strokes: 300, points: 2_000 } as const;

export type InkTool = 0 | 1 | 2;
export type Stroke = { t: InkTool; p: number[] };

/** 저장된 글 → 획(형식이 틀린 획은 버림). */
export function parseInk(raw: unknown): Stroke[] {
  if (typeof raw !== "string" || !raw || raw.length > INK_LIMITS.chars) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: Stroke[] = [];
  for (const s of data.slice(0, INK_LIMITS.strokes)) {
    if (!s || typeof s !== "object") continue;
    const { t, p } = s as { t?: unknown; p?: unknown };
    if ((t !== 0 && t !== 1 && t !== 2) || !Array.isArray(p) || p.length < 2 || p.length % 2) continue;
    const pts = p.slice(0, INK_LIMITS.points * 2);
    if (!pts.every((v) => Number.isInteger(v) && v >= 0 && v <= 1000)) continue;
    out.push({ t, p: pts });
  }
  return out;
}

export function inkText(strokes: Stroke[]): string {
  return strokes.length ? JSON.stringify(strokes.map((s) => ({ t: s.t, p: s.p }))) : "";
}

/** 서버에서 받을 때: 다듬어 다시 글로(빈 필기는 ""). 너무 크면 null(저장 거절). */
export function cleanInk(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return "";
  if (typeof raw !== "string" || raw.length > INK_LIMITS.chars) return null;
  return inkText(parseInk(raw));
}

/** 획 줄이기: 앞 점과 거리 d 미만인 점은 버린다(마지막 점은 남김). */
export function thin(points: number[], d = 3): number[] {
  if (points.length <= 4) return points;
  const out = [points[0], points[1]];
  for (let i = 2; i < points.length - 2; i += 2) {
    const dx = points[i] - out[out.length - 2];
    const dy = points[i + 1] - out[out.length - 1];
    if (dx * dx + dy * dy >= d * d) out.push(points[i], points[i + 1]);
  }
  out.push(points[points.length - 2], points[points.length - 1]);
  return out;
}

/** 지우개: (x, y)에서 r 안에 점이 있는 획을 뺀다. */
export function eraseAt(strokes: Stroke[], x: number, y: number, r = 18): Stroke[] {
  return strokes.filter((s) => {
    for (let i = 0; i < s.p.length; i += 2) {
      const dx = s.p[i] - x;
      const dy = s.p[i + 1] - y;
      if (dx * dx + dy * dy <= r * r) return false;
    }
    return true;
  });
}
