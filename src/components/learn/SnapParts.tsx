"use client";

import { useEffect, useRef, useState } from "react";
import { studentApi, type SnapView } from "@/lib/learn/client";
import { photoToJpeg } from "@/lib/learn/photo";
import { Button, ErrorLine, inputClass } from "../ui";
import { GraphTool } from "./GraphTool";
import { InkPad } from "./InkPad";

/**
 * 📷 사진 질문(학생): 모르는 문제를 찍으면 AI가 문제·그래프를 읽고 단계 힌트, 그래도 모르면 선생님께 질문(✏️ 사진 위에 표시해서 같이).
 * 강사 답장 필기(강조색)는 사진 위에 겹쳐 보인다.
 * 사진 읽기가 꺼져 있으면(ANTHROPIC_API_KEY 없음) 아무것도 보이지 않는다.
 */
const STATUS: Record<SnapView["status"], string> = { new: "", asked: "질문함", class: "수업에서 다룸", answered: "답장" };

export function SnapHome({ studentKey: key, onOpen }: { studentKey: string; onOpen: (snap: SnapView) => void }) {
  const [state, setState] = useState<{ snaps: SnapView[]; left: number; enabled: boolean } | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    studentApi.snaps(key).then(setState, () => setState(null));
  }, [key]);

  if (!state?.enabled) return null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      const image = await photoToJpeg(file);
      const { snap } = await studentApi.addSnap(key, image);
      onOpen(snap);
    } catch (caught) {
      setError(caught);
      studentApi.snaps(key).then(setState, () => undefined);
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <section className="space-y-2">
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} aria-label="사진" />
      <Button tone="quiet" className="w-full" disabled={reading || state.left === 0} onClick={() => input.current?.click()}>
        {reading ? "읽는 중…" : `📷 모르는 문제 찍기 ${state.left}/5`}
      </Button>
      <ErrorLine error={error} />
      {state.snaps.length > 0 && (
        <ul className="space-y-1.5">
          {state.snaps.slice(0, 5).map((s) => (
            <li key={s.id}>
              <button
                onClick={() => studentApi.snap(key, s.id).then((r) => onOpen(r.snap), setError)}
                className="flex w-full items-center gap-3 rounded-xl border border-line px-4 py-2.5 text-left"
              >
                <span className="min-w-0 flex-1 truncate text-[15px]">{s.text.split("\n")[0]}</span>
                {s.concept && <span className="shrink-0 text-[13px] text-muted">{s.concept}</span>}
                {STATUS[s.status] && <span className={`shrink-0 text-[13px] ${s.status === "asked" ? "text-muted" : "text-marigold"}`}>{STATUS[s.status]}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SnapDetail({ studentKey: key, snap: initial, onBack }: { studentKey: string; snap: SnapView; onBack: () => void }) {
  const [snap, setSnap] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [question, setQuestion] = useState(initial.question);
  const [asking, setAsking] = useState(false);
  const [big, setBig] = useState(false);
  const [ink, setInk] = useState(initial.ink);
  const [marking, setMarking] = useState(false);

  async function step(work: () => Promise<{ snap: SnapView }>) {
    setBusy(true);
    setError(null);
    try {
      setSnap((await work()).snap);
      return true;
    } catch (caught) {
      setError(caught);
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-4">
      <header className="flex items-center gap-3">
        <button className="text-[14px] text-marigold" onClick={onBack} aria-label="목록">
          ←
        </button>
        <h1 className="mr-auto font-serif text-[22px]">📷 {snap.concept || "사진 질문"}</h1>
        {STATUS[snap.status] && <span className="text-[14px] text-muted">{STATUS[snap.status]}</span>}
      </header>

      {snap.image &&
        (marking ? (
          <InkPad key="edit" image={snap.image} value={ink} onChange={setInk} layers={[snap.replyInk]} tools={[0, 2]} />
        ) : snap.ink || snap.replyInk ? (
          <InkPad key="view" image={snap.image} value={snap.ink} layers={[snap.replyInk]} />
        ) : (
          <button onClick={() => setBig(!big)} className="block w-full overflow-hidden rounded-2xl border border-line" aria-label={big ? "작게" : "크게"}>
            {/* eslint-disable-next-line @next/next/no-img-element -- 학생이 찍은 사진(data URL) */}
            <img src={snap.image} alt="찍은 문제" className={`w-full object-contain ${big ? "" : "max-h-48"}`} />
          </button>
        ))}
      {snap.image && !marking && (
        <button
          className="text-[14px] text-marigold"
          onClick={() => {
            setMarking(true);
            setAsking(true);
          }}
        >
          ✏️ 표시
        </button>
      )}

      <div className="space-y-2 rounded-2xl border border-line bg-surface p-5">
        <p className="whitespace-pre-wrap text-[18px] leading-relaxed">{snap.text}</p>
        {snap.graph && <GraphTool source={snap.graph} className="mx-auto pt-2" />}
      </div>

      {snap.hints.length > 0 && (
        <ol className="space-y-1.5">
          {snap.hints.map((h, i) => (
            <li key={i} className="rounded-xl border border-marigold/50 px-4 py-2.5 text-[15px]">
              <span className="mr-2 text-[13px] text-marigold">힌트 {i + 1}</span>
              {h}
            </li>
          ))}
        </ol>
      )}
      <ErrorLine error={error} />
      {snap.hints.length < snap.hintsTotal && (
        <Button tone="quiet" className="w-full" disabled={busy} onClick={() => void step(() => studentApi.snapHint(key, snap.id))}>
          힌트 {snap.hints.length + 1}/{snap.hintsTotal}
        </Button>
      )}

      {snap.reply && (
        <div className="rounded-xl bg-surface px-4 py-3 text-[15px]">
          <span className="mr-2 text-[13px] text-marigold">{STATUS[snap.status]}</span>
          {snap.reply}
        </div>
      )}

      {asking || (!snap.question && snap.hints.length === snap.hintsTotal) ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void step(() => studentApi.snapAsk(key, snap.id, question, marking ? ink : undefined)).then((ok) => {
              if (!ok) return;
              setAsking(false);
              setMarking(false);
            });
          }}
        >
          <textarea className={`${inputClass} min-h-20`} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} aria-label="질문" />
          <Button className="w-full" disabled={busy || (!question.trim() && !(marking && ink))}>
            선생님께 질문
          </Button>
        </form>
      ) : snap.question ? (
        <button className="w-full rounded-xl border border-line px-4 py-3 text-left text-[15px]" onClick={() => setAsking(true)}>
          <span className="mr-2 text-[13px] text-muted">내 질문</span>
          {snap.question}
        </button>
      ) : (
        <button className="w-full text-[14px] text-marigold" onClick={() => setAsking(true)}>
          선생님께 질문
        </button>
      )}
    </article>
  );
}
