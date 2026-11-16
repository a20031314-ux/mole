/**
 * 📄 PDF로 교재 채우기(브라우저 안에서만 — 파일은 서버에 올리지 않는다).
 * 쪽마다 글자 줄을 꺼내고(글자가 든 PDF), 글자가 없으면(스캔본) 그 쪽을 JPEG로 그려 사진 읽기(AI)에 넘긴다.
 * 잠금(DRM) 걸린 전자책은 열리지 않는다 — 풀지 않는다.
 */
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfBook = { pages: number; lines: (page: number) => Promise<string[]>; jpeg: (page: number) => Promise<string>; close: () => void };

export async function openPdf(file: File): Promise<PdfBook> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc: PDFDocumentProxy = await task.promise;
  return {
    pages: doc.numPages,
    /** 글자 줄: 같은 높이(2pt 안)의 조각을 한 줄로, 위에서 아래, 왼쪽에서 오른쪽. */
    async lines(n) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const rows: { y: number; parts: { x: number; s: string }[] }[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = [item.transform[4], item.transform[5]];
        const row = rows.find((r) => Math.abs(r.y - y) < 2) ?? rows[rows.push({ y, parts: [] }) - 1];
        row.parts.push({ x, s: item.str });
      }
      return rows
        .sort((a, b) => b.y - a.y)
        .map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim());
    },
    /** 그 쪽을 긴 변 1600px JPEG로(스캔본 → 사진 읽기). */
    async jpeg(n) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3, 1600 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      return canvas.toDataURL("image/jpeg", 0.8);
    },
    close: () => void task.destroy(),
  };
}
