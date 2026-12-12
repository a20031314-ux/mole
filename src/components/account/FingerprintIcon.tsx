/** 지문 아이콘(선 1.8, 24격자 — ui.tsx Icon과 같은 모양). 패스키 버튼에. */
export function FingerprintIcon({ className = "" }: { className?: string }) {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M6.5 6.6A7.5 7.5 0 0 1 19.4 11" />
      <path d="M4.6 10.4a7.6 7.6 0 0 1 .6-1.8" />
      <path d="M8.6 20.2c-1-1.7-1.6-3.6-1.6-5.7a5 5 0 0 1 10 0v.6" />
      <path d="M12 14.4c0 2.6.8 5 2.2 7" />
      <path d="M9.9 9.9A3 3 0 0 0 9 12" />
      <path d="M19.6 14.6c-.1 1.3-.4 2.6-.9 3.8" />
      <path d="M4.5 14.5c0 1 .1 2 .4 2.9" />
    </svg>
  );
}
