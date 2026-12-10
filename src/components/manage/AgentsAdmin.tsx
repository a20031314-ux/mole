"use client";

import { useEffect, useState } from "react";
import { agentsApi, type AgentStatusView } from "@/lib/agents/client";
import { AGENT_LIMITS, type Persona } from "@/lib/agents/rules";
import { Button, ErrorLine, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 데모 가상 사용자(agents 모듈) — 가게 주인 화면. 페르소나(이름 · 관심 태그 · 말투)와 대본(JSON)을 저장하고, 시작·멈춤.
 * 움직이는 조건: 모듈 켬 + 데모 가게(운영자가 켬). 상태 줄에 지금 움직이는지와 멈춘 까닭을 보인다.
 */

type Row = { key: string; nickname: string; tags: string; tone: string };
const toRows = (personas: Persona[]): Row[] => personas.map((p) => ({ key: p.key, nickname: p.nickname, tags: p.tags.join(", "), tone: p.tone }));
const toPersonas = (rows: Row[]): Persona[] =>
  rows.filter((r) => r.nickname.trim()).map((r, i) => ({ key: r.key || `p${i + 1}`, nickname: r.nickname, tags: r.tags.split(/[,\s]+/).filter(Boolean), tone: r.tone }));
const BOARD_LABEL: Record<string, string> = { ideas: "아이디어 글·댓글", club: "게시판" };

export function AgentsAdmin() {
  const [status, setStatus] = useState<AgentStatusView | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [script, setScript] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const apply = (next: AgentStatusView) => {
    setStatus(next);
    setRows(toRows(next.personas));
    setScript(next.script.length ? JSON.stringify(next.script, null, 1) : "");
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
          <dt className="text-muted">오늘 쓴 글</dt>
          <dd>
            {status.today}/{AGENT_LIMITS.perDay}
          </dd>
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

      <Section title={`페르소나 ${rows.length}/${AGENT_LIMITS.personas}`}>
        <ul className="space-y-3">
          {rows.map((r, i) => (
            <li key={i} className="space-y-2 rounded-xl border border-line p-3">
              <div className="flex gap-2">
                <input className={`${inputClass} flex-1`} value={r.nickname} maxLength={AGENT_LIMITS.nickname} placeholder="김가온 · 경영" onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, nickname: e.target.value } : y)))} />
                <Button tone="quiet" className="h-12 px-4" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                  빼기
                </Button>
              </div>
              <input className={inputClass} value={r.tags} placeholder="마케팅, 기획" onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, tags: e.target.value } : y)))} />
              <input className={inputClass} value={r.tone} maxLength={AGENT_LIMITS.tone} placeholder="현실적인 질문을 잘 던지는 존댓말" onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, tone: e.target.value } : y)))} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          {rows.length < AGENT_LIMITS.personas && (
            <Button tone="quiet" className="h-10" onClick={() => setRows((x) => [...x, { key: "", nickname: "", tags: "", tone: "" }])}>
              더하기
            </Button>
          )}
          {status.aiReady && (
            <Button tone="quiet" className="h-10" disabled={busy} onClick={() => run(async () => setRows(toRows((await agentsApi.draftPersonas()).personas)))}>
              AI 초안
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
