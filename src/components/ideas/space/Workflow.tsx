"use client";

import { useEffect, useState } from "react";
import { ASK_LABEL, AUTO_LABEL, WB_LIMITS, type AskPolicy, type Workflow } from "@/lib/ideas/workbench";
import { spaceApi, type SpaceTemplateView } from "@/lib/ideas/spaceClient";
import type { Space } from "@/lib/ideas/space";
import { Button, Chip, ErrorLine, Sheet, inputClass } from "../../ui";

/**
 * 편집 모드의 두 시트.
 *   작업 방식: 에이전트 역할(이름·하는 일) · 언제 사람에게 묻나 · 무엇이 저절로 스레드가 되나 — 공간 초안에 넣고 "저장"으로 판이 남는다.
 *   템플릿: 지금 공간(배치 + 작업 방식)을 내 템플릿으로 저장 · 다른 프로젝트에서 씌우기(지금 판은 기록으로 — 되돌릴 수 있음).
 */

const rid = () => Math.random().toString(36).slice(2, 8);

export function WorkflowSheet({ value, onChange, onClose }: { value: Workflow; onChange: (w: Workflow) => void; onClose: () => void }) {
  const w = value;
  const setRole = (i: number, change: Partial<Workflow["roles"][number]>) => onChange({ ...w, roles: w.roles.map((r, j) => (j === i ? { ...r, ...change } : r)) });
  return (
    <Sheet open onClose={onClose}>
      <h3 className="mb-3 font-serif text-[20px]">작업 방식</h3>

      <p className="mb-2 text-[13px] text-muted">역할</p>
      <ul className="mb-2 space-y-2">
        {w.roles.map((r, i) => (
          <li key={r.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] gap-2">
            <input className={`${inputClass} h-10`} aria-label="역할 이름" value={r.name} onChange={(e) => setRole(i, { name: e.target.value })} />
            <input className={`${inputClass} h-10`} aria-label="하는 일" value={r.note} onChange={(e) => setRole(i, { note: e.target.value })} />
            {w.roles.length > 1 && (
              <button aria-label="역할 빼기" className="shrink-0 rounded-lg border border-line px-3 text-[13px]" onClick={() => onChange({ ...w, roles: w.roles.filter((_, j) => j !== i) })}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
      {w.roles.length < WB_LIMITS.roles && (
        <button className="mb-4 rounded-full border border-dashed border-line px-4 py-1.5 text-[13px]" onClick={() => onChange({ ...w, roles: [...w.roles, { id: `r-${rid()}`, name: "새 역할", note: "" }] })}>
          + 역할
        </button>
      )}

      <p className="mb-2 text-[13px] text-muted">사람에게 묻기</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(ASK_LABEL) as AskPolicy[]).map((k) => (
          <Chip key={k} on={w.ask === k} onClick={() => onChange({ ...w, ask: k })}>
            {ASK_LABEL[k]}
          </Chip>
        ))}
      </div>

      <p className="mb-2 text-[13px] text-muted">저절로 스레드</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(AUTO_LABEL) as (keyof Workflow["auto"])[]).map((k) => (
          <Chip key={k} on={w.auto[k]} onClick={() => onChange({ ...w, auto: { ...w.auto, [k]: !w.auto[k] } })}>
            {AUTO_LABEL[k]}
          </Chip>
        ))}
      </div>
      <Button className="h-11 w-full" onClick={onClose}>
        완료
      </Button>
    </Sheet>
  );
}

export function TemplateSheet({ cardId, onClose, onApplied }: { cardId: string; onClose: () => void; onApplied: (space: Space) => void }) {
  const [list, setList] = useState<SpaceTemplateView[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    spaceApi.templates(cardId).then((r) => setList(r.templates), setError);
  }, [cardId]);
  async function run<T>(work: () => Promise<T>) {
    setBusy(true);
    try {
      const r = await work();
      setError(null);
      return r;
    } catch (caught) {
      setError(caught);
      return null;
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="mb-3 font-serif text-[20px]">템플릿</h3>
      <form
        className="mb-1 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await run(() => spaceApi.saveTemplate(cardId, name.trim()));
          if (r) {
            setList(r.templates);
            setName("");
          }
        }}
      >
        <input className={`${inputClass} h-11 min-w-0 flex-1`} aria-label="템플릿 이름" placeholder="템플릿 이름" value={name} onChange={(e) => setName(e.target.value)} />
        <Button className="h-11 px-4 text-[14px]" disabled={busy || !name.trim()}>
          지금 공간 저장
        </Button>
      </form>
      <ErrorLine error={error} />
      <ul className="mt-3 space-y-2">
        {list?.map((t) => (
          <li key={t.id} className="flex items-center gap-2 rounded-xl border border-line px-4 py-3">
            <span className="min-w-0 flex-1 truncate text-[14px]">
              {t.name}
              <span className="ml-2 text-muted">페이지 {t.pages}</span>
            </span>
            <Button tone="quiet" className="h-9 px-3 text-[13px]" disabled={busy} onClick={async () => (await run(() => spaceApi.dropTemplate(cardId, t.id)))?.templates && setList((l) => l?.filter((x) => x.id !== t.id) ?? null)}>
              지우기
            </Button>
            <Button className="h-9 px-3 text-[13px]" disabled={busy} onClick={async () => {
              const r = await run(() => spaceApi.applyTemplate(cardId, t.id));
              if (r) onApplied(r.space);
            }}>
              씌우기
            </Button>
          </li>
        ))}
        {list && list.length === 0 && <li className="py-4 text-center text-[14px] text-muted">저장한 템플릿 없음</li>}
      </ul>
    </Sheet>
  );
}
