/**
 * 이동식 에이전트 비서의 동작(도구) — 묻는 곳을 열어 주는 것을 넘어 "시키면 하는" 일.
 * 모듈이 자기 동작을 NaviAction으로 내놓고(예: lib/ideas/naviActions.ts), 앱이 켠 모듈 것만 모아 AgentChat에 준다.
 *
 * 고르는 길 둘:
 *   - 낱말(무료): words가 말 안에 들어 있으면 점수(matchActions). 동작이 parse로 말에서 값(사람·길이·날)을 꺼낸다.
 *   - AI(크레딧): 낱말로 못 고르면 /api/navi ask가 동작 목록(id·설명·값 이름)을 보고 { id, args }를 고른다. 실행은 늘 이 화면에서.
 * 실행은 각 API가 권한을 다시 본다 — 비서는 사람이 누를 수 있는 버튼을 대신 누를 뿐이다.
 *
 * 되돌리기 어려운 일(공개 범위·배포·결제 설정·남에게 알림이 가는 일)은 confirm이 확인 글을 돌려주고,
 * 비서는 [실행]을 눌러야 run을 부른다. 동작이 여러 고르기(예: 회의 시각 셋)를 돌려주면 그 버튼이 곧 확인이다.
 */
import type { NaviSubject } from "./context.ts";
import { squash } from "./match.ts";

export type NaviArgs = Record<string, string | number | boolean | string[]>;

/** 동작이 돌려주는 답. buttons는 다음 걸음(고르기·열기) — 누르면 그 함수가 다시 답을 낸다. */
export type NaviReply = {
  text: string;
  /** 줄 목록(체크리스트 남은 것 등). */
  lines?: string[];
  buttons?: NaviButton[];
  /** 화면을 열었으니 창을 닫는다. */
  close?: boolean;
};
export type NaviButton = { label: string; run: () => Promise<NaviReply> | NaviReply; primary?: boolean };

export type NaviRun = {
  text: string;
  args: NaviArgs;
  subject: NaviSubject | null;
};

export type NaviAction = {
  id: string;
  /** 사람이 읽는 이름("회의 잡기"). */
  label: string;
  /** 찾는 말. 둘 이상 맞으면 점수가 오른다. */
  words: string[];
  /** AI에게 보이는 한 줄 설명. */
  describe: string;
  /** AI가 채울 값 이름 → 설명. */
  params?: Record<string, string>;
  /** 이 대상 화면에서만(예: "room"). 없으면 어디서나. */
  needs?: string;
  /** 찾는 말 말고 더 맞추기(예: 지금 화면 칸 이름) — 더할 점수. */
  score?: (text: string, subject: NaviSubject | null) => number;
  /** 말 → 값(낱말 길). AI가 고른 경우엔 AI 값 위에 덮는다(말에서 확실히 읽은 것 우선). */
  parse?: (text: string, subject: NaviSubject | null) => NaviArgs;
  /** 되돌리기 어려우면 확인 글. null이면 바로 실행. */
  confirm?: (args: NaviArgs, subject: NaviSubject | null) => string | null;
  run: (input: NaviRun) => Promise<NaviReply>;
};

/** AI에게 보내는 동작 목록(함수 없이). */
export type NaviActionInfo = { id: string; label: string; describe: string; params: Record<string, string>; needs: string | null };

export const actionInfo = (actions: NaviAction[]): NaviActionInfo[] =>
  actions.map((a) => ({ id: a.id, label: a.label, describe: a.describe, params: a.params ?? {}, needs: a.needs ?? null }));

export type ActionHit = { action: NaviAction; score: number };

/** 시키는 말인가 — "해줘·잡아·추가·바꿔·열어…"가 있으면 동작 쪽으로. "어디야"만 있으면 자리 찾기. */
const DO_TAILS = ["해줘", "해 줘", "해주세요", "잡아", "만들어", "추가", "넣어", "바꿔", "켜", "꺼", "알려", "보여", "뭐 남", "남았", "열어", "취소", "공개", "비공개"];

export function soundsLikeDo(text: string): boolean {
  const q = squash(text);
  return DO_TAILS.some((t) => q.includes(squash(t)));
}

/** 말 → 맞는 동작(대상이 맞는 것만). 점수 = 맞은 찾는 말 글자 수 합. */
export function matchActions(text: string, actions: NaviAction[], subject: NaviSubject | null): ActionHit[] {
  const q = squash(text);
  if (!q) return [];
  const hits: ActionHit[] = [];
  for (const action of actions) {
    let score = 0;
    for (const word of action.words) {
      const w = squash(word);
      if (w && q.includes(w)) score += w.length;
    }
    score += action.score?.(text, subject) ?? 0;
    // 대상 화면이 아니어도 고를 수는 있게(실행할 때 "방을 먼저 열어 주세요"), 점수만 낮춘다.
    if (score > 0) hits.push({ action, score: action.needs && subject?.kind !== action.needs ? score * 0.5 : score });
  }
  return hits.sort((a, b) => b.score - a.score);
}

/** 낱말로 바로 고를 만큼 확실한가. */
export const SURE_ACTION = 3;

// ── 말에서 값 꺼내기(한국어·영어) ──

/** "30분" · "1시간" · "한 시간 반" · "90 min" → 분. 없으면 null. */
export function parseMinutes(text: string): number | null {
  const t = text.replace(/\s+/g, "");
  const num = (s: string) => ({ 한: 1, 두: 2, 세: 3, 반: 0.5 })[s as "한"] ?? Number(s);
  const hour = t.match(/(\d+(?:\.\d+)?|한|두|세)시간(반)?/);
  if (hour) return Math.round((num(hour[1]) + (hour[2] ? 0.5 : 0)) * 60);
  const min = t.match(/(\d+)(분|min|mins|minutes?)/i);
  if (min) return Number(min[1]);
  const h = t.match(/(\d+(?:\.\d+)?)(h|hours?)/i);
  if (h) return Math.round(Number(h[1]) * 60);
  return null;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * "오늘·내일·모레·글피·다음 주 월요일·수요일" → 지금부터 며칠 뒤(0 = 오늘). 없으면 null.
 * today = 오늘 요일(0 일요일).
 */
export function parseDayOffset(text: string, today: number): number | null {
  const t = text.replace(/\s+/g, "");
  if (/오늘|today/i.test(t)) return 0;
  if (/모레/.test(t)) return 2;
  if (/글피/.test(t)) return 3;
  if (/내일|tomorrow/i.test(t)) return 1;
  const wd = t.match(/(다음주|담주|이번주)?([일월화수목금토])요일/);
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]);
    if (wd[1] === "다음주" || wd[1] === "담주") {
      // 주는 월요일부터. 다음 주 월요일까지 + 그 주 안에서 며칠째.
      const nextMonday = (1 - today + 7) % 7 || 7;
      return nextMonday + ((target + 6) % 7);
    }
    return (target - today + 7) % 7;
  }
  return null;
}

/** "오후 3시" · "15시" · "3시 반" · "3pm" → 그날 0시부터 분. 오전/오후가 없고 1~7시면 오후로 본다(업무 시간). */
export function parseClock(text: string): number | null {
  const t = text.replace(/\s+/g, "");
  const m = t.match(/(오전|오후|아침|저녁|밤)?(\d{1,2})시(반|(\d{1,2})분)?/);
  if (m) {
    let h = Number(m[2]);
    const min = m[3] === "반" ? 30 : Number(m[4] ?? 0);
    if ((m[1] === "오후" || m[1] === "저녁" || m[1] === "밤") && h < 12) h += 12;
    else if (!m[1] && h >= 1 && h <= 7) h += 12;
    return h * 60 + min;
  }
  const e = t.match(/(\d{1,2})(?::(\d{2}))?(am|pm)/i);
  if (e) {
    let h = Number(e[1]) % 12;
    if (e[3].toLowerCase() === "pm") h += 12;
    return h * 60 + Number(e[2] ?? 0);
  }
  return null;
}

/**
 * 이름 목록 중 말에 나온 것(“민수랑” “하린님”). 닉네임의 첫 마디(“최하린 · 전자공학” → 최하린)와
 * 세 글자 한글 이름의 이름 부분(최하린 → 하린)도 본다. 두 글자 이상만.
 */
export function namesIn(text: string, names: string[]): string[] {
  const q = squash(text);
  return names.filter((name) => {
    const head = name.split(/\s*[·|/(]\s*|\s+/)[0] ?? name;
    const forms = [name, head];
    if (/^[가-힣]{3}$/.test(head)) forms.push(head.slice(1));
    return forms.some((f) => squash(f).length >= 2 && q.includes(squash(f)));
  });
}
