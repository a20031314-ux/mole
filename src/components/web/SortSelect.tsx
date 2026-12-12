"use client";

/** 둘러보기 정렬: 고르면 주소의 s만 바꿔 다시 연다(찾는 말·분류는 그대로). */
export function SortSelect({ value, options }: { value: string; options: readonly { id: string; label: string }[] }) {
  return (
    <label className="flex items-center gap-2 text-[14px] text-muted">
      정렬
      <select
        value={value}
        onChange={(e) => {
          const url = new URL(window.location.href);
          url.searchParams.set("s", e.target.value);
          window.location.assign(url.toString());
        }}
        className="h-10 rounded-xl border border-line bg-surface px-3 text-[14px] text-ink"
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
