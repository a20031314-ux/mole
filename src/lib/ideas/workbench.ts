/**
 * 에이전트 작업 공간 — "일하는 엔진"(고정)과 "보이는 화면·일하는 방식"(편집)을 나눈다. 순수 함수만(서버·화면 공용).
 *
 *   고정되는 바닥(엔진, 여기 + server/workbenchStore.ts + /api/ideas/workbench):
 *     스레드 = 에이전트 세션 하나(세션 id·역할·차례·결과물). 코디네이터 = 스레드를 만들고 지켜보는 대화.
 *     모든 블록(코디네이터·스레드 목록·스레드·결과물·상태창, 직접 코드의 mole.threads())은 같은 API만 쓴다.
 *   바꿀 수 있는 층(공간 문서 lib/ideas/space.ts에 같이 저장 — 판마다 기록, 기본 템플릿으로 되돌리기, 템플릿으로 저장):
 *     배치 = 공간 블록, 일하는 방식 = Workflow(역할·언제 사람에게 묻나·무엇이 저절로 스레드가 되나), 새 블록 = ✦ 만들기.
 *
 * 차례: 사람이 스레드에 말하면 pending(끝날 시각)을 걸고 "작업 중". 읽을 때 시각이 지났으면 settle이 답·결과물을 붙인다.
 *   답은 실행기(runner)가 낸다 — "ai"(ANTHROPIC_API_KEY, 서버가 Messages API로 역할 지시와 함께) 또는 "mock"(키 없음 — 정해진 연습 답).
 *   "claude" = 말한 사람이 방 "에이전트"에 연결돼 있으면(lib/agent/chat.ts — 저장소·작업 공간·Claude Code) 그 세션에 차례를 보내고,
 *   차례가 끝나면 그 사이 줄(글·도구)로 답·결과물(작업 브랜치)을 붙인다 — agentPrompt·agentResult.
 */

export type Clean<T> = { ok: true; value: T } | { ok: false; error: string };

export const WB_LIMITS = {
  threads: 40,
  items: 200,
  coordItems: 200,
  text: 2000,
  title: 40,
  roles: 6,
  roleNote: 160,
  outputs: 12,
  /** 한 번 말에서 코디네이터가 나누는 일 수. */
  split: 3,
  /** 연습 실행기가 "작업 중"으로 있는 시간. */
  mockMs: 6000,
  /** 이 안에 화면을 본 사람만 "지금" 셈. */
  seenMs: 120_000,
  /** 하루 차례(가게·카드). */
  turnsPerDay: 200,
} as const;

/* ── 일하는 방식(편집 층) ─────────────────────────── */

export type Role = { id: string; name: string; note: string };
/** 언제 사람에게 묻나 — 매 결과물 전 · 되돌릴 수 없는 일(합치기·배포·지우기)만 · 묻지 않음. */
export type AskPolicy = "always" | "irreversible" | "never";
export type Workflow = {
  roles: Role[];
  ask: AskPolicy;
  /** 무엇이 저절로 스레드가 되나. */
  auto: { coordinator: boolean; requests: boolean; meeting: boolean };
};

export const DEFAULT_ROLES: Role[] = [
  { id: "dev", name: "개발자", note: "코드를 고치고 PR을 올린다" },
  { id: "designer", name: "디자이너", note: "화면 시안을 캔버스로 그린다" },
  { id: "reviewer", name: "리뷰어", note: "PR을 읽고 고칠 곳을 짚는다" },
];

export function defaultWorkflow(): Workflow {
  return { roles: DEFAULT_ROLES.map((r) => ({ ...r })), ask: "irreversible", auto: { coordinator: true, requests: false, meeting: false } };
}

export const ASK_LABEL: Record<AskPolicy, string> = { always: "결과물마다", irreversible: "되돌릴 수 없는 일만", never: "묻지 않음" };
export const AUTO_LABEL: Record<keyof Workflow["auto"], string> = { coordinator: "코디네이터에게 맡긴 일", requests: "새 요청", meeting: "회의에서 정한 것" };

const ROLE_ID = /^[a-z0-9-]{1,16}$/;
const line = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function cleanWorkflow(input: unknown): Workflow {
  const base = defaultWorkflow();
  if (!input || typeof input !== "object") return base;
  const raw = input as Record<string, unknown>;
  const roles: Role[] = [];
  if (Array.isArray(raw.roles)) {
    for (const item of raw.roles.slice(0, WB_LIMITS.roles)) {
      const r = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const id = typeof r.id === "string" && ROLE_ID.test(r.id) ? r.id : "";
      const name = line(r.name, 16);
      if (!id || !name || roles.some((x) => x.id === id)) continue;
      roles.push({ id, name, note: line(r.note, WB_LIMITS.roleNote) });
    }
  }
  const ask: AskPolicy = raw.ask === "always" || raw.ask === "never" ? raw.ask : "irreversible";
  const a = (raw.auto && typeof raw.auto === "object" ? raw.auto : {}) as Record<string, unknown>;
  return {
    roles: roles.length > 0 ? roles : base.roles,
    ask,
    auto: { coordinator: a.coordinator !== false, requests: a.requests === true, meeting: a.meeting === true },
  };
}

/* ── 스레드(엔진) ─────────────────────────────── */

export type ThreadStatus = "working" | "asking" | "review" | "done";
export const STATUS_LABEL: Record<ThreadStatus, string> = { working: "작업 중", asking: "확인 필요", review: "결과 나옴", done: "끝남" };
export type ItemWho = "me" | "agent" | "system";
export type ThreadItem = { id: string; who: ItemWho; by: string; text: string; at: number };
export type OutputKind = "pr" | "demo" | "file";
export type Output = { id: string; kind: OutputKind; title: string; url: string; at: number };
export type Runner = "ai" | "mock" | "claude";
/** Claude Code 차례 — 방 "에이전트" 연결(그 사람 × 카드 작업 공간)에 보낸 말. sent = 보냈나(작업 공간이 바쁘면 다음에), mark = 보낸 말 줄 id(그 뒤 줄이 답). */
export type AgentPending = { account: string; sent: boolean; mark: string };

export type Thread = {
  id: string;
  title: string;
  role: string;
  status: ThreadStatus;
  /** 에이전트 세션 id — 다음 차례가 같은 세션을 잇는다. */
  session: string;
  by: string;
  at: number;
  updated: number;
  /** 어디서 생겼나. */
  from: "hand" | "coordinator" | "request" | "meeting";
  items: ThreadItem[];
  outputs: Output[];
  /** 도는 차례 — due가 지나면 settle. */
  pending: { text: string; due: number; agent?: AgentPending } | null;
  /** 사람에게 묻는 중(되돌릴 수 없는 일). */
  ask: string;
};

export type ThreadSummary = Omit<Thread, "items" | "pending"> & { last: string; count: number };

export function summarize(t: Thread): ThreadSummary {
  const { items, pending: _pending, ...rest } = t;
  void _pending;
  const last = [...items].reverse().find((x) => x.who !== "system")?.text ?? "";
  return { ...rest, last: last.slice(0, 120), count: items.length };
}

const push = <T,>(list: T[], item: NoInfer<T>, max: number) => [...list, item].slice(-max);

export function newThread(input: { id: string; title: unknown; role: string; by: string; now: number; from?: Thread["from"]; session: string }): Clean<Thread> {
  const title = line(input.title, WB_LIMITS.title);
  if (!title) return { ok: false, error: "EMPTY_TEXT" };
  return {
    ok: true,
    value: {
      id: input.id,
      title,
      role: input.role,
      status: "review",
      session: input.session,
      by: input.by,
      at: input.now,
      updated: input.now,
      from: input.from ?? "hand",
      items: [],
      outputs: [],
      pending: null,
      ask: "",
    },
  };
}

/** 사람이 스레드에 말함 → 차례를 건다. 이미 도는 중이면 THREAD_BUSY. */
export function sayInThread(t: Thread, input: { id: string; by: string; text: unknown; now: number; runner: Runner; agent?: string }): Clean<Thread> {
  const text = typeof input.text === "string" ? input.text.trim().slice(0, WB_LIMITS.text) : "";
  if (!text) return { ok: false, error: "EMPTY_TEXT" };
  if (t.pending) return { ok: false, error: "THREAD_BUSY" };
  return {
    ok: true,
    value: {
      ...t,
      status: "working",
      ask: "",
      updated: input.now,
      items: push(t.items, { id: input.id, who: "me", by: input.by, text, at: input.now }, WB_LIMITS.items),
      pending: {
        text,
        due: input.now + (input.runner === "mock" ? WB_LIMITS.mockMs : 0),
        ...(input.runner === "claude" && input.agent ? { agent: { account: input.agent, sent: false, mark: "" } } : {}),
      },
    },
  };
}

/** 되돌릴 수 없는 일인가(합치기·배포·지우기·출시·결제). */
export function irreversible(text: string): boolean {
  return /합쳐|합치|머지|merge|배포|deploy|출시|릴리스|release|지워|삭제|delete|결제|돈|송금|보내줘/i.test(text);
}

export type TurnResult = { reply: string; outputs: Omit<Output, "id" | "at">[]; ask: string };

/** 실행기 답을 스레드에 붙인다(차례 끝). 일하는 방식의 ask에 따라 "확인 필요"로. */
export function finishTurn(t: Thread, result: TurnResult, workflow: Workflow, now: number, rand: () => string): Thread {
  let items = push<ThreadItem>(t.items, { id: `a-${rand()}`, who: "agent", by: t.role, text: result.reply.slice(0, WB_LIMITS.text), at: now }, WB_LIMITS.items);
  const outputs = [...t.outputs, ...result.outputs.map((o) => ({ ...o, id: `o-${rand()}`, at: now }))].slice(-WB_LIMITS.outputs);
  let ask = "";
  if (workflow.ask !== "never" && result.ask) ask = result.ask;
  else if (workflow.ask === "always" && result.outputs.length > 0) ask = "이 결과물로 다음 단계로 갈까요?";
  if (ask) items = push<ThreadItem>(items, { id: `s-${rand()}`, who: "system", by: "", text: ask, at: now }, WB_LIMITS.items);
  return { ...t, items, outputs, ask, pending: null, status: ask ? "asking" : "review", updated: now };
}

/** "확인 필요"에 답함 — 예면 그 일을 하고(끝남), 아니면 멈추고 결과 나옴으로. */
export function decide(t: Thread, yes: boolean, by: string, now: number, rand: () => string): Clean<Thread> {
  if (t.status !== "asking") return { ok: false, error: "NOT_ASKING" };
  const text = yes ? `확인함 · ${t.ask}` : "멈춤 · 사람이 거절";
  return {
    ok: true,
    value: {
      ...t,
      ask: "",
      status: yes ? "done" : "review",
      updated: now,
      items: push(t.items, { id: `s-${rand()}`, who: "system", by, text, at: now }, WB_LIMITS.items),
    },
  };
}

export function closeThread(t: Thread, by: string, now: number, rand: () => string): Thread {
  return { ...t, status: "done", ask: "", pending: null, updated: now, items: push<ThreadItem>(t.items, { id: `s-${rand()}`, who: "system", by, text: "끝냄", at: now }, WB_LIMITS.items) };
}

/* ── 연습 실행기(키 없음) ─────────────────────── */

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/** 키가 없을 때의 정해진 답 — 역할마다 하는 일이 보이게. repo가 있으면 PR 결과물은 그 저장소 PR 목록으로 연다. */
export function mockTurn(t: Thread, text: string, ctx: { repo: string; demo: string }): TurnResult {
  const n = (hash(t.id + text) % 40) + 10;
  const pr = ctx.repo ? `https://github.com/${ctx.repo}/pulls` : "";
  const danger = irreversible(text);
  if (t.role === "designer") {
    return {
      reply: `"${t.title}" 화면 시안 두 개를 그렸어요. A는 지금 배치 그대로 색만, B는 카드형이에요.`,
      outputs: [{ kind: "file", title: `시안 A·B · ${t.title}`, url: "" }],
      ask: danger ? `"${text.slice(0, 40)}" 해도 될까요?` : "",
    };
  }
  if (t.role === "reviewer") {
    return { reply: `읽어 봤어요. 고칠 곳 2개 — 빈 목록일 때 화면, 오류 문구. 나머지는 괜찮아요.`, outputs: [], ask: danger ? `"${text.slice(0, 40)}" 해도 될까요?` : "" };
  }
  if (danger) return { reply: `준비는 끝났어요. 되돌릴 수 없는 일이라 먼저 물어요.`, outputs: [], ask: `"${text.slice(0, 40)}" 해도 될까요?` };
  return {
    reply: `"${t.title}" 고쳤어요. 파일 ${(n % 4) + 2}개 · 테스트 통과 · 미리보기 준비됨.`,
    outputs: [
      { kind: "pr", title: `PR · ${t.title}`, url: pr },
      ...(ctx.demo ? [{ kind: "demo" as const, title: `미리보기 · ${t.title}`, url: ctx.demo }] : []),
    ],
    ask: "",
  };
}

/** AI 실행기에게 주는 글. 답은 JSON {reply, outputs[{kind,title}], ask}. */
export function turnPrompt(t: Thread, role: Role | undefined, project: { title: string; problem: string }, text: string): string {
  const history = t.items
    .slice(-12)
    .map((x) => `${x.who === "me" ? "사람" : x.who === "agent" ? "에이전트" : "알림"}: ${x.text}`)
    .join("\n");
  return [
    `너는 프로젝트 "${project.title}"의 ${role?.name ?? "에이전트"}다. ${role?.note ?? ""}`.trim(),
    project.problem ? `풀려는 문제: ${project.problem}` : "",
    `스레드: ${t.title}`,
    history ? `지금까지:\n${history}` : "",
    `요청: ${text}`,
    `되돌릴 수 없는 일(합치기·배포·지우기·결제)은 하지 말고 ask에 물을 말을 쓴다.`,
    `답은 JSON 하나만: {"reply":"한국어 2~3문장, 한 일과 결과","outputs":[{"kind":"pr|demo|file","title":"짧게"}],"ask":""}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function parseTurn(answer: string): TurnResult | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(answer.slice(start, end + 1)) as Record<string, unknown>;
    const reply = line(raw.reply, WB_LIMITS.text);
    if (!reply) return null;
    const outputs = (Array.isArray(raw.outputs) ? raw.outputs : [])
      .slice(0, 3)
      .map((o) => (o && typeof o === "object" ? (o as Record<string, unknown>) : {}))
      .filter((o) => o.kind === "pr" || o.kind === "demo" || o.kind === "file")
      .map((o) => ({ kind: o.kind as OutputKind, title: line(o.title, 60) || "결과물", url: "" }));
    return { reply, outputs, ask: line(raw.ask, 120) };
  } catch {
    return null;
  }
}

/* ── 코디네이터 ─────────────────────────────── */

export type CoordItem = { id: string; who: "me" | "coord"; by: string; text: string; at: number; threads?: string[] };
export type CoordPlan = { reply: string; tasks: { title: string; role: string }[] };

const TASK = /만들|고쳐|고치|추가|더해|바꿔|바꾸|해줘|해 줘|해주세요|검토|리뷰|디자인|그려|시안|정리해|짜줘|붙여/;

/** 역할 고르기 — 낱말로. 그 역할이 일하는 방식에 없으면 첫 역할. */
export function pickRole(text: string, roles: Role[]): string {
  const has = (id: string) => roles.some((r) => r.id === id);
  if (/디자인|시안|그려|화면 모양|색|로고|ui/i.test(text) && has("designer")) return "designer";
  if (/검토|리뷰|봐줘|확인해|review/i.test(text) && has("reviewer")) return "reviewer";
  if (has("dev")) return "dev";
  return roles[0]?.id ?? "dev";
}

/** 한 말 → 일 목록(줄·"그리고"로 나눔, 최대 3개). */
export function splitTasks(text: string): string[] {
  return text
    .split(/\n|그리고|, 또|;/)
    .map((s) => s.replace(/^[\s\-·•\d.)]+/, "").trim())
    .filter((s) => s.length >= 2)
    .slice(0, WB_LIMITS.split);
}

const counts = (threads: ThreadSummary[]) => {
  const by = (s: ThreadStatus) => threads.filter((t) => t.status === s).length;
  return `작업 중 ${by("working")} · 확인 필요 ${by("asking")} · 결과 나옴 ${by("review")} · 끝남 ${by("done")}`;
};

/** 키 없는 코디네이터 — 일이면 스레드로 나누고, 아니면 지금 상황을 말한다. */
export function planCoordinator(text: string, workflow: Workflow, threads: ThreadSummary[]): CoordPlan {
  const roleName = (id: string) => workflow.roles.find((r) => r.id === id)?.name ?? id;
  if (workflow.auto.coordinator && TASK.test(text)) {
    const tasks = splitTasks(text).map((s) => ({ title: s.slice(0, WB_LIMITS.title), role: pickRole(s, workflow.roles) }));
    if (tasks.length > 0) {
      return { reply: `스레드 ${tasks.length}개로 나눴어요. ${tasks.map((t) => `${roleName(t.role)} · ${t.title}`).join(" / ")}`, tasks };
    }
  }
  const asking = threads.filter((t) => t.status === "asking");
  const tail = asking.length > 0 ? ` 확인할 것: ${asking.map((t) => t.title).join(", ")}` : "";
  return { reply: `${counts(threads)}.${tail}`, tasks: [] };
}

export function coordPrompt(text: string, workflow: Workflow, threads: ThreadSummary[], project: { title: string; problem: string }): string {
  return [
    `너는 프로젝트 "${project.title}"의 코디네이터다. 사람의 말을 듣고 일을 스레드로 나눠 역할에게 맡기거나, 지금 상황을 짧게 답한다.`,
    `역할: ${workflow.roles.map((r) => `${r.id}(${r.name} — ${r.note})`).join(", ")}`,
    workflow.auto.coordinator ? `일이 있으면 tasks에 최대 ${WB_LIMITS.split}개.` : `스레드를 만들지 않는다(tasks는 빈 배열).`,
    `지금 스레드: ${threads.map((t) => `${t.title}[${STATUS_LABEL[t.status]}]`).join(", ") || "없음"}`,
    `말: ${text}`,
    `답은 JSON 하나만: {"reply":"한국어 1~2문장","tasks":[{"title":"짧게","role":"역할 id"}]}`,
  ].join("\n\n");
}

export function parseCoord(answer: string, workflow: Workflow): CoordPlan | null {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(answer.slice(start, end + 1)) as Record<string, unknown>;
    const reply = line(raw.reply, WB_LIMITS.text);
    if (!reply) return null;
    const tasks = (Array.isArray(raw.tasks) ? raw.tasks : [])
      .slice(0, WB_LIMITS.split)
      .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
      .map((x) => ({ title: line(x.title, WB_LIMITS.title), role: workflow.roles.some((r) => r.id === x.role) ? String(x.role) : pickRole(String(x.title ?? ""), workflow.roles) }))
      .filter((x) => x.title);
    return { reply, tasks: workflow.auto.coordinator ? tasks : [] };
  } catch {
    return null;
  }
}

/* ── 상태창 ─────────────────────────────── */

/** 화면을 본 사람 — member(멤버) · helper(멤버는 아니지만 공개 블록에 기여) · viewer(공개 공간 구경). */
export type SeenRole = "member" | "helper" | "viewer";
export type SeenEntry = { at: number; role: SeenRole; named: boolean };
export type Seen = Record<string, SeenEntry>;

/** 본 기록 고치기 — 오래된 것은 지우고, 기여한 사람은 구경으로 내려가지 않는다(같은 창 안). */
export function touchSeen(seen: Seen, who: string, role: SeenRole, named: boolean, now: number): Seen {
  const alive = Object.fromEntries(Object.entries(seen).filter(([, s]) => now - s.at < WB_LIMITS.seenMs));
  const prev = alive[who];
  const rank: Record<SeenRole, number> = { viewer: 0, helper: 1, member: 2 };
  const kept = prev && rank[prev.role] > rank[role] ? prev.role : role;
  return { ...alive, [who]: { at: now, role: kept, named: named || (prev?.named ?? false) } };
}

export type ProjectStatus = {
  working: number;
  asking: number;
  meeting: boolean;
  /** 참여 = 멤버이거나 지금 기여 중인 사람(통화·공개 블록 쓰기). */
  participants: { id: string; name: string }[];
  /** 구경 = 공개 공간만 보는 사람 — 기본은 숫자, 이름은 본인이 켰을 때만. */
  viewers: number;
  viewerNames: string[];
  /** 업무 시간(팀 시간표)인 멤버 수. */
  onDuty: number;
  runner: Runner;
};

export function projectStatus(input: {
  threads: Pick<Thread, "status">[];
  meeting: boolean;
  seen: Seen;
  voice: string[];
  onDuty: number;
  names: Map<string, string>;
  runner: Runner;
  now: number;
}): ProjectStatus {
  const live = Object.entries(input.seen).filter(([, s]) => input.now - s.at < WB_LIMITS.seenMs);
  const part = new Set<string>([...live.filter(([, s]) => s.role !== "viewer").map(([id]) => id), ...input.voice]);
  const viewers = live.filter(([id, s]) => s.role === "viewer" && !part.has(id));
  return {
    working: input.threads.filter((t) => t.status === "working").length,
    asking: input.threads.filter((t) => t.status === "asking").length,
    meeting: input.meeting || input.voice.length > 0,
    participants: [...part].map((id) => ({ id, name: input.names.get(id) ?? "알 수 없음" })),
    viewers: viewers.length,
    viewerNames: viewers.filter(([, s]) => s.named).map(([id]) => input.names.get(id) ?? "").filter(Boolean),
    onDuty: input.onDuty,
    runner: input.runner,
  };
}

/** 상태 한 줄(카드 목록용) — 작업 중 · 회의 중 · 참여 n · 구경 n. 아무것도 없으면 빈 배열. */
export function statusChips(s: Pick<ProjectStatus, "working" | "asking" | "meeting" | "participants" | "viewers">): string[] {
  return [
    s.working > 0 ? `작업 중 ${s.working}` : "",
    s.asking > 0 ? `확인 필요 ${s.asking}` : "",
    s.meeting ? "회의 중" : "",
    s.participants.length > 0 ? `참여 ${s.participants.length}명` : "",
    s.viewers > 0 ? `구경 ${s.viewers}명` : "",
  ].filter(Boolean);
}

/** Claude Code에 보낼 말 — 스레드·역할을 앞에 붙이고, 되돌릴 수 없는 일은 묻게. */
export function agentPrompt(t: Thread, role: Role | undefined, text: string): string {
  return [
    `[스레드 "${t.title}" · ${role?.name ?? "에이전트"}${role?.note ? ` — ${role.note}` : ""}]`,
    text,
    `되돌릴 수 없는 일(합치기·배포·지우기·결제)은 하지 말고, 사람에게 물을 게 있으면 마지막 줄을 "확인 필요: …"로 쓴다.`,
  ].join("\n\n");
}

type AgentLine = { id: string; kind: "user" | "text" | "tool" | "done" | "error"; text: string };

/** Claude Code 차례의 줄(보낸 말 mark 뒤)을 스레드 답으로 — 글은 답, 도구 줄 수, 고친 게 있으면 작업 브랜치 결과물. */
export function agentResult(items: AgentLine[], mark: string, where: { repo: string; branch: string }): TurnResult {
  const at = items.findIndex((x) => x.id === mark);
  const after = at >= 0 ? items.slice(at + 1) : [];
  const texts = after.filter((x) => x.kind === "text").map((x) => x.text.trim()).filter(Boolean);
  const tools = after.filter((x) => x.kind === "tool");
  const errors = after.filter((x) => x.kind === "error").map((x) => x.text);
  const edited = tools.some((x) => /^(고침|새 파일) /.test(x.text) || /\bgit (commit|push)\b/.test(x.text));
  const pushed = after.some((x) => x.kind === "done" && /올림/.test(x.text));
  let reply = texts.join("\n\n");
  let ask = "";
  const m = reply.match(/(?:^|\n)확인 필요:\s*(.+)\s*$/);
  if (m) {
    ask = m[1].trim().slice(0, 200);
    reply = reply.slice(0, m.index).trim();
  }
  if (errors.length) reply = [reply, errors.join("\n")].filter(Boolean).join("\n\n");
  if (!reply) reply = tools.length ? `도구 ${tools.length}번` : "답이 없어요";
  if (reply.length > WB_LIMITS.text) reply = `…${reply.slice(-(WB_LIMITS.text - 1))}`;
  const outputs: TurnResult["outputs"] =
    (edited || pushed) && where.repo && where.branch
      ? [{ kind: "pr", title: `작업 브랜치 ${where.branch}`, url: `https://github.com/${where.repo}/compare/${where.branch}?expand=1` }]
      : [];
  return { reply, outputs, ask };
}

/** 코드를 바꾸는 일인가 — 그런 차례만 Claude Code(작업 공간)로 넘기고, 계획·정리·설명은 API 실행기가 맡는다. */
export function needsCode(title: string, text: string): boolean {
  const s = `${title}\n${text}`;
  if (/계획|정리|요약|설명|조사|비교|아이디어|기획|회의|어떻게 생각/.test(s) && !/코드|고쳐|고치|구현/.test(s)) return false;
  return /코드|고쳐|고치|수정|구현|만들어|추가|붙여|버그|오류|에러|테스트|리팩|커밋|브랜치|화면|버튼|페이지|API|컴포넌트|fix|bug|implement|refactor|commit/i.test(s);
}
