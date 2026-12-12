"use client";

/** 위 큰 칸: 같은 폭 4칸, 고른 칸은 밑줄. */
export function GroupTabs<T extends string>({ items, value, onPick }: { items: { id: T; label: string }[]; value: T | null; onPick: (id: T) => void }) {
  return (
    <div role="tablist" className="grid shrink-0 border-b border-line px-4" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((g) => (
        <button
          key={g.id}
          role="tab"
          aria-selected={value === g.id}
          className={`-mb-px border-b-2 py-3 text-[16px] ${value === g.id ? "border-marigold font-semibold text-ink" : "border-transparent text-muted"}`}
          onClick={() => onPick(g.id)}
        >
          {g.label}
        </button>
      ))}
    </div>
  );
}

