/**
 * 브라우저: 고른·찍은 사진 → 줄인 JPEG data URL(긴 변 1600px, 품질 0.8 → 크면 0.6·1200px).
 * 서버 한도는 snap.ts SNAP_LIMITS.image. 원본 사진은 보내지 않는다.
 */
import { SNAP_LIMITS } from "./snap";

export async function photoToJpeg(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  const source: CanvasImageSource & { width: number; height: number } = bitmap ?? (await loadImage(file));
  for (const [side, quality] of [
    [1600, 0.8],
    [1200, 0.6],
    [900, 0.5],
  ] as const) {
    const k = Math.min(1, side / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * k);
    canvas.height = Math.round(source.height * k);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= SNAP_LIMITS.image) {
      bitmap?.close();
      return url;
    }
  }
  bitmap?.close();
  throw new Error("BAD_IMAGE");
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("BAD_IMAGE"));
    img.src = URL.createObjectURL(file);
  });
}
