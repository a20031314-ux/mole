"use client";

import { useEffect, useState } from "react";
import { roomApi, type RoomView } from "@/lib/ideas/client";
import { keysApi, type KeysView } from "@/lib/ideas/keysClient";
import {
  LAUNCH_MODULES,
  PATH_LABEL,
  PATH_OF,
  REPO_STAGES,
  STAGE_LABEL,
  checklistProgress,
  defaultModules,
  launchChecklist,
  launchIssue,
  stageNow,
  type LaunchPath,
  type RepoStage,
} from "@/lib/ideas/launch";
import {
  AGENT_WORKFLOW_PATH,
  agentWorkflow,
  githubLinks,
} from "@/lib/ideas/setup";
import { Button, Chip } from "../ui";

/**
 * 방 "만들기 › 출시" — 저장소 진단(구상 · 제작 중 · 웹만 · 앱) → 그 단계의 길 → 출시 체크리스트.
 * 진단은 서버(roomAuto.ts runDiagnose, AI 없음), 길과 체크리스트는 launch.ts 순수 함수.
 * 코드를 쓰는 길(뼈대·모듈·감싸기)은 @claude 이슈 화면을 채워 연다 — 시작 단계에서 Claude Code를 고른 방만.
 * 진단이 틀렸으면 단계 줄을 눌러 다른 길을 고른다(저장하지 않음).
 */

type Props = {
  view: RoomView;
  busy: boolean;
  run: (work: () => Promise<unknown>) => void;
  reload: () => void;
  onDemo: () => void;
  onStart: () => void;
  /** 체크리스트 "API 키" → 만들기 › 키. */
  onKeys: () => void;
};

export function LaunchPane({
  view,
  busy,
  run,
  reload,
  onDemo,
  onStart,
  onKeys,
}: Props) {
  const room = view.room;
  const diag = room.setup.launch;
  const detected: RepoStage | null = diag ? stageNow(diag, room.demoUrl) : null;
  const [picked, setPicked] = useState<RepoStage | null>(null);
  const stage = picked ?? detected;
  const [modules, setModules] = useState<string[] | null>(null);
  const chosen = modules ?? (diag ? defaultModules(diag) : []);
  // 키 줄: 저장해 둔 찾기 결과 + Vercel·GitHub에 들어 있나(저장소를 다시 훑지 않음).
  const [keys, setKeys] = useState<KeysView["summary"] | null>(null);
  const cardId = view.card.id;
  useEffect(() => {
    if (!room.repo) return;
    let alive = true;
    keysApi
      .summary(cardId)
      .then((r) => alive && setKeys(r.summary))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cardId, room.repo]);
  const items = launchChecklist({
    keys,
    repo: room.repo,
    repoOk: room.setup.repoOkAt > 0 || room.setup.hookAt > 0,
    demoUrl: room.demoUrl,
    hasStructure: Boolean(view.structure),
    diag,
  });
  const progress = checklistProgress(items);

  // 진단을 기다리는 동안 5초마다 다시 읽음.
  const waiting = Boolean(room.repo) && !diag;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [waiting, reload]);

  if (!room.repo) {
    return (
      <div className="min-h-0 flex-1 px-4 pb-10">
        <Button className="h-11 w-full" onClick={onStart}>
          저장소 연결
        </Button>
      </div>
    );
  }

  const path: LaunchPath | null = stage ? PATH_OF[stage] : null;
  const claude = room.setup.agent === "claude";
  const issueUrl = (p: Exclude<LaunchPath, "connect">) => {
    if (!diag) return "";
    const issue = launchIssue(p, {
      repo: room.repo,
      title: view.card.title,
      problem: view.card.problem,
      diag,
      demoUrl: room.demoUrl === "self" ? "" : room.demoUrl,
      modules: chosen,
    });
    return githubLinks(room.repo).issue(issue.title, issue.body);
  };

  return (
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-10">
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="flex-1 text-[13px] text-muted">진단</h3>
          <button
            className="h-9 px-2 text-[13px] text-muted underline"
            disabled={busy}
            onClick={() => run(() => roomApi.launch(view.card.id))}
          >
            다시
          </button>
        </div>
        <ol className="grid grid-cols-4 gap-1.5" aria-label="단계">
          {REPO_STAGES.map((s) => (
            <li key={s}>
              <button
                className={`flex h-11 w-full items-center justify-center rounded-xl border text-[14px] ${
                  s === stage
                    ? "border-marigold bg-marigold/15 font-semibold text-marigold"
                    : "border-line text-muted"
                }`}
                aria-pressed={s === stage}
                onClick={() => setPicked(s === detected ? null : s)}
              >
                {STAGE_LABEL[s]}
                {s === detected && picked && picked !== detected ? " ·" : ""}
              </button>
            </li>
          ))}
        </ol>
        {!diag && <p className="text-[13px] text-muted">진단 중</p>}
        {diag && (diag.stack.length > 0 || diag.code > 0) && (
          <div className="flex flex-wrap gap-1.5 text-[13px]">
            {diag.stack.map((s) => (
              <span
                key={s}
                className="rounded-full border border-line px-2.5 py-1"
              >
                {s}
              </span>
            ))}
            <span className="rounded-full border border-line px-2.5 py-1 text-muted tabular-nums">
              코드 {diag.code}
            </span>
            {diag.engine && (
              <span className="rounded-full border border-marigold px-2.5 py-1 text-marigold">
                엔진 앱
              </span>
            )}
          </div>
        )}
      </section>

      {diag && path && (
        <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <h3 className="text-[15px] font-semibold">{PATH_LABEL[path]}</h3>
          {(path === "modules" || path === "scaffold") && (
            <div className="flex flex-wrap gap-2" aria-label="모듈">
              {LAUNCH_MODULES.map((m) => {
                const has = diag.has.includes(m.id) && path === "modules";
                return has ? (
                  <span
                    key={m.id}
                    className="rounded-full border border-line px-3.5 py-1.5 text-[14px] text-muted line-through"
                  >
                    {m.label}
                  </span>
                ) : (
                  <Chip
                    key={m.id}
                    on={chosen.includes(m.id)}
                    onClick={() =>
                      setModules(
                        chosen.includes(m.id)
                          ? chosen.filter((x) => x !== m.id)
                          : [...chosen, m.id],
                      )
                    }
                  >
                    {m.label}
                  </Chip>
                );
              })}
            </div>
          )}
          {path === "wrap" && room.demoUrl && room.demoUrl !== "self" && (
            <p className="truncate font-mono text-[13px] text-muted">
              {room.demoUrl}
            </p>
          )}
          {path === "connect" ? (
            <Button className="h-11 w-full" onClick={onDemo}>
              데모
            </Button>
          ) : !claude ? (
            <Button
              className="h-11 w-full"
              disabled={busy}
              onClick={() =>
                run(() => roomApi.setup(view.card.id, { agent: "claude" }))
              }
            >
              Claude Code 연결
            </Button>
          ) : (
            <>
              {!diag.agent && (
                <div className="flex flex-wrap gap-2 text-[13px]">
                  <a
                    className="inline-flex h-10 items-center rounded-full border border-line px-4"
                    href={`${githubLinks(room.repo).newFile(AGENT_WORKFLOW_PATH)}&value=${encodeURIComponent(agentWorkflow(room.setup.model))}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    워크플로 파일
                  </a>
                  <a
                    className="inline-flex h-10 items-center rounded-full border border-line px-4"
                    href={githubLinks(room.repo).secrets}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Secrets
                  </a>
                  <a
                    className="inline-flex h-10 items-center rounded-full border border-line px-4"
                    href="https://github.com/apps/claude"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Claude GitHub App
                  </a>
                </div>
              )}
              <a
                className={`inline-flex h-11 w-full items-center justify-center rounded-full bg-marigold text-[15px] font-semibold text-night ${
                  path === "modules" && chosen.length === 0
                    ? "pointer-events-none opacity-40"
                    : ""
                }`}
                href={issueUrl(path)}
                target="_blank"
                rel="noreferrer"
              >
                @claude에게 맡기기
              </a>
            </>
          )}
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center gap-3">
          <h3 className="flex-1 text-[13px] text-muted">출시 체크리스트</h3>
          <span className="text-[13px] tabular-nums text-muted">
            {progress.done} / {progress.total}
          </span>
        </div>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {items.map((item) => (
            <li key={item.id} className="flex min-h-12 items-center gap-3 px-4">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] ${item.state === "done" ? "bg-marigold text-night" : "border border-line text-muted"}`}
                aria-label={item.state === "done" ? "끝남" : "남음"}
              >
                {item.state === "done" ? (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.6}
                    aria-hidden
                  >
                    <path d="M5 12l5 5 9-10" />
                  </svg>
                ) : null}
              </span>
              <span
                className={`flex-1 text-[15px] ${item.state === "done" ? "text-muted" : ""}`}
              >
                {item.label}
              </span>
              {item.id === "keys" && (
                <button className="text-[13px] text-marigold" onClick={onKeys}>
                  {keys && keys.todo > 0 ? `${keys.todo}개 남음` : "열기"}
                </button>
              )}
              {item.state === "todo" && item.by === "you" && item.link && (
                <a
                  className="text-[13px] text-marigold"
                  href={item.link}
                  target="_blank"
                  rel="noreferrer"
                >
                  열기
                </a>
              )}
              {item.state === "todo" && item.optional && (
                <span className="text-[13px] text-muted">선택</span>
              )}
              {item.state === "todo" &&
                item.by === "claude" &&
                item.path &&
                (item.path !== path || item.modules) && (
                  <button
                    className="text-[13px] text-marigold"
                    onClick={() => {
                      if (item.path !== path) setPicked(stageOfPath(item.path!));
                      // 결제처럼 모듈이 정해진 줄은 그 모듈 칩을 같이 켬(이미 있는 것은 빼고).
                      if (item.modules) {
                        const add = item.modules.filter(
                          (id) => !diag?.has.includes(id) && !chosen.includes(id),
                        );
                        if (add.length) setModules([...chosen, ...add]);
                      }
                    }}
                  >
                    {PATH_LABEL[item.path]}
                  </button>
                )}
              {item.state === "todo" && item.by === "auto" && (
                <span className="text-[13px] text-muted">자동</span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

const stageOfPath = (p: LaunchPath): RepoStage =>
  (Object.keys(PATH_OF) as RepoStage[]).find((s) => PATH_OF[s] === p) ?? "app";
