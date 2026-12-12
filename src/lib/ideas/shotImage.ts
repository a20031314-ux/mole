/**
 * 브라우저: 직접 올리는 사용샷 → 비율 그대로 긴 변 1400px 안 JPEG data URL(서버 한도 INTRO_LIMITS.shotBytes 안까지 줄임).
 */
import { INTRO_LIMITS } from "./intro";

export async function shotImageOf(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("BAD_IMAGE");
  // data URL은 base64라 4/3배 — 바이트 한도에 맞춰 글자 수로 봄.
  const limit = Math.floor((INTRO_LIMITS.shotBytes * 4) / 3) + 30;
  for (const [side, quality] of [
    [1400, 0.82],
    [1200, 0.75],
    [1000, 0.7],
    [800, 0.65],
  ] as const) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= limit) {
      bitmap.close();
      return url;
    }
  }
  bitmap.close();
  throw new Error("BAD_IMAGE");
}
