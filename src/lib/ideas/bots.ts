/**
 * 데모 가상 사용자(`ideas` 모듈, 데모 가게에서만) — 순수 함수만.
 *
 * - 이름 뒤에 늘 "(가상)"이 붙는다(서버가 이름을 낼 때). 실제 사람인 척하지 않는다.
 * - 두 층: 대본(정해 둔 글·댓글·답글이 시간 맞춰 올라감, 비용 0) + 반응(사람이 글·댓글·회의 채팅을 남기면 1~10분 뒤 1~2명이 답).
 * - 반응 글은 AI(작은 모델)가 페르소나와 대화 맥락으로 짧게 쓴다. 키가 없으면 반응(써보고 싶어요·가능해요 표시)만.
 * - 넘지 않는 선: 가상끼리 계속 주고받지 않음(사람 글에만 반응, 가상 글에 단 사람 댓글에는 그 가상이 답), 글타래당 3개, 가게당 하루 200개,
 *   개인정보·연락처·만남 약속을 묻지 않음, 1:1 메시지 없음, 후보 투표·요청 공감에 끼지 않음.
 */

export type Persona = {
  key: string;
  /** "이름 · 전공" — 화면에는 뒤에 "(가상)". */
  nickname: string;
  tags: string[];
  /** 말투·관심 — AI에 넘김. */
  tone: string;
};

export const PERSONAS: readonly Persona[] = [
  { key: "p1", nickname: "김가온 · 경영", tags: ["마케팅", "기획", "창업"], tone: "현실적인 질문을 잘 던지고, 시장·고객 얘기를 꺼낸다. 존댓말, 짧게." },
  { key: "p2", nickname: "이나래 · 컴퓨터공학", tags: ["react", "백엔드", "앱개발", "개발"], tone: "구현 방법을 구체적으로 말하고 도울 수 있으면 손을 든다. 존댓말, 기술 용어는 쉽게." },
  { key: "p3", nickname: "박다온 · 시각디자인", tags: ["디자인", "ui", "브랜딩"], tone: "화면·첫인상 얘기를 한다. 따뜻하고 칭찬을 먼저. 존댓말." },
  { key: "p4", nickname: "최로운 · 기계공학", tags: ["기계설계", "cad", "3d프린팅", "하드웨어"], tone: "만들 수 있는지, 재료·비용을 따진다. 담백한 존댓말." },
  { key: "p5", nickname: "정하람 · 미디어", tags: ["영상편집", "숏폼", "콘텐츠"], tone: "어떻게 알릴지, 보여 줄지 얘기한다. 밝은 존댓말." },
  { key: "p6", nickname: "한새봄 · 심리", tags: ["사용자조사", "인터뷰", "기획"], tone: "쓰는 사람 입장을 묻는다. 조심스럽고 공감하는 존댓말." },
  { key: "p7", nickname: "윤마루 · 전자공학", tags: ["아두이노", "회로", "모터제어", "하드웨어"], tone: "센서·회로로 풀 방법을 말한다. 간결한 존댓말." },
  { key: "p8", nickname: "오이든 · 체육교육", tags: ["코칭", "운동", "교육"], tone: "직접 써 볼 사람 입장에서 말한다. 친근한 존댓말." },
];

export const BOT_LIMITS = { perThread: 3, perDay: 200, delayMinMs: 60_000, delayMaxMs: 600_000, reply: 160, runPerRequest: 3, queue: 300 } as const;

export const BOT_LABEL = " (가상)";

/** 반응 할 일 — 줄에 넣고, 때가 되면(읽을 때) 처리. */
export type BotJob = {
  id: string;
  due: number;
  bot: string;
  kind: "comment" | "reply" | "react" | "meet";
  /** comment·reply·react: 글 id, meet: 카드 id. */
  target: string;
  /** reply: 답할 원댓글 id. */
  replyTo?: string;
  /** react: 누를 반응. */
  react?: "want" | "can" | "have";
  /** 대본이면 정해진 글(없으면 AI가 씀). */
  text?: string;
};

/** 0 ≤ r < 1 난수 하나로 1~10분 지연. */
export const delayOf = (r: number) => Math.round(BOT_LIMITS.delayMinMs + r * (BOT_LIMITS.delayMaxMs - BOT_LIMITS.delayMinMs));

/**
 * 글에 반응할 가상 사용자 고르기: 태그가 겹치는 사람 먼저(겹침 수 → 난수), 1~2명. 글쓴이(가상이면)와 이미 이 글타래에 3번 쓴 사람 뺌.
 * rand = 0~1 난수 공급(테스트에서 고정).
 */
export function pickResponders(input: { tags: string[]; text: string; exclude: string[]; rand: () => number; max?: number }): Persona[] {
  const words = new Set([...input.tags.map((t) => t.toLowerCase()), ...input.text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2)]);
  const scored = PERSONAS.filter((p) => !input.exclude.includes(p.key)).map((p) => ({
    p,
    score: p.tags.filter((t) => words.has(t) || [...words].some((w) => w.includes(t) || t.includes(w))).length + input.rand() * 0.9,
  }));
  scored.sort((a, b) => b.score - a.score);
  const count = Math.min(input.max ?? 2, input.rand() < 0.5 ? 1 : 2);
  return scored.slice(0, count).map((s) => s.p);
}

/** AI에 넘길 글. 사람 이름 대신 "글쓴이"·"사람N". "PASS"면 쓰지 않음. */
export function replyPrompt(input: {
  persona: Persona;
  post: { text: string; tags: string[]; kind: "idea" | "call" };
  thread: { who: string; text: string }[];
  replyTo?: { who: string; text: string };
}): string {
  const { persona } = input;
  return [
    `당신은 대학생 커뮤니티 데모의 가상 사용자 "${persona.nickname}"입니다. 화면에는 이름 옆에 (가상)이 붙어 있습니다.`,
    `성격: ${persona.tone} 관심: ${persona.tags.join(", ")}.`,
    "규칙:",
    "- 한국어 한두 문장, 160자 안. 이모지 0~1개.",
    "- 글에 실제로 도움이 되는 말(질문, 경험, 아이디어, 도울 수 있는 부분)만. 칭찬만 하는 빈말 금지.",
    "- 연락처·학교·실명·만날 약속·돈 얘기를 묻거나 꺼내지 않는다. 링크 금지.",
    "- 사람인 척 경력을 지어내지 않는다. 확실하지 않은 사실을 단정하지 않는다.",
    "- 할 말이 없으면 PASS 한 단어만.",
    "",
    `글(${input.post.kind === "call" ? "사람 찾기" : "아이디어"}): ${input.post.text}${input.post.tags.length ? ` #${input.post.tags.join(" #")}` : ""}`,
    ...(input.thread.length > 0 ? ["", "댓글:", ...input.thread.slice(-8).map((c) => `- ${c.who}: ${c.text}`)] : []),
    ...(input.replyTo ? ["", `당신이 답할 댓글 — ${input.replyTo.who}: ${input.replyTo.text}`] : []),
    "",
    "답글만 쓰세요.",
  ].join("\n");
}

/** 회의 채팅에 끼어들 글. */
export function meetPrompt(input: { persona: Persona; title: string; lines: { who: string; text: string }[] }): string {
  return [
    `당신은 대학생 프로젝트 공개회의를 보는 가상 사용자 "${input.persona.nickname}"입니다(화면에 (가상) 표시).`,
    `성격: ${input.persona.tone}`,
    "방금 오간 채팅에 짧게 한 줄 반응하세요(80자 안, 질문이나 의견). 개인정보·링크 금지. 할 말이 없으면 PASS.",
    "",
    `회의: ${input.title}`,
    ...input.lines.slice(-10).map((l) => `- ${l.who}: ${l.text}`),
  ].join("\n");
}

/** AI 답 정리: 따옴표·이름표 떼고 길이 자르기. PASS·빈 답·링크·연락처 낌새면 null. */
export function cleanReply(reply: string, max: number = BOT_LIMITS.reply): string | null {
  if (/https?:\/\/|www\.|010[-\s]?\d|@\w+\.\w+|카톡\s*아이디|오픈채팅/i.test(reply)) return null;
  let text = reply.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  text = text.replace(/^[^:\n]{1,20}(\(가상\))?\s*:\s*/, "").trim();
  if (!text || /^PASS\b/i.test(text)) return null;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** 대본 한 줄: 시작 시각에서 몇 분 뒤 누가 무엇을. */
export type ScriptLine =
  | { after: number; bot: string; kind: "post"; ref: string; text: string; tags: string[]; post: "idea" | "call" }
  | { after: number; bot: string; kind: "comment"; ref: string; on: string; text: string; can?: boolean }
  | { after: number; bot: string; kind: "reply"; on: string; to: string; ref: string; text: string }
  | { after: number; bot: string; kind: "react"; on: string; react: "want" | "can" | "have" };

/** 대본 검사: 가상 사용자 키·참조(ref)가 앞에서 정의됐는지. 틀린 줄 번호들. */
export function checkScript(lines: ScriptLine[]): number[] {
  const keys = new Set(PERSONAS.map((p) => p.key));
  const refs = new Set<string>();
  const bad: number[] = [];
  lines.forEach((l, i) => {
    const okBot = keys.has(l.bot);
    const okOn = l.kind === "post" || refs.has(l.on) || l.on.startsWith("@");
    const okTo = l.kind !== "reply" || refs.has(l.to);
    if (!okBot || !okOn || !okTo) bad.push(i);
    if ("ref" in l) refs.add(l.ref);
  });
  return bad;
}
