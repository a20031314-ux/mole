"use client";

import { useCallback, useEffect, useState } from "react";
import { compApi, compViewUrl, type CompSummary, type Roster, type StoredComp } from "@/lib/comp/client";
import { compState, dayText, FORMAT_LABELS, isPlayed, type CompFormat, type Match } from "@/lib/comp/rules";
import { ApiError } from "@community/core/api.ts";
import { Button, Chip, ErrorLine, Field, inputClass, Sheet } from "../ui";
import { CompBoard, stateLabel } from "../comp/CompBoard";
import { Section } from "./parts";

/**
 * 가게 관리자 "대회" 탭(대회 모듈): 대회 카드 목록·새 대회 → 대회 하나(참가자 · 경기).
 * 참가자: 방식·조 수·본선 순위, "이름, 소속" 줄 글, 명단 반 불러오기, 편성(순서대로·섞기).
 * 경기: 대진표·조별 순위표, 경기를 누르면 점수 넣기, 본선 시작·되돌리기, 공개 링크, 편성 지우기.
 */
export function CompAdmin() {
  const [list, setList] = useState<{ comps: CompSummary[]; roster: Roster } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const reload = useCallback(async () => setList(await compApi.list()), []);

  useEffect(() => {
    compApi.list().then(setList, setError);
  }, []);

  if (openId && list)
    return (
      <CompDetail
        id={openId}
        roster={list.roster}
        onBack={() => {
          setOpenId(null);
          void reload().catch(setError);
        }}
      />
    );

  return (
    <div className="space-y-4">
      <ErrorLine error={error} />
      {list === null ? (
        <p className="text-muted">…</p>
      ) : (
        <>
          {list.comps.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {list.comps.map((c) => (
                <button key={c.id} onClick={() => setOpenId(c.id)} className="space-y-2 rounded-2xl border border-line p-4 text-left transition hover:border-marigold">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate font-serif text-[20px]">{c.name}</span>
                    <span className={`shrink-0 text-[13px] ${c.state === "done" ? "text-muted" : "text-marigold"}`}>{c.state === "knockout" && c.format === "knockout" ? STATE_TEXT.groups : STATE_TEXT[c.state]}</span>
                  </div>
                  <p className="text-[13px] text-muted">
                    {[dayText(c.day), FORMAT_LABELS[c.format], `${c.players}명`].filter(Boolean).join(" · ")}
                  </p>
                  {c.champion && <p className="text-[14px]">우승 {c.champion}</p>}
                </button>
              ))}
            </div>
          )}
          <NewComp
            onMade={(id) => {
              setOpenId(id);
            }}
          />
        </>
      )}
    </div>
  );
}

const STATE_TEXT = { setup: "준비", groups: "진행 중", knockout: "본선", done: "끝" } as const;

function NewComp({ onMade }: { onMade: (id: string) => void }) {
  const [name, setName] = useState("");
  const [day, setDay] = useState("");
  const [format, setFormat] = useState<CompFormat>("knockout");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  return (
    <Section title="새 대회">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Field label="이름">
          <input className={inputClass} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="날짜">
          <input type="date" className={inputClass} value={day} onChange={(e) => setDay(e.target.value)} />
        </Field>
      </div>
      <FormatChips value={format} onChange={setFormat} />
      <ErrorLine error={error} />
      <div className="flex justify-end">
        <Button
          disabled={busy || !name.trim()}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const { comp } = await compApi.create({ name, day: day.replaceAll("-", ""), format, groupCount: 2, advance: 2 });
              onMade(comp.id);
            } catch (caught) {
              setError(caught);
            } finally {
              setBusy(false);
            }
          }}
        >
          만들기
        </Button>
      </div>
    </Section>
  );
}

function FormatChips({ value, onChange }: { value: CompFormat; onChange: (format: CompFormat) => void }) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="방식">
      {(Object.keys(FORMAT_LABELS) as CompFormat[]).map((f) => (
        <Chip key={f} on={value === f} onClick={() => onChange(f)}>
          {FORMAT_LABELS[f]}
        </Chip>
      ))}
    </div>
  );
}

// ── 대회 하나 ─────────────────────────

type View = "players" | "board";

function CompDetail({ id, roster, onBack }: { id: string; roster: Roster; onBack: () => void }) {
  const [comp, setComp] = useState<StoredComp | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    compApi.get(id).then((r) => setComp(r.comp), setError);
  }, [id]);

  /** 바꾸고 새 대회로. 그새 누가 고쳤으면(STALE) 새로 불러오고 오류 줄로 알린다. */
  const run = async (work: () => Promise<{ comp: StoredComp }>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      setComp(result.comp);
      return true;
    } catch (caught) {
      setError(caught);
      if (caught instanceof ApiError && caught.code === "STALE") setComp((await compApi.get(id)).comp);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!comp) return error ? <ErrorLine error={error} /> : <p className="text-muted">…</p>;
  const state = compState(comp);
  const shown: View = view ?? (state === "setup" ? "players" : "board");
  const played = comp.matches.some((m) => !m.bye && isPlayed(m));
  const groupMatches = comp.matches.filter((m) => m.stage === "group");
  const hasKo = comp.matches.some((m) => m.stage === "ko");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button className="text-[14px] text-marigold" onClick={onBack}>
          ← 대회 목록
        </button>
        <h2 className="mr-auto font-serif text-[26px]">{comp.name}</h2>
        <span className="text-[14px] text-muted">{[dayText(comp.day), FORMAT_LABELS[comp.format], `${comp.players.length}명`, stateLabel(comp)].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Chip on={shown === "players"} onClick={() => setView("players")}>
          참가자
        </Chip>
        <Chip on={shown === "board"} onClick={() => setView("board")}>
          경기
        </Chip>
      </div>
      <ErrorLine error={error} />

      {shown === "players" ? (
        <Players comp={comp} roster={roster} busy={busy} run={run} onDrawn={() => setView("board")} />
      ) : comp.matches.length === 0 ? (
        <p className="text-muted">편성 전</p>
      ) : (
        <>
          <CompBoard comp={comp} onMatch={setMatch} />
          <div className="flex flex-wrap justify-end gap-2">
            {comp.format === "groups" && !hasKo && (
              <Button disabled={busy || !groupMatches.every(isPlayed)} onClick={() => run(() => compApi.startKnockout(comp))}>
                본선 대진 만들기
              </Button>
            )}
            {hasKo && comp.format === "groups" && !comp.matches.some((m) => m.stage === "ko" && !m.bye && isPlayed(m)) && (
              <Button tone="quiet" disabled={busy} onClick={() => run(() => compApi.undoKnockout(comp))}>
                본선 지우기
              </Button>
            )}
          </div>
        </>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="공개 링크">
          {comp.share ? (
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-3 py-2 text-[13px]">{compViewUrl(comp.share)}</code>
              <Button
                className="h-10"
                onClick={async () => {
                  await navigator.clipboard.writeText(compViewUrl(comp.share!));
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              >
                {copied ? "복사함" : "복사"}
              </Button>
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => window.confirm("링크 끊기") && run(() => compApi.share(comp, false))}>
                끊기
              </Button>
            </div>
          ) : (
            <Button className="h-10" disabled={busy} onClick={() => run(() => compApi.share(comp, true))}>
              링크 만들기
            </Button>
          )}
        </Section>
        <Section title="정리">
          <div className="flex flex-wrap gap-2">
            {comp.matches.length > 0 && (
              <Button tone="quiet" className="h-10" disabled={busy} onClick={() => window.confirm(played ? "편성과 결과를 모두 지울까요?" : "편성을 지울까요?") && run(() => compApi.reset(comp)).then((ok) => ok && setView("players"))}>
                편성 지우기
              </Button>
            )}
            <Button
              tone="quiet"
              className="h-10"
              disabled={busy}
              onClick={async () => {
                if (!window.confirm(`"${comp.name}" 대회를 지울까요?`)) return;
                setBusy(true);
                try {
                  await compApi.remove(comp);
                  onBack();
                } catch (caught) {
                  setError(caught);
                  setBusy(false);
                }
              }}
            >
              대회 지우기
            </Button>
          </div>
        </Section>
      </div>

      <ScoreSheet
        comp={comp}
        match={match}
        busy={busy}
        onClose={() => setMatch(null)}
        onSave={async (sa, sb, winner) => {
          if (match && (await run(() => compApi.result(comp, match.id, sa, sb, winner)))) setMatch(null);
        }}
      />
    </div>
  );
}

// ── 참가자 ─────────────────────────

type Run = (work: () => Promise<{ comp: StoredComp }>) => Promise<boolean>;

function Players({ comp, roster, busy, run, onDrawn }: { comp: StoredComp; roster: Roster; busy: boolean; run: Run; onDrawn: () => void }) {
  const original = comp.players.map((p) => (p.team ? `${p.name}, ${p.team}` : p.name)).join("\n");
  const [text, setText] = useState(original);
  const [base, setBase] = useState(original);
  const [picked, setPicked] = useState<string[]>([]);
  if (base !== original) {
    // 서버에서 참가자가 바뀌면(명단 불러오기 등) 입력 칸도 맞춘다.
    setBase(original);
    setText(original);
  }
  const locked = comp.matches.length > 0;
  const dirty = text !== original;
  const groups = [...roster.classes.map((c) => ({ id: c.id, name: c.name })), ...(roster.counts.none ? [{ id: "none", name: "반 없음" }] : [])].filter((c) => roster.counts[c.id]);
  const lines = text.split("\n").filter((l) => l.trim()).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Section title={`참가자 ${lines}`}>
        <textarea
          className={`${inputClass} min-h-72 font-mono text-[14px]`}
          value={text}
          disabled={locked}
          placeholder={"김민준, 입시 A반\n이서준, 입시 A반"}
          onChange={(e) => setText(e.target.value)}
          aria-label="참가자"
        />
        {!locked && (
          <div className="flex justify-end">
            <Button className="h-10" disabled={busy || !dirty} onClick={() => run(() => compApi.setPlayers(comp, text))}>
              저장
            </Button>
          </div>
        )}
      </Section>
      <div className="space-y-4">
        {!locked && groups.length > 0 && (
          <Section title="명단에서">
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <Chip key={g.id} on={picked.includes(g.id)} onClick={() => setPicked(picked.includes(g.id) ? picked.filter((x) => x !== g.id) : [...picked, g.id])}>
                  {g.name} {roster.counts[g.id]}
                </Chip>
              ))}
            </div>
            <div className="flex justify-end">
              <Button
                className="h-10"
                disabled={busy || picked.length === 0 || dirty}
                onClick={async () => {
                  if (await run(() => compApi.roster(comp, picked))) setPicked([]);
                }}
              >
                불러오기
              </Button>
            </div>
          </Section>
        )}
        <Section title="방식">
          {locked ? (
            <p className="text-[14px]">
              {FORMAT_LABELS[comp.format]}
              {comp.format === "groups" && ` · ${comp.groupCount}개 조 · 조 ${comp.advance}위까지 본선`}
            </p>
          ) : (
            <>
              <FormatChips value={comp.format} onChange={(format) => run(() => compApi.update(comp, { format }))} />
              {comp.format === "groups" && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="조 수">
                    <select className={inputClass} value={comp.groupCount} disabled={busy} onChange={(e) => run(() => compApi.update(comp, { groupCount: Number(e.target.value) }))}>
                      {Array.from({ length: 8 }, (_, i) => i + 2).map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="본선 진출">
                    <select className={inputClass} value={comp.advance} disabled={busy} onChange={(e) => run(() => compApi.update(comp, { advance: Number(e.target.value) }))}>
                      {[1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>
                          조 {n}위까지
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button tone="quiet" className="h-10" disabled={busy || dirty || comp.players.length < 2} onClick={async () => (await run(() => compApi.draw(comp, "order"))) && onDrawn()}>
                  순서대로 편성
                </Button>
                <Button className="h-10" disabled={busy || dirty || comp.players.length < 2} onClick={async () => (await run(() => compApi.draw(comp, "shuffle"))) && onDrawn()}>
                  섞어서 편성
                </Button>
              </div>
            </>
          )}
        </Section>
      </div>
    </div>
  );
}

// ── 점수 넣기 ─────────────────────────

function ScoreSheet({
  comp,
  match,
  busy,
  onClose,
  onSave,
}: {
  comp: StoredComp;
  match: Match | null;
  busy: boolean;
  onClose: () => void;
  onSave: (sa: number | null, sb: number | null, winner?: string) => void;
}) {
  const [draft, setDraft] = useState<{ id: string; sa: string; sb: string; winner: string } | null>(null);
  if (match && draft?.id !== match.id) setDraft({ id: match.id, sa: match.sa?.toString() ?? "", sb: match.sb?.toString() ?? "", winner: match.winner ?? "" });
  if (!match || !draft || !match.a || !match.b) return null;
  const name = (pid: string) => comp.players.find((p) => p.id === pid)?.name ?? "";
  const a = draft.sa.trim() === "" ? null : Number(draft.sa);
  const b = draft.sb.trim() === "" ? null : Number(draft.sb);
  const valid = a !== null && b !== null && Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0;
  const tie = valid && a === b && match.stage === "ko";

  return (
    <Sheet open onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
          {(
            [
              [match.a, "sa"],
              [match.b, "sb"],
            ] as const
          ).map(([pid, field], i) => (
            <label key={field} className={`space-y-1 ${i === 1 ? "order-3" : ""}`}>
              <span className="block truncate text-center text-[15px]">{name(pid)}</span>
              <input
                inputMode="numeric"
                className={`${inputClass} text-center text-[24px] font-semibold`}
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: e.target.value.replace(/[^\d]/g, "").slice(0, 3) })}
                aria-label={`${name(pid)} 점수`}
              />
            </label>
          ))}
          <span className="order-2 pb-3 text-muted">:</span>
        </div>
        {tie && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {[match.a, match.b].map((pid) => (
              <Chip key={pid} on={draft.winner === pid} onClick={() => setDraft({ ...draft, winner: pid })}>
                {name(pid)} 승
              </Chip>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          {isPlayed(match) && (
            <Button tone="quiet" className="flex-1" disabled={busy} onClick={() => onSave(null, null)}>
              지우기
            </Button>
          )}
          <Button className="flex-1" disabled={busy || !valid || (tie && draft.winner !== match.a && draft.winner !== match.b)} onClick={() => onSave(a, b, tie ? draft.winner : undefined)}>
            저장
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
