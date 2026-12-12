/**
 * 아이디어 모듈(프로젝트 방)이 이동식 에이전트 비서(lib/navi/actions.ts)에 내놓는 동작.
 * 대상은 "여기"(방이 useNaviSubject로 알린 { kind: "room", id: 카드 }) — 방 밖이면 내 방 중에서 고르게 한다.
 * 실행은 화면 버튼과 같은 API를 부른다(권한·한도는 그 API가 본다). 아래 API가 이 빌드에 없으면(아직 안 합친 기능) "아직 없는 기능"으로 답한다.
 *
 *   meeting.plan      "민수랑 내일 30분 회의 잡아줘"  → /api/ideas/time team·suggest → 시각 버튼 셋 → 누르면 book(참석자에게 알림 — 누르는 것이 확인)
 *   space.add         "여기 보이스룸 하나 추가해줘"   → /api/ideas/space get·save(블록 하나) 또는 generate("…페이지")
 *   space.visibility  "공간 공개로 바꿔줘"           → 확인 뒤 save(visibility)
 *   room.web          "웹에 공개해줘"                → 확인 뒤 /api/ideas room.web
 *   launch.status     "출시 체크리스트 뭐 남았어?"    → room.get → launchChecklist(lib/ideas/launch.ts)
 *   room.open         "출시 칸 열어줘"               → 방이 알린 칸(targets)을 연다
 */
import { ApiError, postAction } from "@community/core/api.ts";
import { ideasApi, roomApi } from "./client";
import { checklistProgress, launchChecklist } from "./launch";
import { namesIn, parseClock, parseDayOffset, parseMinutes, type NaviAction, type NaviArgs, type NaviReply, type NaviRun } from "../navi/actions";
import { BLOCK_WORDS, blockOf, meetingTitle, pickSlots, slotLabel, type Slot } from "./naviParse";
import type { NaviSubject } from "../navi/context";
import { squash } from "../navi/match";

/** 이 빌드에 그 API가 없을 때(라우트가 없어 HTML 404). */
const missing = (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === "UNKNOWN";
const MISSING: NaviReply = { text: "이 기능은 아직 이 서비스에 없어요" };

const ERROR_TEXT: Record<string, string> = {
  NOT_MEMBER: "이 방 멤버만 할 수 있어요",
  NOT_ALLOWED: "이 방에서 할 수 없는 일이에요",
  SIGNED_OUT: "로그인이 필요해요",
  MODULE_OFF: "이 서비스에서 꺼진 기능이에요",
  SPACE_CHANGED: "그새 다른 사람이 공간을 고쳤어요. 다시 시켜 주세요",
  BOOKING_OVERLAP: "그 시각에 이미 잡힌 회의가 있어요",
  TOO_MANY_BOOKINGS: "잡아 둔 회의가 너무 많아요",
  GEN_LIMIT: "오늘 만들기 횟수를 다 썼어요",
  NO_ATTENDEES: "참석자를 찾지 못했어요",
};
function failed(error: unknown): NaviReply {
  if (missing(error)) return MISSING;
  if (error instanceof ApiError) return { text: ERROR_TEXT[error.code] ?? `못 했어요 (${error.code})` };
  return { text: "못 했어요" };
}

/** 대상 방 — 여기가 방이면 그 방, 아니면 내 방 중 고르기 버튼(누르면 같은 동작을 그 방으로). */
async function withRoom(input: NaviRun, then: (cardId: string, title: string) => Promise<NaviReply>): Promise<NaviReply> {
  if (input.subject?.kind === "room") return then(input.subject.id, input.subject.label);
  try {
    const { cards } = await ideasApi.cards();
    const mine = cards.filter((c) => c.joined);
    if (mine.length === 0) return { text: "들어간 프로젝트 방이 없어요" };
    if (mine.length === 1) return then(mine[0].id, mine[0].title);
    return { text: "어느 방에서 할까요?", buttons: mine.slice(0, 6).map((c) => ({ label: c.title, run: () => then(c.id, c.title) })) };
  } catch (error) {
    return failed(error);
  }
}

// ── 회의 잡기(/api/ideas/time) ──

type Member = { id: string; name: string; me: boolean };
const timeCall = <T,>(action: string, body: Record<string, unknown>) => postAction<T>("/api/ideas/time", { action, ...body });

const meetingPlan: NaviAction = {
  id: "meeting.plan",
  label: "회의 잡기",
  words: ["회의 잡", "미팅 잡", "회의 예약", "회의 일정", "일정 잡", "시간 잡", "회의", "미팅", "meeting"],
  describe: "프로젝트 방 멤버들이 겹치는 업무 시간에 회의를 추천하고 고르면 예약한다(참석자에게 알림).",
  params: { people: "참석자 이름 목록(말에 나온 이름, 없으면 비움)", minutes: "길이(분)", day: "오늘=0, 내일=1처럼 며칠 뒤", clock: "원하는 시각(그날 0시부터 분)", title: "회의 제목" },
  needs: "room",
  parse: (text) => {
    const args: NaviArgs = { title: meetingTitle(text) };
    const minutes = parseMinutes(text);
    if (minutes) args.minutes = minutes;
    const day = parseDayOffset(text, new Date().getDay());
    if (day !== null) args.day = day;
    const clock = parseClock(text);
    if (clock !== null) args.clock = clock;
    return args;
  },
  run: (input) =>
    withRoom(input, async (cardId) => {
      try {
        const team = await timeCall<{ members: Member[]; now: number }>("team", { id: cardId });
        const others = team.members.filter((m) => !m.me);
        const said = Array.isArray(input.args.people) ? input.args.people.map(String) : [];
        // 말에서 찾은 이름 + AI가 준 이름(멤버 이름과 맞는 것만).
        const named = new Set([...namesIn(input.text, others.map((m) => m.name)), ...said.flatMap((n) => others.filter((m) => squash(m.name).includes(squash(n)) && squash(n).length >= 2).map((m) => m.name))]);
        const picked = named.size ? others.filter((m) => named.has(m.name)) : others;
        const attendees = [...team.members.filter((m) => m.me), ...picked].map((m) => m.id);
        const minutes = Math.max(15, Math.min(240, Number(input.args.minutes) || 30));
        const day = typeof input.args.day === "number" ? Math.max(0, Math.min(13, input.args.day)) : null;
        const clock = typeof input.args.clock === "number" ? input.args.clock : null;
        const title = String(input.args.title || "회의").slice(0, 40);
        const { slots } = await timeCall<{ slots: Slot[]; unknown: string[] }>("suggest", { id: cardId, attendees, minutes, days: Math.min(14, Math.max(7, (day ?? 0) + 3)) });
        const now = Date.now();
        // 그날 맞는 시각이 없으면 가까운 날로.
        const onDay = pickSlots(slots, now, day, clock);
        const best = onDay.length || day === null ? onDay : pickSlots(slots, now, null, clock);
        const who = picked.length === others.length ? "모두" : picked.map((m) => m.name.split(" · ")[0]).join(", ");
        if (best.length === 0) return { text: `${who} · ${minutes}분 — 2주 안에 겹치는 업무 시간이 없어요` };
        return {
          text: `${who} · ${minutes}분${onDay.length || day === null ? "" : " · 그날은 겹치는 시간이 없어 가까운 시각"} · 고르면 잡고 알림을 보내요`,
          buttons: best.map((slot) => ({
            label: `${slotLabel(slot.start)}${slot.missing.length ? ` · ${slot.missing.join(", ")} 안 됨` : ""}`,
            run: async () => {
              try {
                const booked = await timeCall<{ google: string }>("book", { id: cardId, title, start: slot.start, minutes, attendees });
                return {
                  text: `잡았어요 · ${title} · ${slotLabel(slot.start)} · ${minutes}분`,
                  buttons: [{ label: "구글 캘린더에 넣기", run: () => (window.open(booked.google, "_blank", "noopener"), { text: "" }) }],
                };
              } catch (error) {
                return failed(error);
              }
            },
          })),
        };
      } catch (error) {
        return failed(error);
      }
    }),
};

// ── 공간 블록(/api/ideas/space) ──

type SpaceBlock = { id: string; kind: string; title: string; size: string; tone: string; h: number; share: string };
type Space = { pages: { id: string; title: string; blocks: SpaceBlock[] }[]; at: number; visibility: "private" | "public" };
const spaceCall = <T,>(action: string, id: string, body: Record<string, unknown> = {}) => postAction<T>("/api/ideas/space", { action, id, ...body });

const openTarget = (subject: NaviSubject | null, cardId: string, target: string, label: string) =>
  subject?.kind === "room" && subject.id === cardId && subject.targets?.some((t) => t.id === target) ? [{ label, run: () => (subject.open?.(target), { text: "", close: true }) }] : [];

const spaceAdd: NaviAction = {
  id: "space.add",
  label: "공간에 블록 추가",
  words: ["보이스룸", "블록", "공간", "추가", "넣어", "페이지 만들"],
  describe: "프로젝트 공간에 블록(voice 통화·chat 채팅·notes 메모·checklist 체크리스트)을 하나 넣거나, '…페이지'면 말한 대로 새 페이지를 만든다.",
  params: { kind: "voice | chat | notes | checklist", title: "블록 이름", page: "새 페이지로 만들면 true" },
  needs: "room",
  parse: (text) => {
    const block = blockOf(text);
    return { ...(block ? { kind: block.kind, title: block.title } : {}), ...(/페이지|page/i.test(text) ? { page: true } : {}) };
  },
  run: (input) =>
    withRoom(input, async (cardId) => {
      try {
        if (input.args.page) {
          const made = await spaceCall<{ space: Space; pageId: string }>("generate", cardId, { prompt: input.text.slice(0, 300) });
          const page = made.space.pages.find((p) => p.id === made.pageId);
          return { text: `‘${page?.title ?? "새 페이지"}’ 페이지를 만들었어요 · 블록 ${page?.blocks.length ?? 0}개`, buttons: openTarget(input.subject, cardId, "space", "공간 열기") };
        }
        const kind = typeof input.args.kind === "string" && BLOCK_WORDS.some((b) => b.kind === input.args.kind) ? input.args.kind : null;
        if (!kind) return { text: "어떤 블록을 넣을까요?", buttons: BLOCK_WORDS.map((b) => ({ label: b.title, run: () => spaceAdd.run({ ...input, args: { kind: b.kind, title: b.title } }) })) };
        const title = String(input.args.title || BLOCK_WORDS.find((b) => b.kind === kind)!.title).slice(0, 30);
        const { space } = await spaceCall<{ space: Space }>("get", cardId);
        const page = space.pages[0];
        if (!page) return { text: "공간에 페이지가 없어요" };
        const block: SpaceBlock = { id: `b-${Math.random().toString(36).slice(2, 10)}`, kind, title, size: "full", tone: kind === "voice" ? "accent" : "plain", h: 2, share: "members" };
        const next = { ...space, pages: space.pages.map((p) => (p.id === page.id ? { ...p, blocks: [block, ...p.blocks] } : p)) };
        await spaceCall("save", cardId, { space: next, base: space.at });
        return { text: `‘${page.title}’ 페이지 맨 위에 ‘${title}’ 블록을 넣었어요`, buttons: openTarget(input.subject, cardId, "space", "공간 열기") };
      } catch (error) {
        return failed(error);
      }
    }),
};

const spaceVisibility: NaviAction = {
  id: "space.visibility",
  label: "공간 공개 범위",
  words: ["공간 공개", "공간 비공개", "공간을 공개", "공간을 비공개", "공개 범위"],
  describe: "프로젝트 공간을 공개(누구나 블록이 밖에 보임) 또는 비공개로 바꾼다.",
  params: { visibility: "public | private" },
  needs: "room",
  parse: (text) => ({ ...(/비공개|private|숨겨|닫아/i.test(text) ? { visibility: "private" } : /공개|public|열어/i.test(text) ? { visibility: "public" } : {}) }),
  confirm: (args, subject) => `${subject?.kind === "room" ? `‘${subject.label}’ ` : ""}공간을 ${args.visibility === "private" ? "비공개로" : "공개로"} 바꿀까요?${args.visibility === "private" ? "" : " 멤버가 아닌 사람에게도 ‘누구나’ 블록이 보여요."}`,
  run: (input) =>
    withRoom(input, async (cardId) => {
      const visibility = input.args.visibility === "private" ? "private" : "public";
      try {
        const { space } = await spaceCall<{ space: Space }>("get", cardId);
        if (space.visibility === visibility) return { text: `이미 ${visibility === "public" ? "공개" : "비공개"}예요` };
        await spaceCall("save", cardId, { space: { ...space, visibility }, base: space.at });
        return { text: `공간을 ${visibility === "public" ? "공개" : "비공개"}로 바꿨어요` };
      } catch (error) {
        return failed(error);
      }
    }),
};

// ── 방 웹 공개(/api/ideas room.web) ──

const roomWeb: NaviAction = {
  id: "room.web",
  label: "웹에 공개",
  words: ["웹에 공개", "웹 공개", "웹에서 내려", "웹에서 내리", "웹 페이지 공개"],
  describe: "프로젝트를 웹 둘러보기(/w)에 공개하거나 내린다(카드 만든 사람만).",
  params: { on: "공개면 true, 내리면 false" },
  needs: "room",
  parse: (text) => ({ ...(/내려|내리|비공개|숨겨|off/i.test(text) ? { on: false } : /공개|올려|on/i.test(text) ? { on: true } : {}) }),
  confirm: (args, subject) => `${subject?.kind === "room" ? `‘${subject.label}’을(를) ` : ""}웹에 ${args.on === false ? "내릴까요?" : "공개할까요? 로그인 없이 누구나 볼 수 있어요."}`,
  run: (input) =>
    withRoom(input, async (cardId) => {
      const on = input.args.on !== false;
      try {
        await roomApi.web(cardId, on);
        return { text: on ? "웹에 공개했어요" : "웹에서 내렸어요" };
      } catch (error) {
        return failed(error);
      }
    }),
};

// ── 출시 체크리스트(lib/ideas/launch.ts) ──

const launchStatus: NaviAction = {
  id: "launch.status",
  label: "출시 체크리스트",
  words: ["출시", "체크리스트", "런칭", "launch", "뭐 남았", "남은 거"],
  describe: "프로젝트 방의 출시 체크리스트에서 끝난 것·남은 것을 알려 준다.",
  needs: "room",
  run: (input) =>
    withRoom(input, async (cardId, title) => {
      try {
        const view = await roomApi.get(cardId);
        const room = view.room;
        if (!room.repo) return { text: `‘${title}’ 방에 저장소가 없어요`, buttons: openTarget(input.subject, cardId, "setup", "설정 열기") };
        const items = launchChecklist({ repo: room.repo, repoOk: room.setup.repoOkAt > 0 || room.setup.hookAt > 0, demoUrl: room.demoUrl, hasStructure: Boolean(view.structure), diag: room.setup.launch });
        const { done, total } = checklistProgress(items);
        const left = items.filter((i) => i.state === "todo");
        const who = { auto: "", claude: " · Claude", you: " · 직접" } as const;
        return {
          text: left.length ? `출시 ${done}/${total} · 남은 것 ${left.length}개` : `출시 ${done}/${total} · 다 됐어요`,
          lines: left.map((i) => `${i.label}${who[i.by]}`),
          buttons: openTarget(input.subject, cardId, "launch", "출시 칸 열기"),
        };
      } catch (error) {
        return failed(error);
      }
    }),
};

// ── 방 칸 열기 ──

function targetIn(text: string, subject: NaviSubject | null) {
  const q = squash(text);
  return subject?.targets?.filter((t) => q.includes(squash(t.label))).sort((a, b) => b.label.length - a.label.length)[0] ?? null;
}

const roomOpen: NaviAction = {
  id: "room.open",
  label: "방 칸 열기",
  words: [],
  describe: "지금 프로젝트 방의 칸(지금 대상의 '열 수 있는 칸' 중 하나)을 연다.",
  params: { target: "칸 id" },
  needs: "room",
  // "출시 칸 열어줘" — 방이 알린 칸 이름 + 여는 말.
  score: (text, subject) => {
    const hit = targetIn(text, subject);
    return hit && /열어|열기|가줘|보여|open/i.test(text) ? squash(hit.label).length + 4 : 0;
  },
  parse: (text, subject): NaviArgs => {
    const hit = targetIn(text, subject);
    return hit ? { target: hit.id } : {};
  },
  run: async (input) => {
    const subject = input.subject;
    if (subject?.kind !== "room") return { text: "프로젝트 방을 먼저 열어 주세요" };
    const target = subject.targets?.find((t) => t.id === input.args.target);
    if (!target) return { text: "어느 칸을 열까요?", buttons: (subject.targets ?? []).map((t) => ({ label: t.label, run: () => (subject.open?.(t.id), { text: `${t.label} 칸을 열었어요`, close: true }) })) };
    subject.open?.(target.id);
    return { text: `${target.label} 칸을 열었어요`, close: true };
  },
};

export const IDEAS_NAVI_ACTIONS: NaviAction[] = [meetingPlan, spaceAdd, spaceVisibility, roomWeb, launchStatus, roomOpen];
