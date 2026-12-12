import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts } from "@community/core/server/accountStore.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { readTenant } from "@community/core/server/tenantStore.ts";
import { tenantRole } from "@community/core/server/staffStore.ts";
import { can } from "@/lib/roles";
import { autoThread } from "@/lib/server/workbench";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { currentTenantConfig } from "@/lib/server/tenantConfig";
import { flushHeldLater, notifyLater } from "@/lib/server/notify";
import { REACT_KINDS, cardMembers, cardStatusAt, type IdeaCard, type IdeaPost, type ReactKind } from "@/lib/ideas/rules";
import {
  addComment,
  createCard,
  createPost,
  joinCardSeat,
  leaveCardSeat,
  listCards,
  listComments,
  listPosts,
  pickCallTargets,
  reactPost,
  readBlocks,
  readCard,
  setCardLook,
  readPost,
  readSkill,
  removePost,
  reportPost,
  saveSkill,
  setBlock,
  setHidden,
} from "@/lib/server/ideasStore";
import {
  addCommand,
  addDecision,
  addLink,
  addMessage,
  addTask,
  addThreadItem,
  addTimeline,
  listMessages,
  listThread,
  readRoom,
  readStructure,
  refreshStructure,
  removeLink,
  removeTask,
  rotateSecret,
  setAreaPaths,
  setGithubLogin,
  setOwner,
  setRepo,
  setDemoUrl,
  setSetup,
  setStructureUrl,
  setWeb,
  toggleWaitlist,
  updateTask,
} from "@/lib/server/roomStore";
import { runAutoSetupLater, runAutoSyncLater, runDiagnoseLater } from "@/lib/server/roomAutoLater";
import { accountForLogin, branchFor, cleanCommand, codeownersText, commandIssue, contributionsOf, structureImage, taskForBranch, type Room, type RoomTask, type StructureFeatureView, type StructureScreenView } from "@/lib/ideas/room";
import { autoCanRun, githubLinks, syncCheckDue } from "@/lib/ideas/setup";
import { briefText, groupPrompt, parseGroups, rankRequests, refContext, type RankedRequest } from "@/lib/ideas/requests";
import { draftPrompt, isLive, parseDrafts, summaryPrompt, transcriptOf, youtubeEmbed, type Meeting } from "@/lib/ideas/meeting";
import { ideasAiReady } from "@/lib/server/ideasAi";
import { askWithCredits, cancelTopUp, creditsUsage, creditsView, requestTopUp } from "@/lib/server/ideasCredits";
import { labelAgents, onHumanChat, onHumanComment, onHumanPost } from "@/lib/server/agents";
import { runAgentsLater } from "@/lib/server/agentsLater";
import { hideChat, likeChat, linkChatRequest, readChat, readStage, sayInChat, setStage } from "@/lib/server/publicChatStore";
import { topAgreed } from "@/lib/ideas/publicChat";
import { ROUND_RULES, countVotes, orderFor, untried, type Round } from "@/lib/ideas/round";
import { closeRoundNow, decide, extendRound, listPastRounds, openRound, readRound, tryCandidate, voteRound } from "@/lib/server/roundStore";
import {
  closeMeeting,
  dropDraft,
  hideMeetingMessage,
  linkRequest,
  listMeetingRecords,
  muteInMeeting,
  openMeeting,
  readMeeting,
  saveMeetingSummary,
  sayInMeeting,
  setDrafts,
  setMeetingDemo,
} from "@/lib/server/meetingStore";
import { INTRO_LIMITS, cleanIntroEdit, introView, shotFromDataUrl, type IntroStored } from "@/lib/ideas/intro";
import { dropUserShot, editIntro, putShot, readIntro } from "@/lib/server/introStore";
import { addRequest, likeRequest, listRequests, markTried, mergeRequest, pinRequest, readTried, setRequestStatus, takeRequest } from "@/lib/server/requestStore";

export const dynamic = "force-dynamic";
// 저장소 자동 준비(AI 구조도 만들기)가 응답 뒤 after()에서 돈다 — 몇 분까지.
export const maxDuration = 300;

/**
 * 아이디어·사람 찾기(`ideas` 모듈). 로그인 필요.
 *
 *   home { kind?, tag? }            → { posts(보기용), skill, canModerate, now }   최근 글(차단한 사람 글 빼고)
 *   post { kind, text, tags }       → { post }        글쓰기(하루 5개). 사람 찾기 글이면 태그가 겹치는 사람에게 바로 알림
 *   react { id, react }             → { post }        반응 켜고 끄기(want·can·have)
 *   thread { id }                   → { post, comments(이름) }
 *   comment { id, text, can }       → { post }        댓글, 또는 사람 찾기 글에 "가능해요" 응답(글쓴이에게 알림)
 *   report { id } / block { account, on }             신고(3명이면 숨김) / 차단
 *   remove { id }                   → { ok }          내 글 지우기(관리자는 아무 글)
 *   skill.save { tags, open, notify } → { skill }     기술 태그·여유 있음·알림 받기
 *   cards                           → { cards(보기용) }
 *   card.start { postId?, title, problem, roles[{name,need}], joinAs? } → { card }   프로젝트 만들어볼게요. 글쓴이·가능해요 응답자에게 알림
 *   card.join { id, roleId } / card.leave { id }      → { card }   역할 자리에 합류·빠지기. 다 차면 시작, 멤버에게 알림
 *   card.look { id, kind: icon|image|card, line, category, image? } → { card }   카드 모양(만든 사람만). image: data URL = 새 그림, "" = 지움, 없음 = 그대로
 *     그림 받기: GET /api/ideas/look?t=<가게>&c=<카드>&v=<버전>(로그인 없이, 오래 캐시)
 *
 * 프로젝트 방(카드 멤버만, id = 카드)
 *   room.get { id }                 → { card, room(비밀 값·웹훅 주소 포함), members(이름·GitHub), messages, codeowners, contributions }
 *   room.messages { id, since }     → { messages }   since(ms) 뒤 대화만(앱이 몇 초마다 부름)
 *   room.say { id, text, ref? }     → { message }  ref = 구조도 대상 { kind: screen|part|feature|action, id, label }
 *   room.task.add { id, title, area, assignee } / room.task.update { id, taskId, status?, assignee?, area? } / room.task.remove { id, taskId }
 *   명령 스레드(작업실 — 토의 → 의견 취합 → 명령):
 *   room.cmd.add { id, text, title?, from?, agent?, area?, assignee? } → { task, issueUrl }
 *       명령 = 할 일 + 스레드. agent면 @claude에게 맡김 — issueUrl = 본문(@claude 지시 + 근거 + 이어 줄 표시)을 채운 GitHub 새 이슈 주소
 *       (저장소가 있을 때). 멤버가 GitHub에서 올리면 웹훅(issues)이 이슈를 명령에 잇고, 댓글·PR·미리보기가 스레드에 쌓인다
 *   room.cmd.get { id, taskId }     → { task, items(이름), issueUrl, commentUrl }
 *   room.cmd.say { id, taskId, text, agent? } → { item, copy?, open? }  추가 명령. agent면 copy = "@claude …", open = 이슈 댓글 칸
 *   room.cmd.share { id, taskId }   공개회의실 업데이트에 올리기(타임라인 note "반영 · 제목")
 *   room.decide { id, text }        결정 기록(공개 타임라인에도)
 *   room.link.add { id, label, url } / room.link.remove { id, linkId }
 *   room.paths { id, roleId, paths } 영역(역할) 저장소 경로 → CODEOWNERS
 *   room.github { id, login }       내 GitHub 아이디 / room.repo { id, repo } / room.rotate { id }  웹훅 비밀 값 새로
 *   room.structure.url { id, url }  구조도 원본("self" 또는 raw.githubusercontent.com의 structure.json) — 바꾸면 바로 가져옴
 *   room.structure.refresh { id }   → { structure }  구조도 다시 가져오기
 *   room.demo { id, url }           데모 주소("self" 또는 https, ""면 지움) — 방 안 창으로 연다
 *   room.auto { id, rebuild? }        저장소 자동 준비 다시(데모 찾기·구조도 — rebuild면 구조도를 새로 만듦). 응답 뒤에 돌고 방의 setup.auto로 상태
 *   room.launch { id }                저장소 진단 다시(구상·제작 중·웹만·앱 — AI 없이). 응답 뒤에 돌고 방의 setup.launch로 결과
 *   room.setup { id, agent?, model?, skip? }  시작 단계: 에이전트("claude"·"none")·모델·코드 없는 프로젝트로 접기
 *   room.web { id, on }             웹 둘러보기(/w)에 공개·내리기(카드 만든 사람만). 공개 페이지는 이름 없이 자리·진행만
 *   room.owner { id, nodeId, on }   블록 맡기(나)·놓기(내 것, 또는 카드 만든 사람이 아무 블록)
 *   room.intro.edit { id, section: overview|demo|structure, value }   서비스 소개 칸 고치기(value null = 자동으로 되돌림)
 *   room.intro.edit { id, section: feature, item: 화면, title?, text?, hidden?, reset? } / { section: features, reset: true }   기능 한 장 고치기·숨기기
 *   room.intro.shot { id, screen, image }   사용샷 직접 올리기(data URL, 450KB 안 — 자동 캡처가 덮지 않음), image "" = 지우고 자동으로
 *   서비스 소개 자동 캡처는 /api/ideas/shot(라우트 머리 주석 — 저장소 GitHub Actions가 배포 뒤 화면마다 찍어 올림)
 * 공개(가게 회원 누구나)
 *   public { id }                   → { card, timeline(이름), waitlist(수), waiting, contributions, demoUrl, meeting(회의 중), round(지금 후보 고르기),
 *                                       screens(구조도 화면 — 캡처 주소를 풀어서, 보기 전용), updates(반영·결정·회의 최근 10개),
 *                                       intro(서비스 소개 — 개요·기능(사용샷)·데모·구조도, 자동 + 고친 칸, 숨긴 기능 빼고) }
 *   wait { id }                     → 써보고 싶어요 대기 명단 넣기·빼기
 *   tried { id }                    → { ok }  데모를 열었음(그 사람의 공감은 2로 센다)
 *   credits.get { id }             → { left, free, paid, monthlyFree, prices, days[{ day, byFeature }](최근 30일), daysLeft, topup }  카드(팀) AI 크레딧 추이(멤버)
 *                                    topup = { account, packs, requests } 무통장입금 충전(DEPOSIT_ACCOUNT 있을 때, 없으면 null)
 *   credits.topup { id, pack }     → credits.get과 같음   충전 신청(pack = 상품 번호) — 안내 금액(가격 − 끝자리)을 이체하면 입금 확인 뒤 충전. 지갑마다 열린 신청 3개까지(TOO_MANY_OPEN)
 *   credits.cancel { id, deposit } → credits.get과 같음   열린 충전 신청 취소
 * 요청(가게 회원 누구나 남기고 공감, 정리는 아래 권한) → 모두 { requests, canManage, canTake }
 *   req.list { id }                → { requests, canManage, canTake, aiReady, credits(카드 만든 사람·AI 있을 때 { left, prices }) }
 *   req.add { id, text, kind: change|bug, ref? }   하루 10개
 *   req.like { id, reqId }                         공감 켜고 끄기(내 요청 빼고)
 *   req.merge { id, reqId, into }                  대표 요청 밑으로 묶기(into "" = 풀기) — 카드 만든 사람
 *   req.pin { id, reqId, on } / req.status { id, reqId, status: open|taken|done|closed } — 카드 만든 사람(맡은 사람은 done)
 *   req.take { id, reqId }                         맡기(멤버) — 방 할 일이 생김(브랜치 t/<id6>)
 *   req.brief { id, reqId }        → { text }      작업 요청서(마크다운, 멤버) — 자기 에이전트에 붙인다
 *   req.suggest { id }             → { groups[{ into{id,text}, items[{id,text}] }], credits }  AI 묶음 제안(카드 만든 사람, 키 있을 때, 크레딧 1 — 모자라면 CREDITS_SHORT) — 누르면 req.merge
 * 데모 가상 사용자(agents 모듈 + 데모 가게, lib/server/agents.ts): 이름 뒤 (가상), 사람 글·댓글·회의 채팅에 1~10분 뒤 반응. 설정은 /api/agents
 * 공개 채팅(사용자 화면 "채팅" 칸 — 회의가 없어도 늘 열림, 가게 회원 누구나)
 *   chat.get { id, since }         → { messages(since 뒤), hiddenIds, isHost, meeting(회의 중이면), likes{글: 수}, liked[내가 공감한 글], top[공감 많은 글 3], stage(무대 화면 id) }  3초마다
 *   chat.like { id, msgId }       공감 넣기/빼기(가게 회원 누구나, 내 글 빼고) → { on }
 *   chat.stage { id, screen }     무대에 구조도 화면 띄우기(멤버, "" = 내리기)
 *   chat.say { id, text, kind: chat|suggest, ref? }   한 사람 3초에 한 글, 건의 하루 10개(멤버는 제한 없음). ref = 구조도 "고치자" 대상(건의가 됨)
 *   chat.hide { id, msgId, hidden } / chat.request { id, msgId }   멤버: 숨기기·글 → 요청(쓴 사람 이름으로, 대상 그대로)
 * 공개회의실(가게 회원 누구나 보고 글, 진행자 = 카드 멤버)
 *   meet.get { id, since, records? } → { meeting(없으면 null), messages(since 뒤), hiddenIds, isHost, aiReady, credits(진행자·AI 있을 때 { left, prices }), records(since 0이거나 records일 때), previews(진행자) }  3초마다
 *   meet.open { id, title, streamUrl? }   회의 열기(멤버) — 멤버·써보고 싶어요 명단에 알림
 *   meet.say { id, text, kind: chat|suggest }   한 사람 3초에 한 글, 건의는 회의당 5개(진행자는 제한 없음), 막힌 사람은 못 씀
 *   meet.hide { id, msgId, hidden } / meet.mute { id, msgId, on }(그 글 쓴 사람을 이 회의에서 막기) / meet.demo { id, url }("self"·https·"")
 *   meet.request { id, msgId }     글 → 요청(쓴 사람 이름으로)
 *   meet.draft { id }              AI가 채팅·건의에서 요청 초안(진행자, 키 있을 때, 크레딧 1) / meet.draft.accept { id, draftId, text } / meet.draft.drop { id, draftId }
 *   meet.close { id, summary? }    끝내기 — 요약이 비면 AI 초안(키·크레딧 있을 때), 방 타임라인에 남김
 *   meet.summary { id, meetingId, summary }   끝난 회의 요약 고치기(진행자)
 * 후보 라운드(써보고 고르기 — 보기·써보기는 가게 회원 누구나, 고르기는 멤버 + 써보고 싶어요 명단)
 *   round.get { id }               → { round(나에게 맞춘 순서·A·B·C), past, canOpen, canManage, eligible, prs(멤버: 미리보기 있는 열린 PR) }
 *   round.open { id, title, task, days, candidates[{ label, url, prs?, mine? }], keep }   후보 2~4개(지금 그대로 포함), 한 번에 하나(멤버)
 *   round.try { id, cand, ms }     써 본 시간(한 번에 20초까지 — 앱이 10초마다)
 *   round.vote { id, cand, reason }   모든 후보를 60초 이상 써 본 뒤, 내 후보는 못 고름, 이유 필수, 다시 고르면 마지막 것만
 *   round.close / round.extend { id }  손으로 마감·한 번 3일 연장(연 사람·카드 만든 사람)
 *   round.decide { id, cand, reason }  표가 모자라거나 같을 때 카드 만든 사람이 정함
 *   마감 시각이 지나면 읽을 때 닫는다: 5표 이상 + 1등 하나 → 그 후보, 표가 모자라면 한 번 3일 연장, 그다음은 카드 만든 사람이 정함.
 *   이긴 후보의 PR이 모두 합쳐지면 "반영됨"(웹훅으로 들어온 PR 상태에서 계산).
 * GitHub 웹훅은 /api/ideas/github?t=<가게>&card=<카드>(라우트 머리 주석).
 *
 * 가게 관리자·매니저(src/lib/roles.ts "ideas"): hide { id, hidden }
 */
async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const statusOf = (error: string) =>
  error === "NOT_FOUND" ? 404 : error === "TOO_MANY_POSTS" || error === "TOO_MANY_CARDS" ? 429 : error === "BAD_IMAGE" || error === "BAD_LOOK" || error === "BAD_URL" || error === "EMPTY_TEXT" || error === "BAD_CANDIDATE" || error === "NEED_REASON" ? 400 : error === "MEET_MUTED" || error === "NOT_TESTER" || error === "OWN_CANDIDATE" ? 403 : error === "MEET_SLOW" || error === "MEET_SUGGESTS" ? 429 : error === "CREDITS_SHORT" ? 402 : 409;

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  // 데모 가상 사용자(agents 모듈)는 어디서든 이름 뒤에 (가상) — 실제 사람으로 보이지 않게.
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"])));
}

/** 앱에 보낼 글: 반응은 수와 내가 눌렀는지만, 신고자는 빼고. */
function postView(post: IdeaPost, me: string, names: Map<string, string>) {
  const counts = Object.fromEntries(REACT_KINDS.map((k) => [k, post.reacts[k].length])) as Record<ReactKind, number>;
  const mine = Object.fromEntries(REACT_KINDS.map((k) => [k, post.reacts[k].includes(me)])) as Record<ReactKind, boolean>;
  return {
    id: post.id,
    kind: post.kind,
    author: post.author,
    authorName: names.get(post.author) ?? "알 수 없음",
    text: post.text,
    tags: post.tags,
    at: post.at,
    counts,
    mine,
    comments: post.comments,
    answers: post.answers,
    firstAnswerMs: post.firstAnswerMs,
    notified: post.notified,
    hidden: post.hidden,
    reported: post.reports.includes(me),
    cards: post.cards,
    own: post.author === me,
  };
}

function cardView(card: IdeaCard, me: string, names: Map<string, string>, now: number) {
  return {
    ...card,
    status: cardStatusAt(card, now),
    creatorName: names.get(card.creator) ?? "알 수 없음",
    roles: card.roles.map((r) => ({ ...r, names: r.members.map((id) => names.get(id) ?? "알 수 없음"), mine: r.members.includes(me) })),
    joined: card.roles.some((r) => r.members.includes(me)),
  };
}

/** 앱에 보낼 요청: 남긴 사람·공감한 사람 이름은 빼고 수와 내 것만. 맡은 사람은 이름(멤버). */
function requestView(item: RankedRequest, me: string, names: Map<string, string>) {
  const r = item.request;
  return {
    id: r.id,
    text: r.text,
    kind: r.kind,
    ref: r.ref ?? null,
    at: r.at,
    likes: r.likes.length,
    liked: r.likes.includes(me),
    own: r.author === me,
    pinned: r.pinned,
    status: r.status,
    takerName: r.taker ? (names.get(r.taker) ?? "알 수 없음") : null,
    mine: r.taker === me,
    children: item.children.map((c) => ({ id: c.id, text: c.text, at: c.at, likes: c.likes.length, liked: c.likes.includes(me), own: c.author === me })),
    people: item.people,
    triedPeople: item.triedPeople,
  };
}

/** 회의 화면에 보낼 것: 막힌 사람 목록·초안은 진행자에게만. */
function meetingView(m: Meeting, me: string, isHost: boolean) {
  return {
    id: m.id,
    title: m.title,
    streamUrl: m.streamUrl,
    embed: youtubeEmbed(m.streamUrl),
    startedAt: m.startedAt,
    endedAt: m.endedAt,
    demoUrl: m.demoUrl,
    summary: m.summary,
    requests: m.requests.length,
    muted: m.muted.includes(me),
    drafts: isHost ? m.drafts : [],
  };
}

/** 사용자 화면 구조도(보기 전용): 화면 이름·캡처 주소(원본 옆으로 풀어서)·구역 이름. */
function publicScreens(room: Room, structure: { screens?: StructureScreenView[] } | null) {
  if (!structure?.screens || !room.structureUrl) return [];
  return structure.screens.map((s) => ({ id: s.id, label: s.label, image: structureImage(room, s.image), parts: s.parts.map((p) => ({ id: p.id, label: p.label, parent: p.parent ?? null, kind: p.kind ?? "part" })) }));
}

/** 서비스 소개 보기(intro.ts introView) — 사용샷 주소는 /api/ideas/shot(앱은 가게·API 주소를 붙여 씀). */
function introOf(card: IdeaCard, room: Room, structure: { features: StructureFeatureView[]; screens?: StructureScreenView[] } | null, stored: IntroStored, members: boolean) {
  const repoImages = Object.fromEntries(publicScreens(room, structure).map((s) => [s.id, s.image]));
  return introView(
    { title: card.title, problem: card.problem, demoUrl: room.demoUrl, structure: structure ? { features: structure.features, screens: structure.screens ?? [] } : null, repoImages, source: room.structureUrl === "auto" ? room.setup.auto.source : room.structureUrl },
    stored,
    (screen, kind, v) => `/api/ideas/shot?c=${card.id}&s=${encodeURIComponent(screen)}&k=${kind}&v=${v}`,
    members,
  );
}

async function roundBrief(cardId: string, now: number): Promise<{ title: string; status: Round["status"] } | null> {
  const round = await readRound(cardId, now);
  return round ? { title: round.title, status: round.status } : null;
}

async function liveMeetingOf(cardId: string): Promise<{ title: string; startedAt: number } | null> {
  const meeting = await readMeeting(cardId);
  return isLive(meeting) ? { title: meeting.title, startedAt: meeting.startedAt } : null;
}

/**
 * 라운드를 이 사람에게 보여 줄 모양: 후보 순서는 사람마다 무작위, 글자(A·B·C)는 그 순서대로 다시 붙인다(같은 글자로 몰아 주기 막기).
 * 열려 있는 동안 만든 사람·후보별 표·이유는 숨기고, 끝나면 모두 공개.
 */
function roundView(round: Round, me: string, room: Room, names: Map<string, string>, linked: (prs: number[]) => string[]) {
  const open = round.status === "open";
  const counts = countVotes(round);
  const mine = round.tries[me] ?? {};
  const order = open ? orderFor(round.candidates, me, round.id) : round.candidates;
  const winner = round.candidates.find((c) => c.id === round.result?.winner) ?? null;
  const merged = Boolean(winner && (winner.keep || (winner.prs.length > 0 && winner.prs.every((n) => room.prs.find((p) => p.number === n)?.state === "merged"))));
  return {
    id: round.id,
    title: round.title,
    task: round.task,
    openedAt: round.openedAt,
    closesAt: round.closesAt,
    extended: round.extended,
    status: round.status,
    quorum: ROUND_RULES.quorum,
    tryMs: ROUND_RULES.tryMs,
    votes: Object.keys(round.votes).length,
    myVote: round.votes[me] ? { cand: round.votes[me].cand, reason: round.votes[me].reason } : null,
    untried: untried(round, me),
    candidates: order.map((c, i) => ({
      id: c.id,
      letter: open ? "ABCD"[i] : c.letter,
      label: c.label,
      url: c.url,
      keep: c.keep,
      tried: Math.min(mine[c.id] ?? 0, ROUND_RULES.tryMs),
      mine: c.makers.includes(me),
      ...(open
        ? {}
        : {
            count: counts[c.id] ?? 0,
            makers: c.makers.map((a) => names.get(a) ?? "알 수 없음"),
            prs: c.prs.map((n) => {
              const pr = room.prs.find((p) => p.number === n);
              return { number: n, url: pr?.url ?? "", state: pr?.state ?? "open" };
            }),
            requests: linked(c.prs),
            reasons: Object.values(round.votes).filter((v) => v.cand === c.id).map((v) => v.reason),
          }),
    })),
    result: round.result ? { winner: round.result.winner, by: round.result.by, reason: round.result.reason } : null,
    merged,
  };
}

async function handlePOST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad(request, "Invalid JSON");
  }
  const auth = requestAuth(request);
  if (!auth) return bad(request, "SIGNED_OUT", 401);
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const me = auth.accountId;
  const tenantId = currentTenant();
  const now = Date.now();
  const action = str(body.action);
  const moderator = async () => {
    const tenant = await readTenant(tenantId);
    return Boolean(tenant && can(await tenantRole(tenant, me), "ideas"));
  };
  // 가상 사용자(agents 모듈, 데모 가게만): 응답을 보낸 뒤 때가 된 대본·반응을 처리한다.
  runAgentsLater();
  // 개인·집중 시간이라 미뤄 둔 알림과 회의 시작 알림(가용 시간 타임라인) — 때가 된 것을 응답 뒤에 보낸다.
  flushHeldLater();
  const quietly = (work: Promise<unknown>) => work.catch((error) => console.error("[agents]", error));

  if (action === "home") {
    const kind = body.kind === "idea" || body.kind === "call" ? body.kind : undefined;
    const tag = str(body.tag).replace(/[#\s]/g, "").toLowerCase() || undefined;
    const [blocked, skill, canModerate] = await Promise.all([readBlocks(me), readSkill(me), moderator()]);
    const posts = (await listPosts({ kind, tag, blocked, withHidden: canModerate })).slice(0, 60);
    const names = await namesOf(posts.map((p) => p.author));
    return jsonWithCors(request, { posts: posts.map((p) => postView(p, me, names)), skill, canModerate, now });
  }

  if (action === "post") {
    const result = await createPost(me, body, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const post = result.value;
    await quietly(onHumanPost("ideas", post, now));
    if (post.kind === "call") {
      const targets = await pickCallTargets(post, now);
      notifyLater(targets, { body: `${post.text.slice(0, 60)} · #${post.tags.join(" #")}`, tag: `ideas-call-${post.id}` }, me);
    }
    const names = await namesOf([me]);
    return jsonWithCors(request, { post: postView((await readPost(post.id)) ?? post, me, names) });
  }

  if (action === "react") {
    const react = str(body.react) as ReactKind;
    if (!REACT_KINDS.includes(react)) return bad(request, "BAD_KIND");
    const result = await reactPost(str(body.id), react, me);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    return jsonWithCors(request, { post: postView(result.value, me, await namesOf([result.value.author])) });
  }

  if (action === "thread") {
    const post = await readPost(str(body.id));
    if (!post || (post.hidden && !(await moderator()))) return bad(request, "NOT_FOUND", 404);
    const [comments, blocked] = await Promise.all([listComments(post.id), readBlocks(me)]);
    const shown = comments.filter((c) => !blocked.includes(c.author));
    const names = await namesOf([post.author, ...shown.map((c) => c.author)]);
    return jsonWithCors(request, {
      post: postView(post, me, names),
      comments: shown.map((c) => ({ ...c, authorName: names.get(c.author) ?? "알 수 없음", own: c.author === me })),
    });
  }

  if (action === "comment") {
    const result = await addComment(str(body.id), me, { text: body.text, can: body.can, replyTo: body.replyTo }, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const { post, comment, parent } = result.value;
    await quietly(onHumanComment("ideas", { postId: post.id, postAuthor: post.author, commentId: comment.id, author: me, parent: parent ? { id: parent.id, author: parent.author } : null }, now));
    const names = await namesOf([post.author, me]);
    notifyLater([...new Set([post.author, ...(parent ? [parent.author] : [])])], { body: `${comment.kind === "can" ? "가능해요" : parent ? "답글" : "댓글"} · ${names.get(me)} · ${comment.text.slice(0, 50)}`, tag: `ideas-c-${post.id}` }, me);
    return jsonWithCors(request, { post: postView(post, me, names) });
  }

  if (action === "report") {
    const result = await reportPost(str(body.id), me);
    return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
  }

  if (action === "block") {
    const target = str(body.account);
    if (!target) return bad(request, "NOT_FOUND", 404);
    return jsonWithCors(request, { blocked: await setBlock(me, target, body.on !== false) });
  }

  if (action === "remove") {
    const post = await readPost(str(body.id));
    if (!post) return bad(request, "NOT_FOUND", 404);
    if (post.author !== me && !(await moderator())) return bad(request, "NOT_OWNER", 403);
    await removePost(post.id);
    return jsonWithCors(request, { ok: true });
  }

  if (action === "skill.save") {
    return jsonWithCors(request, { skill: await saveSkill(me, body, now) });
  }

  if (action === "cards") {
    const cards = await listCards();
    const names = await namesOf(cards.flatMap((c) => [c.creator, ...cardMembers(c)]));
    return jsonWithCors(request, { cards: cards.map((c) => cardView(c, me, names, now)), now });
  }

  if (action === "card.start") {
    const result = await createCard(me, body, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const card = result.value;
    if (card.postId) {
      const [post, comments] = await Promise.all([readPost(card.postId), listComments(card.postId)]);
      const invite = [post?.author ?? "", ...comments.filter((c) => c.kind === "can").map((c) => c.author)].filter(Boolean);
      notifyLater(invite, { body: `프로젝트 시작 · ${card.title}`, tag: `ideas-card-${card.id}` }, me);
    }
    const names = await namesOf([me]);
    return jsonWithCors(request, { card: cardView(card, me, names, now) });
  }

  if (action === "card.join") {
    const result = await joinCardSeat(str(body.id), str(body.roleId), me, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const { card, started } = result.value;
    const members = cardMembers(card);
    if (started) {
      await addTimeline(card.id, { kind: "start", text: card.title, account: null, at: now });
      notifyLater(members, { body: `자리가 다 찼어요 · ${card.title}`, tag: `ideas-card-${card.id}` });
    }
    else notifyLater([card.creator], { body: `합류 · ${card.title}`, tag: `ideas-card-${card.id}` }, me);
    return jsonWithCors(request, { card: cardView(card, me, await namesOf([card.creator, ...members]), now) });
  }

  if (action === "card.leave") {
    const result = await leaveCardSeat(str(body.id), me, now);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    const card = result.value;
    return jsonWithCors(request, { card: cardView(card, me, await namesOf([card.creator, ...cardMembers(card)]), now) });
  }

  if (action === "card.look") {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    if (card.creator !== me) return bad(request, "NOT_OWNER", 403);
    const result = await setCardLook(card.id, body);
    if (!result.ok) return bad(request, result.error, statusOf(result.error));
    return jsonWithCors(request, { card: cardView(result.value, me, await namesOf([card.creator, ...cardMembers(card)]), now) });
  }

  if (action === "card.get") {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    return jsonWithCors(request, { card: cardView(card, me, await namesOf([card.creator, ...cardMembers(card)]), now) });
  }

  // ── 프로젝트 방 ──
  if (action === "public" || action === "wait") {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    let room = await readRoom(card.id);
    if (action === "wait") {
      const result = await toggleWaitlist(card.id, me);
      if (result.ok) room = result.value;
    }
    const names = await namesOf([card.creator, ...cardMembers(card), ...room.timeline.flatMap((e) => (e.account ? [e.account] : []))]);
    const contributions = contributionsOf(room.timeline);
    const [structure, intro] = await Promise.all([readStructure(card.id), readIntro(card.id)]);
    return jsonWithCors(request, {
      card: cardView(card, me, names, now),
      timeline: room.timeline.map((e) => ({ ...e, name: e.account ? (names.get(e.account) ?? "알 수 없음") : null })).reverse(),
      waitlist: room.waitlist.length,
      waiting: room.waitlist.includes(me),
      demoUrl: room.demoUrl,
      meeting: await liveMeetingOf(card.id),
      round: await roundBrief(card.id, now),
      screens: publicScreens(room, structure),
      intro: introOf(card, room, structure, intro, false),
      updates: room.timeline
        .filter((e) => e.kind === "merge" || e.kind === "decision" || e.kind === "note")
        .slice(-10)
        .reverse()
        .map((e) => ({ kind: e.kind, text: e.text, at: e.at })),
      contributions: Object.entries(contributions).map(([account, c]) => ({ account, name: names.get(account) ?? "알 수 없음", ...c })),
    });
  }

  if (action === "tried") {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    await markTried(card.id, me);
    return jsonWithCors(request, { ok: true });
  }

  if (action === "credits.get" || action === "credits.topup" || action === "credits.cancel") {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    if (!cardMembers(card).includes(me)) return bad(request, "NOT_MEMBER", 403);
    if (action === "credits.topup") {
      const made = await requestTopUp(card.id, Number(body.pack), me);
      if (!made.ok) return bad(request, made.error, made.error === "DEPOSIT_OFF" ? 503 : made.error === "BAD_PACK" ? 400 : 409);
    }
    if (action === "credits.cancel" && !(await cancelTopUp(card.id, str(body.deposit)))) return bad(request, "NOT_FOUND", 404);
    return jsonWithCors(request, await creditsUsage(card.id, Date.now()));
  }

  if (action.startsWith("req.")) {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    const members = cardMembers(card);
    const canManage = card.creator === me;
    const canTake = members.includes(me);
    const reqId = str(body.reqId);
    const ranked = async () => rankRequests(await listRequests(card.id), await readTried(card.id), now);
    const reply = async () => {
      const list = await ranked();
      const names = await namesOf(list.flatMap((r) => (r.request.taker ? [r.request.taker] : [])));
      const aiReady = canManage && ideasAiReady();
      return jsonWithCors(request, { requests: list.map((r) => requestView(r, me, names)), canManage, canTake, aiReady, credits: aiReady ? await creditsView(card.id) : null });
    };
    const after = async (result: { ok: true } | { ok: false; error: string }) => (result.ok ? reply() : bad(request, result.error, statusOf(result.error)));

    if (action === "req.list") return reply();
    if (action === "req.add") {
      const added = await addRequest(card.id, me, { text: body.text, kind: body.kind, ref: body.ref }, now);
      // 작업 방식에서 "새 요청"을 켰으면 에이전트 스레드로(lib/server/workbench.ts autoThread).
      if (added.ok && typeof body.text === "string") await autoThread(card, "request", body.text, me, now);
      return after(added);
    }
    if (action === "req.like") return after(await likeRequest(card.id, reqId, me));
    if (action === "req.take") {
      if (!canTake) return bad(request, "NOT_MEMBER", 403);
      const target = (await listRequests(card.id)).find((r) => r.id === reqId);
      if (!target) return bad(request, "NOT_FOUND", 404);
      if (target.status !== "open") return bad(request, "REQ_TAKEN", 409);
      const added = await addTask(card.id, { title: target.text.split("\n")[0], area: "", assignee: me }, now);
      if (!added.ok) return bad(request, added.error, statusOf(added.error));
      return after(await takeRequest(card.id, reqId, me, added.value.tasks.at(-1)!.id));
    }
    if (action === "req.brief") {
      if (!canTake) return bad(request, "NOT_MEMBER", 403);
      const item = (await ranked()).find((r) => r.request.id === reqId);
      if (!item) return bad(request, "NOT_FOUND", 404);
      const [room, structure] = await Promise.all([readRoom(card.id), readStructure(card.id)]);
      const task = room.tasks.find((t) => t.id === item.request.taskId);
      const text = briefText({
        project: card.title,
        repo: room.repo,
        branch: task ? branchFor(task) : null,
        ranked: item,
        context: refContext(item.request.ref, structure ? { features: structure.features, screens: structure.screens ?? [] } : null),
      });
      return jsonWithCors(request, { text });
    }
    if (action === "req.status") {
      const target = (await listRequests(card.id)).find((r) => r.id === reqId);
      const takerDone = target?.taker === me && body.status === "done";
      if (!canManage && !takerDone) return bad(request, "NOT_OWNER", 403);
      return after(await setRequestStatus(card.id, reqId, body.status));
    }
    if (!canManage) return bad(request, "NOT_OWNER", 403);
    if (action === "req.suggest") {
      const open = (await ranked()).filter((r) => r.request.status === "open").map((r) => r.request).slice(0, 60);
      if (open.length < 2) return jsonWithCors(request, { groups: [] });
      const reply = await askWithCredits(card.id, "group", groupPrompt(card.title, open));
      if (!reply.ok) return bad(request, reply.error, reply.error === "CREDITS_SHORT" ? 402 : 503);
      const text = new Map(open.map((r) => [r.id, r.text]));
      const groups = parseGroups(reply.text, open).map((g) => ({ into: { id: g.into, text: text.get(g.into) ?? "" }, items: g.ids.map((id) => ({ id, text: text.get(id) ?? "" })) }));
      return jsonWithCors(request, { groups, credits: await creditsView(card.id) });
    }
    if (action === "req.merge") return after(await mergeRequest(card.id, reqId, str(body.into)));
    if (action === "req.pin") return after(await pinRequest(card.id, reqId, body.on !== false));
    return bad(request, "UNKNOWN_ACTION");
  }

  if (action.startsWith("chat.")) {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    const members = cardMembers(card);
    const isHost = members.includes(me);
    if (action === "chat.get") {
      const since = Number(body.since) || 0;
      const all = await readChat(card.id);
      const shown = all.filter((m) => m.at > since && (isHost || !m.hidden));
      const top = topAgreed(all);
      const names = await namesOf([...shown, ...top].map((m) => m.author));
      const viewOf = (m: (typeof all)[number]) => ({ id: m.id, text: m.text, at: m.at, kind: m.kind, ref: m.ref ?? null, name: names.get(m.author) ?? "알 수 없음", own: m.author === me, host: members.includes(m.author), hidden: m.hidden, requestId: m.requestId });
      return jsonWithCors(request, {
        messages: shown.map(viewOf),
        hiddenIds: all.filter((m) => m.hidden).map((m) => m.id),
        isHost,
        meeting: await liveMeetingOf(card.id),
        likes: Object.fromEntries(all.filter((m) => (m.likes?.length ?? 0) > 0).map((m) => [m.id, m.likes!.length])),
        liked: all.filter((m) => m.likes?.includes(me)).map((m) => m.id),
        top: top.map((m) => ({ ...viewOf(m), likes: m.likes?.length ?? 0 })),
        stage: await readStage(card.id),
      });
    }
    if (action === "chat.say") {
      const result = await sayInChat(card.id, me, { text: body.text, kind: body.kind, ref: body.ref }, isHost, now);
      return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
    }
    if (action === "chat.like") {
      const result = await likeChat(card.id, str(body.msgId), me);
      return result.ok ? jsonWithCors(request, { on: result.value }) : bad(request, result.error, statusOf(result.error));
    }
    if (!isHost) return bad(request, "NOT_MEMBER", 403);
    if (action === "chat.stage") {
      const result = await setStage(card.id, body.screen);
      return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
    }
    const msg = (await readChat(card.id)).find((m) => m.id === str(body.msgId));
    if (!msg) return bad(request, "NOT_FOUND", 404);
    if (action === "chat.hide") {
      const result = await hideChat(card.id, msg.id, body.hidden !== false);
      return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
    }
    if (action === "chat.request") {
      if (msg.requestId) return bad(request, "REQ_TAKEN", 409);
      const added = await addRequest(card.id, msg.author, { text: msg.text, kind: "change", ref: msg.ref ?? null }, now, false);
      if (!added.ok) return bad(request, added.error, statusOf(added.error));
      await linkChatRequest(card.id, msg.id, added.value.at(-1)!.id);
      return jsonWithCors(request, { ok: true });
    }
    return bad(request, "UNKNOWN_ACTION");
  }

  if (action.startsWith("meet.")) {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    const members = cardMembers(card);
    const isHost = members.includes(me);
    const done = (result: { ok: true } | { ok: false; error: string }) => (result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error)));

    if (action === "meet.get") {
      const since = Number(body.since) || 0;
      const [meeting, records, room] = await Promise.all([readMeeting(card.id), since === 0 || body.records === true ? listMeetingRecords(card.id) : Promise.resolve(null), isHost ? readRoom(card.id) : Promise.resolve(null)]);
      const shown = (meeting?.messages ?? []).filter((m) => m.at > since && (isHost || !m.hidden));
      const names = await namesOf(shown.map((m) => m.author));
      return jsonWithCors(request, {
        meeting: meeting ? meetingView(meeting, me, isHost) : null,
        messages: shown.map((m) => ({
          id: m.id,
          text: m.text,
          at: m.at,
          kind: m.kind,
          name: names.get(m.author) ?? "알 수 없음",
          own: m.author === me,
          requestId: m.requestId,
          hidden: m.hidden,
          host: members.includes(m.author),
        })),
        hiddenIds: (meeting?.messages ?? []).filter((m) => m.hidden).map((m) => m.id),
        isHost,
        aiReady: isHost && ideasAiReady(),
        credits: isHost && ideasAiReady() ? await creditsView(card.id) : null,
        records,
        previews: room ? room.prs.filter((p) => p.preview && p.state === "open").map((p) => ({ label: `#${p.number} ${p.title}`, url: p.preview! })) : [],
      });
    }
    if (action === "meet.say") {
      const result = await sayInMeeting(card.id, me, { text: body.text, kind: body.kind }, isHost, now);
      if (result.ok) await quietly(onHumanChat(card.id, me, now));
      return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
    }
    if (!isHost) return bad(request, "NOT_MEMBER", 403);
    if (action === "meet.open") {
      const result = await openMeeting(card.id, me, { title: body.title, streamUrl: body.streamUrl }, now);
      if (result.ok) {
        const room = await readRoom(card.id);
        notifyLater([...new Set([...members, ...room.waitlist])], { body: `회의 중 · ${card.title} · ${result.value.title}`, tag: `ideas-meet-${card.id}` }, me);
      }
      return done(result);
    }
    if (action === "meet.summary") {
      return done(await saveMeetingSummary(card.id, str(body.meetingId), body.summary));
    }
    const meeting = await readMeeting(card.id);
    if (!isLive(meeting)) return bad(request, "MEET_ENDED", 409);
    const msg = meeting.messages.find((m) => m.id === str(body.msgId));
    if (action === "meet.hide") return msg ? done(await hideMeetingMessage(card.id, msg.id, body.hidden !== false)) : bad(request, "NOT_FOUND", 404);
    if (action === "meet.mute") {
      if (!msg) return bad(request, "NOT_FOUND", 404);
      if (members.includes(msg.author)) return bad(request, "NOT_OWNER", 403);
      return done(await muteInMeeting(card.id, msg.author, body.on !== false));
    }
    if (action === "meet.demo") return done(await setMeetingDemo(card.id, body.url));
    if (action === "meet.request") {
      if (!msg) return bad(request, "NOT_FOUND", 404);
      if (msg.requestId) return bad(request, "REQ_TAKEN", 409);
      const added = await addRequest(card.id, msg.author, { text: msg.text, kind: "change", ref: null }, now, false);
      if (!added.ok) return bad(request, added.error, statusOf(added.error));
      return done(await linkRequest(card.id, added.value.at(-1)!.id, [msg.id]));
    }
    if (action === "meet.draft") {
      const { lines, ids } = transcriptOf(meeting, true);
      if (ids.length === 0) return done(await setDrafts(card.id, []));
      const reply = await askWithCredits(card.id, "draft", draftPrompt(meeting.title, lines));
      if (!reply.ok) return bad(request, reply.error, reply.error === "CREDITS_SHORT" ? 402 : 503);
      return done(await setDrafts(card.id, parseDrafts(reply.text, ids, () => randomBytes(6).toString("hex"))));
    }
    if (action === "meet.draft.accept" || action === "meet.draft.drop") {
      const draft = meeting.drafts.find((d) => d.id === str(body.draftId));
      if (!draft) return bad(request, "NOT_FOUND", 404);
      if (action === "meet.draft.accept") {
        const added = await addRequest(card.id, me, { text: str(body.text) || draft.text, kind: "change", ref: null }, now, false);
        if (!added.ok) return bad(request, added.error, statusOf(added.error));
        await linkRequest(card.id, added.value.at(-1)!.id, draft.from);
      }
      return done(await dropDraft(card.id, draft.id));
    }
    if (action === "meet.close") {
      let summary = str(body.summary).trim();
      if (!summary && ideasAiReady()) {
        const texts = new Map((await listRequests(card.id)).map((r) => [r.id, r.text]));
        // 크레딧이 모자라거나 AI가 실패하면 요약 없이 끝낸다(나중에 손으로 적을 수 있음).
        const reply = await askWithCredits(card.id, "summary", summaryPrompt(meeting.title, transcriptOf(meeting, false).lines, meeting.requests.map((id) => texts.get(id) ?? "").filter(Boolean)), 800);
        if (reply.ok) summary = reply.text.trim();
      }
      const result = await closeMeeting(card.id, summary, now);
      if (result.ok) await addTimeline(card.id, { kind: "note", text: `회의 · ${meeting.title}`, account: null, at: now });
      if (result.ok && summary) await autoThread(card, "meeting", `회의 정리 · ${meeting.title}`, me, now);
      return done(result);
    }
    return bad(request, "UNKNOWN_ACTION");
  }

  if (action.startsWith("round.")) {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    const members = cardMembers(card);
    const room = await readRoom(card.id);
    const isMember = members.includes(me);
    const eligible = isMember || room.waitlist.includes(me);
    const done = (result: { ok: true } | { ok: false; error: string }) => (result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error)));

    if (action === "round.get") {
      const [round, past, requests] = await Promise.all([readRound(card.id, now), listPastRounds(card.id), listRequests(card.id)]);
      const accounts = [...new Set([round, ...past].flatMap((r) => (r ? r.candidates.flatMap((c) => c.makers) : [])))];
      const names = await namesOf(accounts);
      const linked = (prs: number[]) => {
        const out: string[] = [];
        for (const n of prs) {
          const pr = room.prs.find((p) => p.number === n);
          const task = pr ? taskForBranch(room.tasks, pr.branch) : null;
          for (const r of requests) if (task && r.taskId === task.id && !out.includes(r.text)) out.push(r.text);
        }
        return out;
      };
      return jsonWithCors(request, {
        round: round ? roundView(round, me, room, names, linked) : null,
        past: past.filter((r) => r.id !== round?.id).map((r) => {
          const w = r.candidates.find((c) => c.id === r.result?.winner);
          return { id: r.id, title: r.title, at: r.result?.at ?? r.closesAt, winner: w?.label ?? "", by: r.result?.by ?? "vote", votes: Object.keys(r.votes).length };
        }),
        canOpen: isMember,
        canManage: card.creator === me || round?.opener === me,
        eligible,
        prs: isMember
          ? room.prs
              .filter((p) => p.state === "open" && p.preview)
              .map((p) => ({ number: p.number, title: p.title, url: p.preview!, mine: accountForLogin(room, p.login) === me, requests: linked([p.number]) }))
          : [],
      });
    }
    if (action === "round.try") return done(await tryCandidate(card.id, me, str(body.cand), body.ms, now));
    if (action === "round.vote") return done(await voteRound(card.id, { account: me, cand: str(body.cand), reason: body.reason, eligible }, now));
    if (action === "round.open") {
      if (!isMember) return bad(request, "NOT_MEMBER", 403);
      const raw = Array.isArray(body.candidates) ? body.candidates.slice(0, ROUND_RULES.candidates) : [];
      const candidates = raw.map((c) => {
        const r = c as Record<string, unknown>;
        const prs = (Array.isArray(r.prs) ? r.prs : []).filter((n): n is number => Number.isInteger(n));
        // 만든 사람: PR을 올린 GitHub 아이디 → 멤버, "내 것"이면 나
        const makers = prs.flatMap((n) => {
          const pr = room.prs.find((p) => p.number === n);
          const who = pr ? accountForLogin(room, pr.login) : null;
          return who ? [who] : [];
        });
        if (r.mine === true) makers.push(me);
        return { label: r.label, url: r.url, prs, makers };
      });
      const result = await openRound(card.id, me, { title: body.title, task: body.task, days: body.days, candidates, keep: body.keep === true }, now);
      if (result.ok) notifyLater([...new Set([...members, ...room.waitlist])], { body: `후보 고르기 · ${card.title} · ${result.value.title}`, tag: `ideas-round-${card.id}` }, me);
      return done(result);
    }
    const round = await readRound(card.id, now);
    if (!round) return bad(request, "NOT_FOUND", 404);
    const manager = card.creator === me || round.opener === me;
    if (action === "round.close") return manager ? done(await closeRoundNow(card.id, now)) : bad(request, "NOT_OWNER", 403);
    if (action === "round.extend") return manager ? done(await extendRound(card.id, now)) : bad(request, "NOT_OWNER", 403);
    if (action === "round.decide") return card.creator === me ? done(await decide(card.id, str(body.cand), body.reason, now)) : bad(request, "NOT_OWNER", 403);
    return bad(request, "UNKNOWN_ACTION");
  }

  if (action.startsWith("room.")) {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    const members = cardMembers(card);
    if (!members.includes(me)) return bad(request, "NOT_MEMBER", 403);
    const done = (result: { ok: true; value: unknown } | { ok: false; error: string }, out: (value: never) => unknown = () => ({ ok: true })) =>
      result.ok ? jsonWithCors(request, out(result.value as never)) : bad(request, result.error, statusOf(result.error));

    if (action === "room.get") {
      const [room, messages, cached, config, intro] = await Promise.all([readRoom(card.id), listMessages(card.id), readStructure(card.id), currentTenantConfig(), readIntro(card.id)]);
      // 이 서비스 자신의 구조도면 이 가게에서 켜진 모듈만.
      const enabled = config.modules as Record<string, boolean>;
      const on = (id: string | null) => !id || Boolean(enabled[id]);
      // 저장소는 있는데 자동 준비를 한 번도 안 돈 방(이 기능 전에 저장소를 적은 방) — 한 번 돌림.
      if (room.repo && room.setup.auto.state === "") runAutoSetupLater(card.id);
      // 웹훅이 없어도 바뀐 코드가 구조도에 반영되게 — 10분에 한 번 새 커밋 확인.
      else if (room.repo && room.structureUrl === "auto" && syncCheckDue(room.setup.auto, Date.now())) runAutoSyncLater(card.id);
      // 진단 전에 자동 준비가 끝난 방 — 진단만 한 번.
      else if (room.repo && room.setup.auto.state !== "running" && !room.setup.launch) runDiagnoseLater(card.id);
      const structure = cached
        ? room.structureUrl === "self"
          ? { ...cached, features: cached.features.filter((f) => on(f.id)), screens: (cached.screens ?? []).filter((s) => on(s.feature)) }
          : { ...cached, screens: cached.screens ?? [] }
        : null;
      const names = await namesOf([card.creator, ...members, ...messages.map((m) => m.author)]);
      const contributions = contributionsOf(room.timeline);
      const origin = request.nextUrl.origin;
      return jsonWithCors(request, {
        card: cardView(card, me, names, now),
        room: {
          ...room,
          tasks: room.tasks.map((t) => ({ ...t, branch: branchFor(t), assigneeName: t.assignee ? (names.get(t.assignee) ?? "알 수 없음") : null })),
          timeline: room.timeline.slice(-50).reverse(),
          webhookUrl: `${origin}/api/ideas/github?t=${encodeURIComponent(tenantId)}&card=${card.id}`,
        },
        members: members.map((id) => ({ id, name: names.get(id) ?? "알 수 없음", github: room.github[id] ?? "", ...(contributions[id] ?? { merge: 0, task: 0, decision: 0 }) })),
        messages: messages.slice(-100).map((m) => ({ ...m, name: names.get(m.author) ?? "알 수 없음", own: m.author === me })),
        codeowners: codeownersText(card.roles, room as Room, card.creator),
        structure,
        intro: introOf(card, room, structure, intro, true),
        shotsUrl: `${origin}/api/ideas/shot?t=${encodeURIComponent(tenantId)}&card=${card.id}`,
        me,
      });
    }
    if (action === "room.messages") {
      const since = Number(body.since) || 0;
      const messages = (await listMessages(card.id)).filter((m) => m.at > since);
      const names = await namesOf(messages.map((m) => m.author));
      return jsonWithCors(request, { messages: messages.map((m) => ({ ...m, name: names.get(m.author) ?? "알 수 없음", own: m.author === me })) });
    }
    if (action === "room.say") {
      const result = await addMessage(card.id, me, body.text, now, body.ref);
      if (result.ok) notifyLater(members, { body: `${card.title} · ${result.value.text.slice(0, 60)}`, tag: `ideas-room-${card.id}` }, me);
      return done(result, (message) => ({ message }));
    }
    if (action === "room.task.add") {
      const assignee = str(body.assignee);
      if (assignee && !members.includes(assignee)) return bad(request, "NOT_MEMBER", 403);
      return done(await addTask(card.id, { title: body.title, area: str(body.area), assignee }, now));
    }
    if (action === "room.task.update") {
      if (typeof body.assignee === "string" && body.assignee && !members.includes(body.assignee)) return bad(request, "NOT_MEMBER", 403);
      return done(await updateTask(card.id, str(body.taskId), { status: body.status, assignee: body.assignee, area: body.area }, me, now));
    }
    if (action === "room.task.remove") return done(await removeTask(card.id, str(body.taskId)));
    if (action.startsWith("room.cmd.")) {
      const room = await readRoom(card.id);
      const taskView = (t: RoomTask, names: Map<string, string>) => ({ ...t, agent: t.agent ?? false, from: t.from ?? "", issue: t.issue ?? null, branch: branchFor(t), assigneeName: t.assignee ? (names.get(t.assignee) ?? "알 수 없음") : null });
      const issueUrlOf = (t: RoomTask, text: string) => {
        if (!t.agent || !room.repo || t.issue) return "";
        const issue = commandIssue({ project: card.title, task: t, text });
        return githubLinks(room.repo).issue(issue.title, issue.body);
      };
      if (action === "room.cmd.add") {
        const assignee = str(body.assignee);
        if (assignee && !members.includes(assignee)) return bad(request, "NOT_MEMBER", 403);
        const made = await addCommand(card.id, me, { title: body.title, text: body.text, from: body.from, agent: body.agent === true, area: str(body.area), assignee }, now);
        if (!made.ok) return bad(request, made.error, statusOf(made.error));
        const names = await namesOf([me]);
        return jsonWithCors(request, { task: taskView(made.value, names), issueUrl: issueUrlOf(made.value, str(body.text)) });
      }
      const task = room.tasks.find((t) => t.id === str(body.taskId));
      if (!task) return bad(request, "NOT_FOUND", 404);
      if (action === "room.cmd.get") {
        const items = await listThread(card.id, task.id);
        const names = await namesOf([...items.map((i) => i.author).filter(Boolean), ...(task.assignee ? [task.assignee] : [])]);
        const first = items.find((i) => i.kind === "say");
        return jsonWithCors(request, {
          task: taskView(task, names),
          items: items.map((i) => ({ ...i, name: i.author ? (names.get(i.author) ?? "알 수 없음") : i.login, own: i.author === me })),
          issueUrl: issueUrlOf(task, first?.text ?? task.title),
          commentUrl: task.issue ? `${task.issue.url}#new_comment_field` : "",
        });
      }
      if (action === "room.cmd.say") {
        const text = cleanCommand(body.text);
        if (!text.ok) return bad(request, text.error);
        const toAgent = body.agent === true && Boolean(task.agent);
        const item = await addThreadItem(card.id, task.id, { kind: "say", author: me, login: "", text: text.value, at: now, toAgent });
        notifyLater(members, { body: `${card.title} · ${task.title} · ${text.value.slice(0, 50)}`, tag: `ideas-cmd-${task.id}` }, me);
        return jsonWithCors(request, { item: { ...item, name: (await namesOf([me])).get(me) ?? "", own: true }, ...(toAgent && task.issue ? { copy: `@claude ${text.value}`, open: `${task.issue.url}#new_comment_field` } : {}) });
      }
      if (action === "room.cmd.share") {
        await addTimeline(card.id, { kind: "note", text: `반영 · ${task.title}`, account: task.assignee ?? me, at: now });
        await addThreadItem(card.id, task.id, { kind: "event", author: "", login: "", text: "공개회의실에 올림", at: now });
        return jsonWithCors(request, { ok: true });
      }
      return bad(request, "UNKNOWN_ACTION");
    }
    if (action === "room.decide") return done(await addDecision(card.id, me, body.text, now));
    if (action === "room.link.add") return done(await addLink(card.id, body));
    if (action === "room.link.remove") return done(await removeLink(card.id, str(body.linkId)));
    if (action === "room.paths") {
      if (!card.roles.some((r) => r.id === str(body.roleId))) return bad(request, "NOT_FOUND", 404);
      return done(await setAreaPaths(card.id, str(body.roleId), body.paths));
    }
    if (action === "room.github") return done(await setGithubLogin(card.id, me, body.login));
    if (action === "room.repo") {
      const before = (await readRoom(card.id)).repo;
      const saved = await setRepo(card.id, body.repo);
      if (saved.ok && saved.value.repo && saved.value.repo.toLowerCase() !== before.toLowerCase()) runAutoSetupLater(card.id);
      return done(saved);
    }
    if (action === "room.auto") {
      const room = await readRoom(card.id);
      if (!room.repo) return bad(request, "NO_REPO");
      if (!autoCanRun(room.setup.auto, now)) return jsonWithCors(request, { ok: true });
      runAutoSetupLater(card.id, body.rebuild === true);
      return jsonWithCors(request, { ok: true });
    }
    if (action === "room.launch") {
      const room = await readRoom(card.id);
      if (!room.repo) return bad(request, "NO_REPO");
      runDiagnoseLater(card.id);
      return jsonWithCors(request, { ok: true });
    }
    if (action === "room.rotate") return done(await rotateSecret(card.id));
    if (action === "room.structure.url") {
      const saved = await setStructureUrl(card.id, body.url);
      if (!saved.ok || !saved.value.structureUrl) return done(saved);
      return done(await refreshStructure(card.id, request.nextUrl.origin, now), (structure) => ({ structure }));
    }
    if (action === "room.demo") return done(await setDemoUrl(card.id, body.url));
    if (action === "room.intro.edit") {
      const edit = cleanIntroEdit(body);
      if (!edit.ok) return bad(request, edit.error, edit.error === "NOT_FOUND" ? 404 : 400);
      await editIntro(card.id, edit.value, now);
      return jsonWithCors(request, { ok: true });
    }
    if (action === "room.intro.shot") {
      const screen = str(body.screen);
      const cached = await readStructure(card.id);
      if (!(cached?.screens ?? []).some((s) => s.id === screen)) return bad(request, "NOT_FOUND", 404);
      if (body.image === "") {
        await dropUserShot(card.id, screen);
        return jsonWithCors(request, { ok: true });
      }
      const shot = shotFromDataUrl(body.image);
      if (!shot) return bad(request, "BAD_IMAGE", 400);
      await putShot(card.id, screen, "user", shot.type, shot.bytes, now);
      return jsonWithCors(request, { ok: true, max: INTRO_LIMITS.shotBytes });
    }
    if (action === "room.setup") return done(await setSetup(card.id, body));
    if (action === "room.web") {
      if (card.creator !== me) return bad(request, "NOT_OWNER", 403);
      return done(await setWeb(card.id, body.on === true, now));
    }
    if (action === "room.structure.refresh") return done(await refreshStructure(card.id, request.nextUrl.origin, now), (structure) => ({ structure }));
    if (action === "room.owner") {
      const nodeId = str(body.nodeId);
      if (body.on !== false) return done(await setOwner(card.id, nodeId, me));
      const current = (await readRoom(card.id)).owners[nodeId];
      if (current && current !== me && card.creator !== me) return bad(request, "NOT_OWNER", 403);
      return done(await setOwner(card.id, nodeId, null));
    }
    return bad(request, "UNKNOWN_ACTION");
  }

  // ── 가게 관리자·매니저 ──
  if (!(await moderator())) return bad(request, "NOT_OWNER", 403);

  if (action === "hide") {
    const result = await setHidden(str(body.id), body.hidden !== false);
    return result.ok ? jsonWithCors(request, { ok: true }) : bad(request, result.error, statusOf(result.error));
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
