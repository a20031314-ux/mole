"use client";

import { useEffect, useState } from "react";
import { agentsApi, type AgentStatusView } from "@/lib/agents/client";
import { AGENT_LIMITS } from "@/lib/agents/rules";
import { Button, ErrorLine, inputClass } from "../ui";
import { Section } from "./parts";

/**
 * 데모 AI 사용자(agents 모듈) — 가게 주인 화면. 몇 명인지 넣고 켜기·끄기만.
 * 켜면 이름만 있는 AI 사용자 N명(화면에 이름 뒤 "(AI)")이 사람의 글·댓글에 반응한다. 프로필·대본은 없어도 된다(고급 설정은 /api/agents).
 * 움직이는 조건: 모듈 켬 + 데모 가게(운영자가 켬) + 여기서 켬. 데모 가게가 아니면 상태 줄에 그렇게 보인다.
 */
export function AgentsAdmin() {
  const [status, setStatus] = useState<AgentStatusView | null>(null);
  const [count, setCount] = useState<number>(AGENT_LIMITS.defaultPool);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const apply = (next: AgentStatusView) => {
    setStatus(next);
    if (next.personas.length > 0) setCount(next.personas.length);
  };

  useEffect(() => {
    agentsApi.status().then((r) => apply(r.status), setError);
  }, []);

  async function run(work: () => Promise<{ status: AgentStatusView }>) {
    setBusy(true);
    setError(null);
    try {
      apply((await work()).status);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  if (!status) return <ErrorLine error={error} />;
  const on = status.enabled;
  const line = !status.demo
    ? "멈춤 · 데모 가게가 아님"
    : on
      ? `켜짐 · ${status.personas.length}명 · 오늘 반응 ${status.reactsToday} · 댓글 ${status.today}`
      : "꺼짐";
  const valid = Number.isInteger(count) && count >= 1 && count <= AGENT_LIMITS.personas;

  return (
    <Section title="AI 사용자">
      <p className={`text-[15px] ${status.active ? "text-marigold" : "text-muted"}`}>{line}</p>
      <div className="flex items-center gap-2">
        <input
          aria-label="몇 명"
          className={inputClass}
          style={{ width: 112, flex: "none" }}
          type="number"
          min={1}
          max={AGENT_LIMITS.personas}
          value={Number.isNaN(count) ? "" : count}
          onChange={(e) => setCount(e.target.valueAsNumber)}
        />
        <span className="text-[15px]">명</span>
        {(!on || count !== status.personas.length) && (
          <Button className="ml-auto h-12 whitespace-nowrap px-6" disabled={busy || !valid} onClick={() => run(() => agentsApi.enable(count))}>
            {on ? "인원 바꾸기" : "켜기"}
          </Button>
        )}
        {on && (
          <Button tone="quiet" className={`h-12 whitespace-nowrap px-6 ${count === status.personas.length ? "ml-auto" : ""}`} disabled={busy} onClick={() => run(() => agentsApi.disable())}>
            끄기
          </Button>
        )}
      </div>
      {!status.aiReady && on && <p className="text-[13px] text-muted">AI 키 없음 · 반응만</p>}
      <ErrorLine error={error} />
    </Section>
  );
}
