import type { CardLookKind } from "@/lib/ideas/rules";

/**
 * 카드 그림 타일(정사각형): 아이콘형은 가운데 작게, 이미지·통째 카드는 꽉 채움. 그림이 없으면 이름 첫 글자.
 * 웹 공개 페이지(서버)와 앱(클라이언트)이 같이 쓴다 — 훅 없음.
 */
export function ProjectTile({ kind, src, title, size, className = "" }: { kind: CardLookKind; src: string; title: string; size?: number; className?: string }) {
  const box = size ? { width: size, height: size } : undefined;
  return (
    <span style={box} className={`flex aspect-square items-center justify-center overflow-hidden border border-line bg-surface ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- 가게별 그림을 API에서 그대로(next/image 최적화 서버를 거치지 않음)
        <img src={src} alt="" className={kind === "icon" ? "h-[46%] w-[46%] rounded-[22%] object-cover" : "h-full w-full object-cover"} />
      ) : (
        <span aria-hidden="true" className="text-[56px] font-bold text-marigold" style={{ fontSize: size ? size * 0.4 : undefined }}>
          {title.slice(0, 1)}
        </span>
      )}
    </span>
  );
}
