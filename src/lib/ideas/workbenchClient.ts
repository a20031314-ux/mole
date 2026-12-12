import { postAction } from "@community/core/api.ts";
import type { CoordItem, ProjectStatus, Runner, Thread, ThreadSummary, Workflow } from "./workbench";

/** 앱 → /api/ideas/workbench(엔진). 동작 설명은 app/api/ideas/workbench/route.ts 머리 주석. */
const call = <T>(action: string, body: Record<string, unknown>) => postAction<T>("/api/ideas/workbench", { action, ...body });

export type CoordView = CoordItem & { name: string };
export type WorkbenchView = {
  threads: ThreadSummary[];
  coord: CoordView[];
  workflow: Workflow;
  status: ProjectStatus;
  runner: Runner;
  me: string;
  names: Record<string, string>;
};
export type ThreadView = Omit<Thread, "pending"> & { pending: { due: number } | null };

export const workbenchApi = {
  get: (id: string) => call<WorkbenchView>("get", { id }),
  thread: (id: string, thread: string) => call<{ thread: ThreadView; names: Record<string, string> }>("thread", { id, thread }),
  coordSay: (id: string, text: string) => call<{ threads: string[] }>("coord.say", { id, text }),
  newThread: (id: string, title: string, role: string) => call<{ thread: ThreadView }>("thread.new", { id, title, role }),
  say: (id: string, thread: string, text: string) => call<{ thread: ThreadView }>("thread.say", { id, thread, text }),
  decide: (id: string, thread: string, yes: boolean) => call<{ thread: ThreadView }>("thread.decide", { id, thread, yes }),
  close: (id: string, thread: string) => call<{ thread: ThreadView }>("thread.close", { id, thread }),
  status: (ids: string[]) => call<{ status: Record<string, ProjectStatus> }>("status", { ids }),
  seen: (id: string, named: boolean) => call<{ ok: true }>("seen", { id, named }),
};
