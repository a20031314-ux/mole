"use client";

import { useEffect, useState } from "react";
import { agentsApi, type AgentStatusView } from "@/lib/agents/client";
import { AGENT_LIMITS, type Ambient, type Persona } from "@/lib/agents/rules";
import { Button, ErrorLine, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 데모 가상 사용자(agents 모듈) — 가게 주인 화면. 사용자 풀(기본 50명 — 한 번에 만들기 또는 AI 초안), 평소 활동(하루 글 수·글당 반응·댓글),
 * 대본(JSON, 처음 열었을 때 보일 글), 시작·멈춤.
 * 움직이는 조건: 모듈 켬 + 데모 가게(운영자가 켬). 상태 줄에 지금 움직이는지와 멈춘 까닭을 보인다.
 */

type Row = { key: string; nickname: string; tags: string; tone: string };
const toRows = (personas: Persona[]): Row[] => personas.map((p) => ({ key: p.key, nickname: p.nickname, tags: p.tags.join(", "), tone: p.tone }));
const toPersonas = (rows: Row[]): Persona[] => {
  // 새로 더한 줄은 쓰지 않은 다음 번호로(키가 겹치면 저장이 막힘).
  let next = rows.reduce((max, r) => Math.max(max, Number(/^p(\d+)$/.exec(r.key)?.[1] ?? 0)), 0);
  return rows.filter((r) => r.nickname.trim()).map((r) => ({ key: r.key || `p${(next += 1)}`, nickname: r.nickname, tags: r.tags.split(/[,\s]+/).filter(Boolean), tone: r.tone }));
};
const BOARD_LABEL: Record<string, string> = { ideas: "아이디어 글·댓글", club: "게시판" };

export function AgentsAdmin() {
  const [status, setStatus] = useState<AgentStatusView | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [script, setScript] = useState("");
  const [count, setCount] = useState<number>(AGENT_LIMITS.defaultPool);
  const [interests, setInterests] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [ambient, setAmbient] = useState<Ambient | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const apply = (next: AgentStatusView) => {
    setStatus(next);
    setRows(toRows(next.personas));
    setScript(next.script.length ? JSON.stringify(next.script, null, 1) : "");
    setAmbient(next.ambient);
  };

  useEffect(() => {
    agentsApi.status().then((r) => apply(r.status), setError);
  }, []);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!status) return <ErrorLine error={error} />;
  const state = status.active ? "움직이는 중" : !status.moduleOn ? "모듈 꺼짐" : "멈춤 · 데모 가게가 아님";
  let parsed: unknown = null;
  try {
    parsed = script.trim() ? JSON.parse(script) : [];
  } catch {
    parsed = null;
  }

  return (
    <div className="space-y-5">
      <Section title="가상 사용자">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[14px]">
          <dt className="text-muted">상태</dt>
          <dd className={status.active ? "text-marigold" : ""}>{state}</dd>
          <dt className="text-muted">AI 글</dt>
          <dd>{status.aiReady ? "켜짐" : "꺼짐 · 대본과 반응만"}</dd>
          <dt className="text-muted">게시판</dt>
          <dd>{status.boards.map((b) => BOARD_LABEL[b]).join(" · ") || "없음"}</dd>
          <dt className="text-muted">대본</dt>
          <dd>{status.run ? `${Math.min(status.run.next, status.script.length)}/${status.script.length}줄` : `${status.script.length}줄 · 시작 전`}</dd>
          <dt className="text-muted">사용자</dt>
          <dd>{status.personas.length}명</dd>
          <dt className="text-muted">오늘 AI 글 · 반응</dt>
          <dd>
            {status.today}/{AGENT_LIMITS.perDay} · {status.reactsToday}/{AGENT_LIMITS.reactsPerDay}
          </dd>
          <dt className="text-muted">다음 평소 글</dt>
          <dd>{status.nextPostAt ? new Date(status.nextPostAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "—"} · 재료 {status.pool}</dd>
          <dt className="text-muted">기다리는 반응</dt>
          <dd>{status.queue}</dd>
        </dl>
        <div className="flex gap-2">
          <Button className="h-11 flex-1" disabled={busy || status.personas.length === 0} onClick={() => run(async () => apply((await agentsApi.start()).status))}>
            대본 처음부터
          </Button>
          <Button tone="quiet" className="h-11 flex-1" disabled={busy} onClick={() => run(async () => apply((await agentsApi.stop()).status))}>
            멈춤
          </Button>
        </div>
      </Section>

      <Section title="평소 활동">
        {ambient && (
          <div className="grid grid-cols-3 gap-2 text-[13px]">
            {(
              [
                ["postsPerDay", "하루 글", AGENT_LIMITS.postsPerDay],
                ["reactsPerPost", "글당 반응", AGENT_LIMITS.reactsPerPost],
                ["commentsPerPost", "글당 댓글", AGENT_LIMITS.commentsPerPost],
              ] as const
            ).map(([key, label, max]) => (
              <label key={key} className="space-y-1">
                <span className="text-muted">{label}</span>
                <input className={inputClass} type="number" min={0} max={max} value={ambient[key]} onChange={(e) => setAmbient({ ...ambient, [key]: Number(e.target.value) })} />
              </label>
            ))}
          </div>
        )}
        <Button className="h-10 w-full" disabled={busy || !ambient} onClick={() => run(async () => apply((await agentsApi.saveAmbient(ambient!)).status))}>
          저장
        </Button>
      </Section>

      <Section title={`사용자 ${rows.length}/${AGENT_LIMITS.personas}`}>
        <div className="flex flex-wrap items-end gap-2">
          <label className="w-24 space-y-1 text-[13px]">
            <span className="text-muted">몇 명</span>
            <input className={inputClass} type="number" min={1} max={AGENT_LIMITS.personas} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </label>
          <label className="min-w-0 flex-1 space-y-1 text-[13px]">
            <span className="text-muted">관심</span>
            <input className={inputClass} value={interests} placeholder="맛집, 운동, 중고거래" onChange={(e) => setInterests(e.target.value)} />
          </label>
          <Button
            className="h-12"
            disabled={busy || rows.length >= AGENT_LIMITS.personas}
            onClick={() => run(async () => apply((await agentsApi.generate(count, interests.split(/[,\s]+/).filter(Boolean))).status))}
          >
            만들기
          </Button>
          {status.aiReady && (
            <Button tone="quiet" className="h-12" disabled={busy} onClick={() => run(async () => setRows(toRows((await agentsApi.draftPersonas(Math.min(count, AGENT_LIMITS.personas))).personas)))}>
              AI 초안
            </Button>
          )}
        </div>
        <ul className="space-y-2">
          {(showAll ? rows : rows.slice(0, 10)).map((r, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.6fr)_auto] gap-2">
              <input className={`${inputClass} h-10 text-[14px]`} value={r.nickname} maxLength={AGENT_LIMITS.nickname} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, nickname: e.target.value } : y)))} />
              <input className={`${inputClass} h-10 text-[14px]`} value={r.tags} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, tags: e.target.value } : y)))} />
              <input className={`${inputClass} h-10 text-[14px]`} value={r.tone} maxLength={AGENT_LIMITS.tone} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, tone: e.target.value } : y)))} />
              <button aria-label="빼기" className="px-2 text-muted" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {rows.length > 10 && (
            <Button tone="quiet" className="h-10" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "접기" : `모두 보기 ${rows.length}`}
            </Button>
          )}
          {rows.length < AGENT_LIMITS.personas && (
            <Button tone="quiet" className="h-10" onClick={() => setRows((x) => [...x, { key: "", nickname: "", tags: "", tone: "" }])}>
              한 명 더하기
            </Button>
          )}
          <Button className="ml-auto h-10" disabled={busy} onClick={() => run(async () => apply((await agentsApi.savePersonas(toPersonas(rows))).status))}>
            저장
          </Button>
        </div>
      </Section>

      <Section title={`대본${Array.isArray(parsed) ? ` ${parsed.length}줄` : ""}`}>
        <textarea
          className={`${inputClass} min-h-72 py-3 font-mono text-[12px] leading-relaxed`}
          value={script}
          spellCheck={false}
          onChange={(e) => setScript(e.target.value)}
          placeholder={'[{"after":0,"persona":"p1","kind":"post","board":"ideas","ref":"a","text":"…"}]'}
        />
        {parsed === null && <p className="text-[13px] text-marigold">JSON 모양이 아니에요</p>}
        <div className="flex flex-wrap gap-2">
          {status.aiReady && (
            <Button tone="quiet" className="h-10" disabled={busy || status.personas.length === 0} onClick={() => run(async () => setScript(JSON.stringify((await agentsApi.draftScript()).script, null, 1)))}>
              AI 초안
            </Button>
          )}
          <Button className="ml-auto h-10" disabled={busy || parsed === null} onClick={() => run(async () => apply((await agentsApi.saveScript(parsed)).status))}>
            저장
          </Button>
        </div>
      </Section>
      <ErrorLine error={error} />
    </div>
  );
}
