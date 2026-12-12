/**
 * 브라우저: 고른 그림 → 가운데를 정사각형으로 잘라 줄인 data URL(카드 그림, 서버 한도 LOOK_LIMITS.image).
 * 아이콘은 512px PNG(투명 유지, 크면 JPEG), 대표 이미지·통째 카드는 800px JPEG. 원본은 보내지 않는다.
 */
import { LOOK_LIMITS, type CardLookKind } from "./rules";

export async function lookImageOf(file: File, kind: CardLookKind): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("BAD_IMAGE");
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const tries: [number, string, number][] =
    kind === "icon"
      ? [
          [512, "image/png", 1],
          [512, "image/jpeg", 0.9],
          [384, "image/jpeg", 0.8],
        ]
      : [
          [800, "image/jpeg", 0.85],
          [640, "image/jpeg", 0.75],
          [480, "image/jpeg", 0.7],
        ];
  for (const [size, type, quality] of tries) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, side);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    if (type === "image/jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL(type, quality);
    if (url.length <= LOOK_LIMITS.image) {
      bitmap.close();
      return url;
    }
  }
  bitmap.close();
  throw new Error("BAD_IMAGE");
}
