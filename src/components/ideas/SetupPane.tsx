"use client";

import { useEffect, useState } from "react";
import { roomApi, type RoomView } from "@/lib/ideas/client";
import {
  AGENT_SECRET,
  AGENT_WORKFLOW_PATH,
  SETUP_AUTHS,
  SETUP_MODELS,
  SETUP_STEPS,
  agentWorkflow,
  agentsMd,
  currentStep,
  githubLinks,
  setupState,
  structureIssueBody,
  suggestStructureUrl,
  type SetupStep,
} from "@/lib/ideas/setup";
import { copyText } from "@/lib/copy";
import { Button, Chip, inputClass } from "../ui";

/**
 * 방 시작 단계: ① 편집 환경 → ② 저장소 → ③ 데모 → ④ 구조도.
 * 끝났는지는 방 상태로 자동 확인(setup.ts). 저장소를 적으면 서버가 데모 주소·구조도를 알아서 준비(roomAuto.ts) —
 * 그동안과 웹훅을 기다리는 동안은 5초마다 다시 읽는다. 웹훅(push → 구조도 바로 고침, PR 추적)은 저장소 칸 안 "웹훅"에 접어 둔다 — 없어도 방을 열 때 10분에 한 번 새 커밋을 확인한다.
 * 지금 단계가 펼쳐져 있고, 다른 단계도 눌러서 열 수 있다. 다 끝나면 방이 이 화면을 치운다.
 */

const STEP_LABEL: Record<SetupStep, string> = { agent: "편집 환경", repo: "저장소", demo: "데모", structure: "구조도" };
const MODEL_LABEL: Record<(typeof SETUP_MODELS)[number], string> = { "claude-sonnet-5-5": "Sonnet 5.5", "claude-opus-5-5": "Opus 5.5" };
const AUTH_LABEL: Record<(typeof SETUP_AUTHS)[number], string> = { oauth: "구독 토큰", api: "API 키" };

type Props = { view: RoomView; busy: boolean; run: (work: () => Promise<unknown>) => void; reload: () => void };

export function SetupPane({ view, busy, run, reload }: Props) {
  const room = view.room;
  const input = { ...room, hasStructure: Boolean(view.structure) };
  const state = setupState(input);
  const now = currentStep(input);
  // null = 지금 단계를 따라감(단계가 끝나면 다음 단계가 펼쳐짐), "none" = 다 접음.
  const [open, setOpen] = useState<SetupStep | "none" | null>(null);
  const shown = open === null ? now : open === "none" ? null : open;
  const doneCount = SETUP_STEPS.filter((s) => state[s]).length;

  // 웹훅·배포를 기다리는 동안 자동 확인.
  const auto = room.setup.auto;
  // 서버가 아직 자동 준비를 시작하지 않았거나(방금 저장) 웹훅만 기다리는 동안. 도는 중(running)은 방 화면이 다시 읽는다.
  const waiting = Boolean(room.repo) && (auto.state === "" || (now === "repo" && auto.state === "done"));
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-10">
      <div className="flex items-center gap-3">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-line">
          <div className="h-full bg-marigold transition-all" style={{ width: `${(doneCount / SETUP_STEPS.length) * 100}%` }} />
        </div>
        <span className="text-[13px] tabular-nums text-muted">
          {doneCount} / {SETUP_STEPS.length}
        </span>
      </div>
      <ol className="divide-y divide-line rounded-2xl border border-line bg-surface">
        {SETUP_STEPS.map((step, i) => {
          const done = state[step];
          const isOpen = shown === step;
          return (
            <li key={step}>
              <button className="flex min-h-14 w-full items-center gap-3 px-4 text-start" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "none" : step)}>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] ${
                    done ? "bg-marigold text-night" : step === now ? "border-2 border-marigold font-semibold text-marigold" : "border border-line text-muted"
                  }`}
                >
                  {done ? (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden>
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <span className={`flex-1 text-[15px] ${step === now ? "font-semibold" : done ? "" : "text-muted"}`}>{STEP_LABEL[step]}</span>
                <span className="truncate text-[13px] text-muted">{summary(step, view)}</span>
              </button>
              {isOpen && (
                <div className="space-y-4 px-4 pb-5">
                  {step === "agent" && <AgentStep view={view} busy={busy} run={run} />}
                  {step === "repo" && <RepoStep view={view} busy={busy} run={run} reload={reload} />}
                  {step === "demo" && <DemoStep view={view} busy={busy} run={run} />}
                  {step === "structure" && <StructureStep view={view} busy={busy} run={run} />}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button className="mx-auto block h-11 px-3 text-[13px] text-muted underline" disabled={busy} onClick={() => run(() => roomApi.setup(view.card.id, { skip: true }))}>
        코드 없는 프로젝트
      </button>
    </div>
  );
}

function summary(step: SetupStep, view: RoomView): string {
  const room = view.room;
  if (step === "agent") return room.setup.agent === "claude" ? `Claude · ${MODEL_LABEL[room.setup.model]}` : room.setup.agent === "none" ? "없음" : "";
  const auto = room.setup.auto;
  const running = auto.state === "running" || (Boolean(room.repo) && auto.state === "");
  if (step === "repo") return room.repo ? (room.setup.repoOkAt || room.setup.hookAt ? room.repo : running ? "확인 중" : auto.error === "REPO_NO_ACCESS" ? "읽을 수 없음" : "") : "";
  if (step === "demo") return room.demoUrl === "self" ? "이 서비스" : room.demoUrl ? host(room.demoUrl) : running ? "찾는 중" : room.setup.repoOkAt ? "배포 없음" : "";
  if (step === "structure") {
    if (view.structure) return `기능 ${view.structure.features.length} · 화면 ${view.structure.screens.length}`;
    return running ? "만드는 중" : auto.state === "failed" ? (AUTO_ERROR[auto.error] ?? "실패") : "";
  }
  return "";
}

const AUTO_ERROR: Record<string, string> = {
  REPO_NO_ACCESS: "저장소를 읽을 수 없음",
  AI_NOT_SET: "AI 키 없음",
  AI_LIMIT: "오늘 만들기 한도 다 씀",
  AI_FAILED: "만들기 실패",
  STRUCTURE_EMPTY: "읽을 코드 없음",
};

/** 자동 준비 상태 한 줄 + 다시 버튼. */
function AutoLine({ view, busy, run, rebuild = false }: StepProps & { rebuild?: boolean }) {
  const auto = view.room.setup.auto;
  if (!view.room.repo) return null;
  const running = auto.state === "running" || auto.state === "";
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <span className={`flex-1 ${auto.state === "failed" ? "text-ink" : "text-muted"}`}>
        {running ? (rebuild ? "구조도 만드는 중" : "저장소 읽는 중") : auto.state === "failed" ? (AUTO_ERROR[auto.error] ?? "실패") : auto.source === "ai" && rebuild ? "AI가 코드로 만든 구조도" : auto.source === "code" && rebuild ? "코드 구조에서 뽑은 구조도" : auto.source === "file" && rebuild ? "저장소의 structure.json" : ""}
      </span>
      {!running && (
        <button className="h-9 shrink-0 text-marigold disabled:opacity-40" disabled={busy} onClick={() => run(() => roomApi.auto(view.card.id, rebuild))}>
          {rebuild && view.structure ? "다시 만들기" : "다시"}
        </button>
      )}
    </div>
  );
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

type StepProps = { view: RoomView; busy: boolean; run: (work: () => Promise<unknown>) => void };

function AgentStep({ view, busy, run }: StepProps) {
  const id = view.card.id;
  const { agent, model, auth } = view.room.setup;
  return (
    <>
      <div className="grid gap-2">
        <Pick on={agent === "claude"} title="Claude Code" sub="GitHub Actions" disabled={busy} onClick={() => run(() => roomApi.setup(id, { agent: "claude" }))} />
        <Pick on={agent === "none"} title="에이전트 없음" disabled={busy} onClick={() => run(() => roomApi.setup(id, { agent: "none" }))} />
      </div>
      {agent === "claude" && (
        <>
          <div className="space-y-2">
            <span className="block text-[13px] text-muted">모델</span>
            <div className="flex gap-2">
              {SETUP_MODELS.map((m) => (
                <Chip key={m} on={model === m} onClick={() => run(() => roomApi.setup(id, { model: m }))}>
                  {MODEL_LABEL[m]}
                </Chip>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <span className="block text-[13px] text-muted">인증</span>
            <div className="flex gap-2">
              {SETUP_AUTHS.map((a) => (
                <Chip key={a} on={auth === a} onClick={() => run(() => roomApi.setup(id, { auth: a }))}>
                  {AUTH_LABEL[a]}
                </Chip>
              ))}
            </div>
            {auth === "oauth" && (
              <div className="rounded-xl border border-line p-3 text-[13px]">
                <Row label="터미널" value="claude setup-token" />
              </div>
            )}
          </div>
          <FileBox path="AGENTS.md" text={agentsMdOf(view)} repo={view.room.repo} />
        </>
      )}
    </>
  );
}

function RepoStep({ view, busy, run, reload }: StepProps & { reload: () => void }) {
  const id = view.card.id;
  const room = view.room;
  const [repo, setRepo] = useState(room.repo);
  const links = room.repo ? githubLinks(room.repo) : null;
  return (
    <>
      <div className="flex gap-2">
        <input className={`${inputClass} flex-1`} value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" aria-label="저장소" />
        <Button tone={room.repo ? "quiet" : "primary"} className="h-12" disabled={busy || !repo.trim() || repo.trim() === room.repo} onClick={() => run(() => roomApi.repo(id, repo))}>
          저장
        </Button>
      </div>
      <AutoLine view={view} busy={busy} run={run} />
      {view.room.setup.auto.error === "REPO_NO_ACCESS" && <p className="text-[13px] text-muted">비공개 저장소 · 서버 GITHUB_TOKEN 필요</p>}
      {links && (
        <details className="space-y-3">
          <summary className="flex h-10 cursor-pointer list-none items-center justify-between text-[13px] text-muted">
            <span>웹훅</span>
            <span>{room.setup.hookAt ? "연결됨" : "선택"}</span>
          </summary>
          <div className="space-y-2 rounded-xl border border-line p-3 text-[13px]">
            <Row label="웹훅" value={room.webhookUrl} />
            <Row label="비밀 값" value={room.secret} />
            <div className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-muted">이벤트</span>
              <span className="flex-1">{room.setup.agent === "claude" ? "Pushes · Pull requests · Deployment statuses · Issues · Issue comments" : "Pushes · Pull requests · Deployment statuses"}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-16 shrink-0 text-muted">형식</span>
              <span className="flex-1">application/json</span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-marigold text-[15px] font-semibold text-night" href={links.hooks} target="_blank" rel="noreferrer">
              GitHub 웹훅 추가
            </a>
            <button className="h-11 px-2 text-[13px] text-muted" onClick={reload}>
              {room.setup.hookAt ? "연결됨" : "확인"}
            </button>
          </div>
        </details>
      )}
      {links && (
        <>
          {room.setup.agent === "claude" && (
            <div className="space-y-3">
              <span className="block text-[13px] text-muted">에이전트</span>
              <FileBox path="AGENTS.md" text={agentsMdOf(view)} repo={room.repo} />
              <FileBox path={AGENT_WORKFLOW_PATH} text={agentWorkflow(room.setup.model, room.setup.auth)} repo={room.repo} />
              <div className="flex flex-wrap gap-2 text-[13px]">
                <a className="inline-flex h-10 items-center rounded-full border border-line px-4" href={links.secrets} target="_blank" rel="noreferrer">
                  Secrets · {AGENT_SECRET[room.setup.auth]}
                </a>
                <a className="inline-flex h-10 items-center rounded-full border border-line px-4" href="https://github.com/apps/claude" target="_blank" rel="noreferrer">
                  Claude GitHub App
                </a>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}

function DemoStep({ view, busy, run }: StepProps) {
  const id = view.card.id;
  const saved = view.room.demoUrl;
  const [url, setUrl] = useState(saved === "self" ? "" : saved);
  return (
    <>
      <a className="block text-[13px] text-marigold" href="https://vercel.com/new" target="_blank" rel="noreferrer">
        Vercel에서 배포
      </a>
      <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" inputMode="url" aria-label="데모 주소" />
      <div className="flex gap-2">
        <Button className="h-11 flex-1" disabled={busy || !url.trim() || url.trim() === saved} onClick={() => run(() => roomApi.demo(id, url.trim()))}>
          저장
        </Button>
        <Button tone="quiet" className="h-11" disabled={busy} onClick={() => run(() => roomApi.demo(id, "self"))}>
          이 서비스
        </Button>
      </div>
    </>
  );
}

function StructureStep({ view, busy, run }: StepProps) {
  const id = view.card.id;
  const room = view.room;
  const [url, setUrl] = useState(room.structureUrl && room.structureUrl !== "self" && room.structureUrl !== "auto" ? room.structureUrl : suggestStructureUrl(room.repo));
  return (
    <>
      <AutoLine view={view} busy={busy} run={run} rebuild />
      {room.setup.agent === "claude" && room.repo && (
        <a
          className="inline-flex h-11 w-full items-center justify-center rounded-full border border-marigold text-[15px] font-semibold text-marigold"
          href={githubLinks(room.repo).issue("구조도 만들기", structureIssueBody())}
          target="_blank"
          rel="noreferrer"
        >
          Claude에게 맡기기
        </a>
      )}
      <input className={`${inputClass} font-mono text-[13px]`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://raw.githubusercontent.com/…/structure.json" aria-label="구조도 주소" />
      <div className="flex gap-2">
        <Button className="h-11 flex-1" disabled={busy || !url.trim()} onClick={() => run(() => roomApi.structureUrl(id, url.trim()))}>
          가져오기
        </Button>
        <Button tone="quiet" className="h-11" disabled={busy} onClick={() => run(() => roomApi.structureUrl(id, "self"))}>
          이 서비스
        </Button>
      </div>
    </>
  );
}

function agentsMdOf(view: RoomView): string {
  return agentsMd({ title: view.card.title, problem: view.card.problem, roles: view.card.roles, paths: view.room.paths });
}

function Pick({ on, title, sub, disabled, onClick }: { on: boolean; title: string; sub?: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-14 items-center gap-3 rounded-xl border px-4 text-start ${on ? "border-marigold bg-marigold/10" : "border-line"}`}
    >
      <span className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? "border-marigold bg-marigold" : "border-line"}`} aria-hidden />
      <span className="flex flex-col">
        <span className={`text-[15px] ${on ? "font-semibold" : ""}`}>{title}</span>
        {sub && <span className="text-[13px] text-muted">{sub}</span>}
      </span>
    </button>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-muted">{label}</span>
      <code className="min-w-0 flex-1 truncate">{value}</code>
      <CopyButton text={value} />
    </div>
  );
}

function CopyButton({ text, label = "복사" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="shrink-0 text-[13px] text-marigold"
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }
      }}
    >
      {done ? "복사됨" : label}
    </button>
  );
}

/** 저장소에 넣을 파일 한 개: 이름 · 복사 · (저장소가 있으면) GitHub에서 바로 만들기 + 내용 미리 보기. */
export function FileBox({ path, text, repo }: { path: string; text: string; repo: string }) {
  const [open, setOpen] = useState(false);
  const create = repo ? `${githubLinks(repo).newFile(path)}&value=${encodeURIComponent(text)}` : "";
  return (
    <div className="rounded-xl border border-line bg-night/40">
      <div className="flex items-center gap-3 px-3 py-2 text-[13px]">
        <button className="min-w-0 flex-1 truncate text-start font-mono" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {path}
        </button>
        <CopyButton text={text} />
        {create && (
          <a className="shrink-0 text-marigold" href={create} target="_blank" rel="noreferrer">
            만들기
          </a>
        )}
      </div>
      {open && <pre className="max-h-56 overflow-auto whitespace-pre border-t border-line px-3 py-2 text-[12px] leading-relaxed text-muted">{text}</pre>}
    </div>
  );
}
