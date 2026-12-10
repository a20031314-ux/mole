/** AI 버튼 옆 크레딧 표시 — 누르면 깎이는 값, 팀(카드)에 남은 값. */

export function CreditCost({ value }: { value: number }) {
  return (
    <span className="ml-1.5 tabular-nums text-muted" aria-label={`${value}크레딧`}>
      · {value}
    </span>
  );
}

export function CreditLeft({ value }: { value: number }) {
  return <span className="text-[13px] tabular-nums text-muted">크레딧 {value.toLocaleString("ko-KR")}</span>;
}
