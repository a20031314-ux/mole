/**
 * 데모 가상 사용자(`agents` 모듈) — 데모 앱 안에서 그 앱의 실제 사용자처럼 글·댓글·답글·반응을 하는 가상 사용자. 순수 함수만.
 *
 * - 데모 가게에서만 돈다: 모듈을 켜고 + 가게가 데모(settings.app.demo)일 때. 실제 서비스 가게에서는 켜져 있어도 멈춘다.
 * - 이름 뒤에 늘 "(가상)"(서버가 이름을 낼 때). 앱 위에는 "데모 · 가상 데이터" 띠. 실제 사람인 척하지 않는다.
 * - 페르소나·대본은 앱마다 다르다 — 가게 관리자가 쓰거나, 앱 설명으로 AI 초안을 만든다(업종 단어는 설정에만).
 * - 두 층: 대본(정해 둔 글·댓글·답글·반응이 시간 맞춰, 비용 0) + 반응(사람이 글·댓글·채팅을 남기면 1~10분 뒤 1~2명이 답, AI).
 * - 넘지 않는 선: 사람 글에만 반응(가상끼리 계속 주고받지 않음), 글타래당 한 가상 3개, 가게당 하루 200개,
 *   개인정보·연락처·링크·만남 약속 없음, 1:1 메시지·투표·공감 같은 "결정"에는 안 낌.
 * - 어느 기능(게시판)에 붙는지는 서버의 보드 연결(agentBoards.ts)이 정한다.
 */

import type { Clean } from "../ideas/room.ts";

export type Persona = {
  key: string;
  /** 화면 이름 — 뒤에 "(가상)". */
  nickname: string;
  /** 관심 태그 — 어느 글에 반응할지 고를 때. */
  tags: string[];
  /** 말투·성격 — AI에 넘김. */
  tone: string;
};

/** 대본이 붙는 게시판(agentBoards.ts의 연결). */
export type BoardId = "ideas" | "club";
export const BOARD_IDS: readonly BoardId[] = ["ideas", "club"];

export const AGENT_LIMITS = {
  /** 사용자 풀이 필요한 서비스 데모 — 기본 50명, 최대 100명. */
  personas: 100,
  defaultPool: 50,
  nickname: 30,
  tags: 6,
  tag: 20,
  tone: 200,
  script: 120,
  text: 500,
  perThread: 3,
  /** 하루 AI 글(글·댓글·답글·채팅) 한도. */
  perDay: 200,
  /** 하루 반응(누르기만, AI 없음) 한도. */
  reactsPerDay: 2000,
  /** 평소 활동: 하루 글 수 최대, 글당 반응·댓글 최대, 글 풀 크기. */
  postsPerDay: 60,
  reactsPerPost: 12,
  commentsPerPost: 4,
  pool: 60,
  poolBatch: 12,
  delayMinMs: 60_000,
  delayMaxMs: 600_000,
  reply: 160,
  runPerRequest: 3,
  queue: 600,
  maxAfterMin: 14 * 24 * 60,
} as const;

export const AGENT_LABEL = " (가상)";

/** 반응 할 일 — 줄에 넣고, 때가 되면(읽을 때) 처리. */
export type AgentJob = {
  id: string;
  due: number;
  persona: string;
  kind: "comment" | "reply" | "react" | "chat";
  board: BoardId | "meeting";
  /** 글 id(또는 회의면 카드 id). */
  target: string;
  /** reply: 답할 원댓글 id. */
  replyTo?: string;
  react?: string;
};

/** 대본 한 줄: 시작 뒤 몇 분(after)에 누가(persona) 무엇을. ref = 대본 안의 이름(글·댓글 id로 바뀜). */
export type ScriptLine =
  | { after: number; persona: string; kind: "post"; board: BoardId; ref: string; text: string; tags?: string[]; post?: "idea" | "call" }
  | { after: number; persona: string; kind: "comment"; on: string; ref: string; text: string }
  | { after: number; persona: string; kind: "reply"; on: string; to: string; ref: string; text: string }
  | { after: number; persona: string; kind: "react"; on: string; react: string };

const str = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const keyOk = (value: unknown) => typeof value === "string" && /^[a-z0-9_-]{1,20}$/.test(value);

/** 페르소나 목록 검사(최대 12명, 키는 영문 소문자·숫자). */
export function cleanPersonas(input: unknown): Clean<Persona[]> {
  if (!Array.isArray(input)) return { ok: false, error: "BAD_PERSONAS" };
  const out: Persona[] = [];
  for (const raw of input.slice(0, AGENT_LIMITS.personas)) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const nickname = str(r.nickname, AGENT_LIMITS.nickname);
    const key = keyOk(r.key) ? (r.key as string) : `p${out.length + 1}`;
    if (!nickname || out.some((p) => p.key === key)) return { ok: false, error: "BAD_PERSONAS" };
    const tags = (Array.isArray(r.tags) ? r.tags : []).map((t) => str(t, AGENT_LIMITS.tag).replace(/[#\s]/g, "").toLowerCase()).filter(Boolean).slice(0, AGENT_LIMITS.tags);
    out.push({ key, nickname, tags: [...new Set(tags)], tone: str(r.tone, AGENT_LIMITS.tone) });
  }
  return out.length > 0 ? { ok: true, value: out } : { ok: false, error: "BAD_PERSONAS" };
}

/** 대본 검사: 페르소나 키·참조가 앞에서 정의됐는지, 시간 순서. 틀린 줄 번호들. */
export function checkScript(lines: ScriptLine[], personas: Persona[]): number[] {
  const keys = new Set(personas.map((p) => p.key));
  const refs = new Set<string>();
  const bad: number[] = [];
  lines.forEach((l, i) => {
    const okPersona = keys.has(l.persona);
    const okOn = l.kind === "post" || refs.has(l.on);
    const okTo = l.kind !== "reply" || refs.has(l.to);
    const okOrder = i === 0 || l.after >= lines[i - 1].after;
    if (!okPersona || !okOn || !okTo || !okOrder) bad.push(i);
    if ("ref" in l) refs.add(l.ref);
  });
  return bad;
}

/** 들어온 대본(JSON) → 정해진 모양. 모르는 칸은 버림. */
export function cleanScript(input: unknown, personas: Persona[]): Clean<ScriptLine[]> {
  if (!Array.isArray(input)) return { ok: false, error: "BAD_SCRIPT" };
  const lines: ScriptLine[] = [];
  for (const raw of input.slice(0, AGENT_LIMITS.script)) {
    const r = (raw ?? {}) as Record<string, unknown>;
    const after = Math.max(0, Math.min(AGENT_LIMITS.maxAfterMin, Math.round(Number(r.after) || 0)));
    const persona = typeof r.persona === "string" ? r.persona : "";
    const ref = typeof r.ref === "string" ? r.ref.slice(0, 40) : "";
    const text = typeof r.text === "string" ? r.text.trim().slice(0, AGENT_LIMITS.text) : "";
    const on = typeof r.on === "string" ? r.on : "";
    if (r.kind === "post") {
      const board = BOARD_IDS.includes(r.board as BoardId) ? (r.board as BoardId) : "ideas";
      const tags = (Array.isArray(r.tags) ? r.tags : []).map((t) => str(t, AGENT_LIMITS.tag).replace(/[#\s]/g, "")).filter(Boolean).slice(0, 5);
      if (!ref || !text) return { ok: false, error: "BAD_SCRIPT" };
      lines.push({ after, persona, kind: "post", board, ref, text, ...(tags.length ? { tags } : {}), ...(r.post === "call" ? { post: "call" as const } : {}) });
    } else if (r.kind === "comment") {
      if (!ref || !text) return { ok: false, error: "BAD_SCRIPT" };
      lines.push({ after, persona, kind: "comment", on, ref, text });
    } else if (r.kind === "reply") {
      const to = typeof r.to === "string" ? r.to : "";
      if (!ref || !text) return { ok: false, error: "BAD_SCRIPT" };
      lines.push({ after, persona, kind: "reply", on, to, ref, text });
    } else if (r.kind === "react") {
      lines.push({ after, persona, kind: "react", on, react: typeof r.react === "string" ? r.react : "want" });
    } else return { ok: false, error: "BAD_SCRIPT" };
  }
  lines.sort((a, b) => a.after - b.after);
  return checkScript(lines, personas).length === 0 ? { ok: true, value: lines } : { ok: false, error: "BAD_SCRIPT" };
}

/** 0 ≤ r < 1 난수 하나로 1~10분 지연. */
export const delayOf = (r: number) => Math.round(AGENT_LIMITS.delayMinMs + r * (AGENT_LIMITS.delayMaxMs - AGENT_LIMITS.delayMinMs));

/** 글에 반응할 가상 사용자: 태그·낱말이 겹치는 사람 먼저(겹침 수 → 난수), 1~2명. */
export function pickResponders(input: { personas: Persona[]; tags: string[]; text: string; exclude: string[]; rand: () => number; max?: number }): Persona[] {
  const words = new Set([...input.tags.map((t) => t.toLowerCase()), ...input.text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2)]);
  const scored = input.personas
    .filter((p) => !input.exclude.includes(p.key))
    .map((p) => ({ p, score: p.tags.filter((t) => words.has(t) || [...words].some((w) => w.includes(t) || t.includes(w))).length + input.rand() * 0.9 }));
  scored.sort((a, b) => b.score - a.score);
  const count = Math.min(input.max ?? 2, input.rand() < 0.5 ? 1 : 2);
  return scored.slice(0, count).map((s) => s.p);
}

export type AppContext = { name: string; description: string };

/** AI에 넘길 글. 사람 이름 대신 "글쓴이"·"사람N". "PASS"면 쓰지 않음. */
export function replyPrompt(input: {
  app: AppContext;
  persona: Persona;
  post: { text: string; tags: string[] };
  thread: { who: string; text: string }[];
  replyTo?: { who: string; text: string };
}): string {
  const { persona } = input;
  return [
    `"${input.app.name}"(${input.app.description}) 데모 앱의 가상 사용자 "${persona.nickname}"입니다. 화면에는 이름 옆에 (가상)이 붙어 있습니다.`,
    `성격: ${persona.tone || "친절하고 짧게 말한다."}${persona.tags.length ? ` 관심: ${persona.tags.join(", ")}.` : ""}`,
    "규칙:",
    "- 이 앱의 평범한 사용자처럼, 한국어 한두 문장, 160자 안. 이모지 0~1개.",
    "- 글에 실제로 보탬이 되는 말(질문, 경험, 의견, 도울 수 있는 부분)만. 빈말 칭찬 금지.",
    "- 연락처·실명·학교·주소·만날 약속·돈 얘기를 묻거나 꺼내지 않는다. 링크 금지.",
    "- 경력·사실을 지어내 단정하지 않는다. 할 말이 없으면 PASS 한 단어만.",
    "",
    `글: ${input.post.text}${input.post.tags.length ? ` #${input.post.tags.join(" #")}` : ""}`,
    ...(input.thread.length > 0 ? ["", "댓글:", ...input.thread.slice(-8).map((c) => `- ${c.who}: ${c.text}`)] : []),
    ...(input.replyTo ? ["", `당신이 답할 댓글 — ${input.replyTo.who}: ${input.replyTo.text}`] : []),
    "",
    "답글만 쓰세요.",
  ].join("\n");
}

/** 회의·단체 채팅에 끼어들 한 줄. */
export function chatPrompt(input: { app: AppContext; persona: Persona; title: string; lines: { who: string; text: string }[] }): string {
  return [
    `"${input.app.name}" 데모 앱의 가상 사용자 "${input.persona.nickname}"입니다(화면에 (가상) 표시). 성격: ${input.persona.tone || "친절하고 짧게"}`,
    "방금 오간 채팅에 짧게 한 줄 반응하세요(80자 안, 질문이나 의견). 개인정보·링크 금지. 할 말이 없으면 PASS.",
    "",
    `방: ${input.title}`,
    ...input.lines.slice(-10).map((l) => `- ${l.who}: ${l.text}`),
  ].join("\n");
}

/** AI 답 정리: 링크·연락처 낌새면 null, 따옴표·이름표 떼고 길이 자르기, PASS면 null. */
export function cleanReply(reply: string, max: number = AGENT_LIMITS.reply): string | null {
  if (/https?:\/\/|www\.|010[-\s]?\d|@\w+\.\w+|카톡\s*아이디|오픈채팅/i.test(reply)) return null;
  let text = reply.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  text = text.replace(/^[^:\n]{1,30}(\(가상\))?\s*:\s*/, "").trim();
  if (!text || /^PASS\b/i.test(text)) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** 앱 설명 → 페르소나 초안(AI). */
export function personasPrompt(app: AppContext, boards: BoardId[], count = 8): string {
  return [
    `"${app.name}" — ${app.description}`,
    `이 앱의 데모에서 실제 사용자처럼 글·댓글을 쓸 가상 사용자 ${count}명을 만드세요. 이 앱을 쓸 법한 서로 다른 사람들로.`,
    `쓰는 곳: ${boards.join(", ")}.`,
    "규칙: nickname은 '이름 · 한 단어 소개'(실존 인물·유명인 금지), tags는 관심 2~4개(한 단어), tone은 말투·성격 한 문장.",
    '답은 JSON만: {"personas":[{"key":"p1","nickname":"…","tags":["…"],"tone":"…"}]}',
  ].join("\n");
}

/** 앱 설명 + 페르소나 → 대본 초안(AI). */
export function scriptPrompt(app: AppContext, personas: Persona[], boards: BoardId[]): string {
  return [
    `"${app.name}" — ${app.description}`,
    "이 앱 데모를 처음 연 사람이 '사람들이 쓰고 있는 앱'을 보도록, 가상 사용자들의 글·댓글·답글·반응 대본을 만드세요.",
    "가상 사용자:",
    ...personas.map((p) => `- ${p.key}: ${p.nickname} (${p.tags.join(", ")}) ${p.tone}`),
    `게시판: ${boards.join(", ")} (글은 board로 고름).`,
    "규칙: 글 5~7개, 각 글에 댓글 1~3개, 답글 몇 개, 반응 몇 개. 처음 3줄은 after 0~5분, 나머지는 2880분(이틀)까지 흩어서. after는 오름차순.",
    "ref는 글·댓글마다 고유한 짧은 이름, on은 글의 ref, to는 답할 댓글의 ref. react는 'want'. 글은 한국어 1~3문장, 앱 성격에 맞게. 실명·연락처·링크 금지.",
    '답은 JSON만: {"script":[{"after":0,"persona":"p1","kind":"post","board":"' + boards[0] + '","ref":"a","text":"…","tags":["…"]},{"after":1,"persona":"p2","kind":"comment","on":"a","ref":"a1","text":"…"},{"after":2,"persona":"p1","kind":"reply","on":"a","to":"a1","ref":"a2","text":"…"},{"after":3,"persona":"p3","kind":"react","on":"a","react":"want"}]}',
  ].join("\n");
}

/** AI 답에서 JSON 한 덩어리 꺼내기. */
export function jsonOf(reply: string): unknown {
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

// ── 사용자 풀(50명) 만들기 — AI 없이도 ──

const SURNAMES = "김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 전 홍".split(" ");
const GIVEN = (
  "가온 나래 다온 로운 마루 하람 새봄 이든 서윤 지우 하린 도윤 예준 시우 하준 지호 수아 서연 민준 유나 " +
  "채원 지안 은우 태오 소율 유진 현우 서진 다은 지유 준서 하은 연우 시은 건우 예린 주원 아린 도현 수빈 " +
  "윤서 재윤 나윤 승우 가은 우진 채은 은찬 다인 선우 해솔 보람 한결 슬기 초롱 누리 바다 별하 이안 라온"
).split(" ");
const ROLES = "새내기 졸업반 대학원생 직장인 프리랜서 자취생 복학생 휴학생 동아리장 취준생 교환학생 사회초년생".split(" ");
const TONES = [
  "짧고 담백한 존댓말.",
  "밝고 리액션이 큰 존댓말, 이모지를 가끔 쓴다.",
  "궁금한 걸 잘 묻는다. 존댓말.",
  "경험을 곁들여 차분하게 말한다.",
  "실용적인 팁을 준다. 간결하게.",
  "조심스럽고 공감을 먼저 한다.",
  "가볍게 농담을 섞는 반말 섞인 존댓말.",
  "꼼꼼하게 따져 묻는다. 존댓말.",
  "응원과 칭찬을 잘 하지만 빈말은 안 한다.",
  "새로 온 사람처럼 이것저것 물어본다.",
];
const INTERESTS = "맛집 운동 여행 공부 음악 영화 게임 사진 요리 독서 패션 반려동물 개발 디자인 재테크 봉사".split(" ");

/**
 * N명 만들기(AI 없음): 성·이름·소개 한 단어·관심 2~3개·말투를 섞는다. 같은 이름은 피한다.
 * interests = 앱에 맞는 관심 태그(비우면 일반 관심). 시작 번호(from)부터 키 p<n>.
 */
export function generatePersonas(input: { count: number; interests: string[]; rand: () => number; from?: number; taken?: string[] }): Persona[] {
  const pick = <T,>(list: readonly T[]) => list[Math.floor(input.rand() * list.length) % list.length];
  const interests = input.interests.length > 0 ? input.interests : INTERESTS;
  const used = new Set(input.taken ?? []);
  const out: Persona[] = [];
  const from = input.from ?? 1;
  for (let i = 0; out.length < input.count && i < input.count * 20; i += 1) {
    const name = `${pick(SURNAMES)}${pick(GIVEN)}`;
    if (used.has(name)) continue;
    used.add(name);
    const tags = new Set<string>();
    const want = 2 + Math.floor(input.rand() * 2);
    for (let j = 0; tags.size < Math.min(want, interests.length) && j < 10; j += 1) tags.add(pick(interests));
    out.push({ key: `p${from + out.length}`, nickname: `${name} · ${pick(ROLES)}`, tags: [...tags], tone: pick(TONES) });
  }
  return out;
}

// ── 평소 활동(대본이 끝나도 계속) ──

export type Ambient = {
  /** 하루 새 글 수(0 = 끔). 밤(새벽 1~7시)에는 쉰다. */
  postsPerDay: number;
  /** 글마다 반응(누르기) 최대 몇 명 — 1~N명이 몇 분~몇 시간에 걸쳐. */
  reactsPerPost: number;
  /** 글마다 AI 댓글 최대(키 있을 때). */
  commentsPerPost: number;
};
export const AMBIENT_DEFAULT: Ambient = { postsPerDay: 12, reactsPerPost: 6, commentsPerPost: 2 };

export function cleanAmbient(input: unknown): Ambient {
  const r = (input ?? {}) as Record<string, unknown>;
  const n = (v: unknown, max: number, d: number) => Math.max(0, Math.min(max, Math.round(Number.isFinite(Number(v)) ? Number(v) : d)));
  return {
    postsPerDay: n(r.postsPerDay, AGENT_LIMITS.postsPerDay, AMBIENT_DEFAULT.postsPerDay),
    reactsPerPost: n(r.reactsPerPost, AGENT_LIMITS.reactsPerPost, AMBIENT_DEFAULT.reactsPerPost),
    commentsPerPost: n(r.commentsPerPost, AGENT_LIMITS.commentsPerPost, AMBIENT_DEFAULT.commentsPerPost),
  };
}

/** 한국 시각 새벽 1~7시면 쉼. */
export const quietHour = (now: number) => {
  const h = new Date(now + 9 * 3_600_000).getUTCHours();
  return h >= 1 && h < 7;
};

/** 다음 글까지 간격: 평균 24시간/하루 글 수, ±50% 흔들림. */
export const nextPostGap = (postsPerDay: number, r: number) => Math.round((86_400_000 / Math.max(1, postsPerDay)) * (0.5 + r));

/** 평소 글 재료(AI가 묶음으로 만들어 두고 하나씩 꺼내 씀). */
export type PoolPost = { text: string; tags: string[]; board: BoardId; persona?: string };

export function poolPrompt(app: AppContext, personas: Persona[], boards: BoardId[], count: number): string {
  const sample = personas.slice(0, 20);
  return [
    `"${app.name}" — ${app.description}`,
    `이 앱 데모의 가상 사용자들이 평소에 올릴 글 ${count}개를 만드세요. 서로 다른 주제와 길이로, 실제 사용자가 쓸 법하게.`,
    "가상 사용자(일부):",
    ...sample.map((p) => `- ${p.key}: ${p.nickname} (${p.tags.join(", ")})`),
    `게시판: ${boards.join(", ")}.`,
    "규칙: 한국어 1~3문장, 질문·후기·모집·팁을 섞기. 실명·연락처·링크·돈 요구 금지. persona는 위 키 중 어울리는 사람(없으면 비움).",
    `답은 JSON만: {"posts":[{"persona":"p1","board":"${boards[0] ?? "ideas"}","text":"…","tags":["…"]}]}`,
  ].join("\n");
}

export function cleanPool(input: unknown, personas: Persona[], boards: BoardId[]): PoolPost[] {
  if (!Array.isArray(input)) return [];
  const keys = new Set(personas.map((p) => p.key));
  return input.slice(0, AGENT_LIMITS.poolBatch * 2).flatMap((raw) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const text = typeof r.text === "string" ? r.text.trim().slice(0, AGENT_LIMITS.text) : "";
    if (!text || /https?:\/\/|010[-\s]?\d/.test(text)) return [];
    const board = boards.includes(r.board as BoardId) ? (r.board as BoardId) : boards[0];
    if (!board) return [];
    const tags = (Array.isArray(r.tags) ? r.tags : []).map((t) => str(t, AGENT_LIMITS.tag).replace(/[#\s]/g, "")).filter(Boolean).slice(0, 4);
    const persona = typeof r.persona === "string" && keys.has(r.persona) ? r.persona : undefined;
    return [{ text, tags, board, ...(persona ? { persona } : {}) }];
  });
}

/** 반응 몇 명·언제: 1~max명, 각자 2분~3시간 사이(앞쪽에 몰리게). */
export function reactPlan(max: number, rand: () => number): number[] {
  if (max <= 0) return [];
  const count = 1 + Math.floor(rand() * max);
  return Array.from({ length: count }, () => Math.round(120_000 + rand() ** 2 * 3 * 3_600_000)).sort((a, b) => a - b);
}
