import type { CSSProperties } from "react";

/** 로고 마크(lib/brandLogo.ts) — SVG 모양을 글자색으로 칠한다. 이름은 옆 글자가 말하니 그림은 숨긴다. */
export function BrandMark({ src, size = 28, className = "" }: { src: string; size?: number; className?: string }) {
  const mask = `url("${src}") center / contain no-repeat`;
  const style: CSSProperties = { width: size, height: size, background: "currentColor", mask, WebkitMask: mask };
  return <span aria-hidden="true" className={`inline-block shrink-0 ${className}`} style={style} />;
}
