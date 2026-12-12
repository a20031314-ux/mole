import type { LegalDoc } from "@/lib/legal";

/** 이용약관·개인정보 처리방침 한 장(서버 화면). 글은 lib/legal.ts. */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <main className="mx-auto min-h-dvh max-w-2xl bg-night px-5 py-10 text-ink">
      <h1 className="text-[22px] font-semibold">{doc.title}</h1>
      {doc.sections.map((s) => (
        <section key={s.title} className="mt-8 space-y-2">
          <h2 className="text-[16px] font-semibold">{s.title}</h2>
          <ul className="list-disc space-y-1.5 ps-5 text-[15px] leading-relaxed text-muted">
            {s.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
