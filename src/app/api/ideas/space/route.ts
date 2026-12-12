import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { corsPreflightResponse, jsonWithCors } from "@community/core/server/cors.ts";
import { requestAuth } from "@community/core/server/request.ts";
import { readAccounts, saveProfile } from "@community/core/server/accountStore.ts";
import { cleanBio } from "@community/core/account/shared.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { cardMembers, cardStatusAt } from "@/lib/ideas/rules";
import { listCardsOf, readCard, readSkill } from "@/lib/server/ideasStore";
import { askLong, ideasAiReady } from "@/lib/server/ideasAi";
import { labelAgents } from "@/lib/server/agents";
import { markSeen } from "@/lib/server/workbenchStore";
import {
  PROFILE_INTRO,
  SPACE_LIMITS,
  cleanSignal,
  cleanSpace,
  findBlock,
  generatePrompt,
  pageFromRecipe,
  parseGenerated,
  publicSpace,
  recipeFor,
  visitorMay,
  type BlockKind,
  type SpaceKind,
  type Space,
  type SpacePage,
} from "@/lib/ideas/space";
import {
  countGenerate,
  dropTemplate,
  listTemplates,
  saveTemplate,
  profileSid,
  dropBlockData,
  leaveVoice,
  readData,
  readHistory,
  readRoster,
  readSpace,
  readSpaceChat,
  restoreSpace,
  sayInSpace,
  sendSignal,
  takeSignals,
  touchVoice,
  writeItems,
  writeKv,
  writeNotes,
  writeSpace,
} from "@/lib/server/spaceStore";

/**
 * 프로젝트 공간 API — POST /api/ideas/space { action, id(카드), … }. 카드 멤버만 — 공개 공간의 공개 블록만 가게 회원 누구나(아래 "누구나").
 * 공간은 프로젝트 데이터라 저장하는 순간 모든 멤버 화면에 반영된다(배포 없음, 앱이 5초마다 version을 봄).
 *
 *   get                         → { space, history[{ at, name }], aiReady, me, name }
 *   version                     → { at }  바뀌었나만(실시간 맞춤)
 *   save { space, base }        공간 통째로(편집기) — base(읽었던 at)가 지금과 다르면 409 SPACE_CHANGED. 빠진 블록의 데이터는 지움
 *   restore { at }              예전 판으로(0 = 기본 템플릿). 지금 판은 기록으로
 *   templates                   → { templates[{ id, name, at, pages }] }  내가 저장한 작업 형태(배치 + 일하는 방식)
 *   template.save { name }      지금 공간을 내 템플릿으로(10개까지) · template.apply { tpl } 이 공간에 씌움(지금 판은 기록으로) · template.drop { tpl }
 *   generate { prompt, pageId? } 에이전트 — 새 페이지를 만들거나(pageId 없음) 그 페이지를 고침. AI 키가 있으면 AI(카탈로그 + 직접 코드), 없거나 실패하면 레시피. 방 하루 20번
 *   data { block }              → { data }  메모·체크리스트·직접 코드 저장소
 *   notes { block, notes } · items { block, items } · kv { block, key, value }
 *   chat { block, since }       → { messages }   · chat.say { block, text }
 *   voice.poll { block, muted } 들어가기·살아 있음 → { peers[{ id, name, muted }], signals[] }(1.5초마다)
 *   voice.signal { block, to, type, data }   offer·answer·ice·bye를 그 사람에게
 *   voice.leave { block }
 * 누구나(공간 visibility "public"일 때, share "public" 블록만 — lib/ideas/space.ts publicSpace·visitorMay):
 *   public                      → { space | null(비공개·공개 블록 없음), name, head(프로필: 이름·기술 태그·내 것인지) }
 * 프로필 공간: id 대신 profile(계정) — 주인이 편집(멤버 자리), 나머지는 방문자. 블록 종류는 KINDS_FOR.profile.
 *   projects { block }           → { cards[{ id, title, status, look }] }  그 사람이 만들었거나 들어간 카드
 *   data · chat · chat.say · voice.* · kv(직접 코드)   메모·체크리스트는 읽기만
 */

const bad = (request: NextRequest, error: string, status = 400) => jsonWithCors(request, { error }, { status });
const str = (value: unknown) => (typeof value === "string" ? value : "");
const rand = () => randomBytes(5).toString("hex");
const statusOf = (error: string) => (error === "NOT_FOUND" ? 404 : error === "SPACE_CHANGED" || error === "VOICE_FULL" ? 409 : error === "GEN_LIMIT" || error === "MEET_SLOW" ? 429 : 400);
const kstDay = (now: number) => new Date(now + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");

async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await readAccounts(unique);
  return labelAgents(new Map(unique.map((id, i) => [id, rows[i]?.profile.nickname || rows[i]?.username || "알 수 없음"])));
}

function blockIds(space: Space): Set<string> {
  return new Set(space.pages.flatMap((p) => p.blocks.map((b) => b.id)));
}

async function handleOPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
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
  const now = Date.now();
  const action = str(body.action);
  const fail = (error: string) => bad(request, error, statusOf(error));
  // 공간 = 프로젝트 카드(id) 또는 사람 프로필(profile).
  const owner = str(body.profile);
  let sid: string;
  let kind: SpaceKind;
  let isMember: boolean;
  let context: { title: string; problem: string };
  if (owner) {
    const ownerName = (await namesOf([owner])).get(owner);
    if (!ownerName || ownerName === "알 수 없음") return bad(request, "NOT_FOUND", 404);
    sid = profileSid(owner);
    kind = "profile";
    isMember = owner === me;
    context = { title: ownerName, problem: "" };
  } else {
    const card = await readCard(str(body.id));
    if (!card) return bad(request, "NOT_FOUND", 404);
    sid = card.id;
    kind = "card";
    isMember = cardMembers(card).includes(me);
    context = card;
  }

  if (action === "public") {
    const space = await readSpace(sid);
    const head = owner ? { name: context.title, skills: (await readSkill(owner))?.tags ?? [], own: isMember } : null;
    return jsonWithCors(request, { space: isMember ? space : publicSpace(space), name: (await namesOf([me])).get(me) ?? "", head });
  }
  const BLOCK_ACTIONS = ["projects", "data", "notes", "items", "kv", "chat", "chat.say", "voice.poll", "voice.signal", "voice.leave"];
  if (!isMember && !BLOCK_ACTIONS.includes(action)) return bad(request, "NOT_MEMBER", 403);

  if (action === "get") {
    const [space, history] = await Promise.all([readSpace(sid), readHistory(sid)]);
    const names = await namesOf([me, ...history.map((h) => h.by)]);
    return jsonWithCors(request, {
      space,
      history: history.map((h) => ({ at: h.at, name: names.get(h.by) ?? "알 수 없음", pages: h.space.pages.length })),
      aiReady: ideasAiReady(),
      me,
      name: names.get(me) ?? "",
    });
  }
  if (action === "version") return jsonWithCors(request, { at: (await readSpace(sid)).at });

  if (action === "save") {
    const cleaned = cleanSpace(body.space, now, rand, kind);
    if (!cleaned.ok) return fail(cleaned.error);
    const before = await readSpace(sid);
    const saved = await writeSpace(sid, cleaned.value, me, typeof body.base === "number" ? body.base : undefined);
    if (!saved.ok) return fail(saved.error);
    const kept = blockIds(saved.value);
    await dropBlockData(
      sid,
      [...blockIds(before)].filter((b) => !kept.has(b)),
    );
    return jsonWithCors(request, { space: saved.value });
  }

  if (action === "restore") {
    const result = await restoreSpace(sid, Number(body.at) || 0, me, now);
    return result.ok ? jsonWithCors(request, { space: result.value }) : fail(result.error);
  }

  if (action === "templates" || action === "template.save" || action === "template.apply" || action === "template.drop") {
    if (action === "template.save") {
      const saved = await saveTemplate(me, body.name, await readSpace(sid), now);
      if (!saved.ok) return fail(saved.error);
    }
    if (action === "template.drop") await dropTemplate(me, str(body.tpl));
    if (action === "template.apply") {
      const tpl = (await listTemplates(me)).find((t) => t.id === str(body.tpl));
      if (!tpl) return fail("NOT_FOUND");
      const cleaned = cleanSpace(tpl.space, now, rand, kind);
      if (!cleaned.ok) return fail(cleaned.error);
      const before = await readSpace(sid);
      const saved = await writeSpace(sid, cleaned.value, me);
      if (!saved.ok) return fail(saved.error);
      const kept = blockIds(saved.value);
      await dropBlockData(
        sid,
        [...blockIds(before)].filter((b) => !kept.has(b)),
      );
      return jsonWithCors(request, { space: saved.value });
    }
    const list = await listTemplates(me);
    return jsonWithCors(request, { templates: list.map((t) => ({ id: t.id, name: t.name, at: t.at, pages: t.space.pages.length })) });
  }

  if (action === "generate") {
    const prompt = str(body.prompt).trim().slice(0, SPACE_LIMITS.prompt);
    if (!prompt) return fail("EMPTY_TEXT");
    const space = await readSpace(sid);
    const target = str(body.pageId) ? (space.pages.find((p) => p.id === str(body.pageId)) ?? null) : null;
    if (str(body.pageId) && !target) return fail("NOT_FOUND");
    if (!target && space.pages.length >= SPACE_LIMITS.pages) return fail("TOO_MANY_PAGES");
    if (!(await countGenerate(sid, kstDay(now)))) return fail("GEN_LIMIT");

    let page: SpacePage | null = null;
    let via: "ai" | "recipe" = "recipe";
    if (ideasAiReady()) {
      const answer = await askLong(generatePrompt(prompt, context, target, kind), 12000, 120_000);
      if (answer.ok) page = parseGenerated(answer.text, prompt, rand, target?.id);
      // 캔버스 블록은 AI가 id만 돌려줘도 지금 디자인을 그대로 둔다.
      if (page && target)
        page = { ...page, blocks: page.blocks.map((b) => (b.kind === "design" ? { ...b, design: target.blocks.find((x) => x.id === b.id && x.kind === "design")?.design ?? b.design } : b)) };
      if (page) via = "ai";
    }
    if (!page) {
      const recipe = recipeFor(prompt, kind);
      if (!recipe) return fail(ideasAiReady() ? "GEN_FAILED" : "NO_RECIPE");
      const made = pageFromRecipe(recipe, prompt, rand, kind);
      // 있는 페이지를 고칠 때는 레시피 블록을 뒤에 붙인다.
      page = target ? { ...target, blocks: [...target.blocks, ...made.blocks].slice(0, SPACE_LIMITS.blocks), prompt } : made;
    }
    const pages = target ? space.pages.map((p) => (p.id === target.id ? page! : p)) : [...space.pages, page];
    const cleaned = cleanSpace({ ...space, pages }, now, rand, kind);
    if (!cleaned.ok) return fail(cleaned.error);
    const saved = await writeSpace(sid, cleaned.value, me);
    if (!saved.ok) return fail(saved.error);
    const kept = blockIds(saved.value);
    await dropBlockData(
      sid,
      [...blockIds(space)].filter((b) => !kept.has(b)),
    );
    const finalPage = saved.value.pages.find((p) => p.id === page!.id) ?? saved.value.pages.at(-1)!;
    return jsonWithCors(request, { space: saved.value, pageId: finalPage.id, via });
  }

  // ── 블록 하나에 대한 동작: 그 블록이 공간에 있고 종류가 맞아야 ──
  const blockId = str(body.block);
  const space = await readSpace(sid);
  const block = findBlock(space, blockId);
  if (!block) return fail("NOT_FOUND");
  // 멤버가 아니면: 공개 공간의 공개 블록만, 메모·체크리스트는 읽기만.
  const writes = !["data", "projects", "chat"].includes(action);
  if (!isMember && !visitorMay(space, block.id, writes ? "write" : "read")) return fail("NOT_FOUND");
  const need = (kind: BlockKind) => block.kind === kind;
  // 멤버가 아닌 사람이 공개 블록에 쓰면(통화·채팅·입찰 지원 등) 구경이 아니라 "참여"로 센다(상태창).
  if (!isMember && !owner && (action === "kv" || action === "chat.say" || action === "voice.poll")) await markSeen(sid, me, "helper", true, now);

  if (action === "projects" && need("projects") && owner) {
    const cards = await listCardsOf(owner);
    return jsonWithCors(request, { cards: cards.map((c) => ({ id: c.id, title: c.title, status: cardStatusAt(c, now), look: c.look ?? null })) });
  }
  // 프로필 "소개"(intro) 블록 = 계정 소개(내 정보 "소개"와 같은 값, 200자). 옛 판에 블록에만 쓴 글은 소개가 빌 때 보인다.
  const bioBlock = kind === "profile" && block.id === PROFILE_INTRO && need("notes");
  if (action === "data" && bioBlock) {
    const [[row], data] = await Promise.all([readAccounts([owner]), readData(sid, block.id)]);
    return jsonWithCors(request, { data: { ...data, notes: row?.profile.bio || data.notes || "" } });
  }
  if (action === "notes" && bioBlock) {
    const [row] = await readAccounts([me]);
    if (!row || owner !== me) return fail("NOT_MEMBER");
    const saved = await saveProfile(row, { nickname: row.profile.nickname, bio: cleanBio(body.notes) });
    await writeNotes(sid, block.id, "", me, now);
    return jsonWithCors(request, { data: { notes: saved.profile.bio, at: now, by: me } });
  }
  if (action === "data") return jsonWithCors(request, { data: await readData(sid, block.id) });
  if (action === "notes" && need("notes")) {
    const result = await writeNotes(sid, block.id, body.notes, me, now);
    return result.ok ? jsonWithCors(request, { data: result.value }) : fail(result.error);
  }
  if (action === "items" && need("checklist")) {
    const result = await writeItems(sid, block.id, body.items, me, now);
    return result.ok ? jsonWithCors(request, { data: result.value }) : fail(result.error);
  }
  if (action === "kv" && need("custom")) {
    const result = await writeKv(sid, block.id, body.key, body.value, me, now);
    return result.ok ? jsonWithCors(request, { data: result.value }) : fail(result.error);
  }

  if (action === "chat" && need("chat")) {
    const since = Number(body.since) || 0;
    const list = (await readSpaceChat(sid, block.id)).filter((m) => m.at > since);
    const names = await namesOf(list.map((m) => m.author));
    return jsonWithCors(request, { messages: list.map((m) => ({ id: m.id, text: m.text, at: m.at, name: names.get(m.author) ?? "알 수 없음", own: m.author === me, author: m.author })) });
  }
  if (action === "chat.say" && need("chat")) {
    const result = await sayInSpace(sid, block.id, me, body.text, now);
    return result.ok ? jsonWithCors(request, { ok: true }) : fail(result.error);
  }

  if (action === "voice.poll" && need("voice")) {
    const name = (await namesOf([me])).get(me) ?? "";
    const result = await touchVoice(sid, block.id, me, { name, muted: body.muted === true, now });
    if (!result.ok) return fail(result.error);
    const signals = await takeSignals(sid, block.id, me);
    return jsonWithCors(request, {
      peers: Object.entries(result.value)
        .sort((a, b) => a[1].joinedAt - b[1].joinedAt)
        .map(([id, p]) => ({ id, name: p.name, muted: p.muted, me: id === me })),
      signals,
    });
  }
  if (action === "voice.signal" && need("voice")) {
    const to = str(body.to);
    const roster = await readRoster(sid, block.id, now);
    if (!roster[to]) return fail("NOT_FOUND");
    const signal = cleanSignal(me, body);
    if (!signal.ok) return fail(signal.error);
    await sendSignal(sid, block.id, to, signal.value);
    return jsonWithCors(request, { ok: true });
  }
  if (action === "voice.leave" && need("voice")) {
    const roster = await readRoster(sid, block.id, now);
    await leaveVoice(sid, block.id, me, now);
    await Promise.all(
      Object.keys(roster)
        .filter((id) => id !== me)
        .map((id) => sendSignal(sid, block.id, id, { from: me, type: "bye", data: null })),
    );
    return jsonWithCors(request, { ok: true });
  }

  return bad(request, "UNKNOWN_ACTION");
}

export const { OPTIONS, POST } = withTenant({ OPTIONS: handleOPTIONS, POST: handlePOST });
