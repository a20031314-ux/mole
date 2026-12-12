/**
 * 에이전트 작업 공간 — 사람·카드마다 이름 붙은 지속 샌드박스(Vercel Sandbox) 하나.
 * 파일은 세션이 끝나도 남고(persistent), 다음 SDK 호출에서 저절로 다시 켜진다. Claude Code 대화 기록(~/.claude)도
 * 남으니 두 번째 차례부터 `--continue`로 이어 간다.
 *
 * 자격(운영자): Vercel에 배포하면 OIDC 토큰이 저절로 들어온다. 로컬은 `vercel env pull`(VERCEL_OIDC_TOKEN).
 * 테스트·로컬 확인은 setRunnerForTest로 가짜 작업 공간을 끼운다.
 */

import { LOG_DIR, prepareScript, turnScript } from "../agent/chat.ts";

export type AgentRunner = {
  /** 이 서버에서 작업 공간을 만들 수 있나. */
  ready(): boolean;
  /** 없으면 만들고 저장소·브랜치·Claude Code를 준비한다(있으면 브랜치만 맞춤). */
  prepare(name: string, env: Record<string, string>): Promise<{ ok: true } | { ok: false; error: string }>;
  /** 차례 하나를 뒤에서 돌린다(바로 돌아옴). 결과는 logPath에 줄로 쌓인다. */
  start(name: string, env: Record<string, string>): Promise<{ ok: true } | { ok: false; error: string }>;
  /** logPath의 offset 바이트부터. 파일이 없으면 null. 도는 중이면 작업 공간 시간을 늘린다. */
  read(name: string, path: string, offset: number, running: boolean): Promise<string | null>;
  /** 작업 공간을 끈다(파일은 남음 — 다시 쓰면 켜짐). */
  stop(name: string): Promise<void>;
};

const SESSION_MS = 45 * 60_000;

async function sandboxSdk() {
  return import("@vercel/sandbox");
}

const vercelRunner: AgentRunner = {
  ready() {
    // Vercel 배포(OIDC) 또는 로컬에서 받은 토큰.
    return Boolean(process.env.VERCEL || process.env.VERCEL_OIDC_TOKEN);
  },
  async prepare(name, env) {
    try {
      const { Sandbox } = await sandboxSdk();
      const sandbox = await Sandbox.getOrCreate({ name, persistent: true, timeout: SESSION_MS, resources: { vcpus: 2 } });
      const run = await sandbox.runCommand({ cmd: "bash", args: ["-c", prepareScript()], env });
      if (run.exitCode !== 0) {
        const err = (await run.stderr()).trim().split("\n").slice(-2).join(" ");
        return { ok: false, error: err.slice(0, 200) || `준비 실패(${run.exitCode})` };
      }
      return { ok: true };
    } catch (error) {
      console.error("[agentRunner] prepare", error);
      return { ok: false, error: error instanceof Error ? error.message.slice(0, 200) : "준비 실패" };
    }
  },
  async start(name, env) {
    try {
      const { Sandbox } = await sandboxSdk();
      const sandbox = await Sandbox.get({ name, resume: true });
      await sandbox.runCommand({ cmd: "bash", args: ["-c", `mkdir -p ${LOG_DIR}`] });
      await sandbox.runCommand({ cmd: "bash", args: ["-c", turnScript()], env, detached: true });
      return { ok: true };
    } catch (error) {
      console.error("[agentRunner] start", error);
      return { ok: false, error: error instanceof Error ? error.message.slice(0, 200) : "시작 실패" };
    }
  },
  async read(name, path, offset, running) {
    const { Sandbox } = await sandboxSdk();
    const sandbox = await Sandbox.get({ name });
    if (running) await sandbox.extendTimeout(10 * 60_000).catch(() => {});
    const buffer = await sandbox.readFileToBuffer({ path });
    if (!buffer) return null;
    return buffer.subarray(offset).toString("utf8");
  },
  async stop(name) {
    try {
      const { Sandbox } = await sandboxSdk();
      const sandbox = await Sandbox.get({ name });
      await sandbox.stop();
    } catch (error) {
      console.error("[agentRunner] stop", error);
    }
  },
};

let override: AgentRunner | null = null;

export function agentRunner(): AgentRunner {
  return override ?? vercelRunner;
}

export function setRunnerForTest(runner: AgentRunner | null): void {
  override = runner;
}
