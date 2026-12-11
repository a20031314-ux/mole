import { NextRequest, NextResponse } from "next/server";
import { corsPreflightResponse } from "@community/core/server/cors.ts";
import { currentTenant } from "@community/core/server/tenant.ts";
import { withTenant } from "@community/core/server/tenantRoute.ts";
import { moduleOffResponse } from "@/lib/server/moduleGuard";
import { readCard } from "@/lib/server/ideasStore";
import { readRoom, readStructure } from "@/lib/server/roomStore";
import { putShot, readShot, shotSignatureOk } from "@/lib/server/introStore";
import { INTRO_LIMITS, imageType, shotPlan } from "@/lib/ideas/intro";

export const dynamic = "force-dynamic";

/**
 * 서비스 소개 사용샷(`ideas` 모듈).
 *
 * 보기(로그인 없이 — 앱·웹 소개 칸이 <img>로 부름, 버전마다 주소가 달라 오래 캐시):
 *   GET  /api/ideas/shot?t=<가게>&c=<카드>&s=<화면>&k=auto|user&v=<버전> → 그림
 *
 * 자동 캡처(저장소의 GitHub Actions 워크플로 mole-shots.yml — intro.ts shotsWorkflow가 만든 것). 서명 = 방 웹훅 비밀 값:
 *   GET  /api/ideas/shot?t=<가게>&card=<카드>&plan=1   헤더 x-mole-signature: sha256=HMAC(비밀 값, "plan")
 *        → { demo(절대 주소), screens[{ id, label, open }], maxBytes }   찍을 화면(여는 주소가 있는 화면 + 첫 화면, 16개까지)
 *   POST /api/ideas/shot?t=<가게>&card=<카드>&screen=<화면>&sha=<커밋>   본문 = JPEG·PNG·WebP(450KB 안)
 *        헤더 x-mole-signature: sha256=HMAC(비밀 값, 본문) → { ok, v }   그 화면의 자동 사용샷을 바꿈(직접 올린 것은 그대로 위에 보임)
 */
async function handleGET(request: NextRequest) {
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const q = request.nextUrl.searchParams;
  if (q.get("plan") === "1") {
    const card = await readCard(q.get("card") ?? "");
    if (!card) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    const room = await readRoom(card.id);
    if (!shotSignatureOk(room.secret, "plan", request.headers.get("x-mole-signature"))) return NextResponse.json({ error: "BAD_SIGNATURE" }, { status: 401 });
    const structure = await readStructure(card.id);
    const origin = request.nextUrl.origin;
    const demo = room.demoUrl === "self" ? `${origin}/?t=${encodeURIComponent(currentTenant())}` : room.demoUrl;
    return NextResponse.json({ demo, screens: shotPlan((structure?.screens ?? []).map((s) => ({ id: s.id, label: s.label, open: s.open }))), maxBytes: INTRO_LIMITS.shotBytes });
  }
  const card = q.get("c") ?? "";
  const screen = q.get("s") ?? "";
  const kind = q.get("k") === "user" ? "user" : "auto";
  const v = q.get("v") ?? "";
  const dataUrl = /^[0-9a-f]{8,40}$/.test(card) && /^[a-z][\w.-]{0,60}$/.test(screen) && /^[0-9a-f]{10}$/.test(v) ? await readShot(card, screen, kind, v) : null;
  const match = dataUrl ? /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl) : null;
  if (!match) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(match[2], "base64"), {
    headers: { "content-type": match[1], "cache-control": "public, max-age=31536000, immutable", "access-control-allow-origin": "*" },
  });
}

async function handlePOST(request: NextRequest) {
  const off = await moduleOffResponse(request, "ideas");
  if (off) return off;
  const q = request.nextUrl.searchParams;
  const card = await readCard(q.get("card") ?? "");
  if (!card) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > INTRO_LIMITS.shotBytes) return NextResponse.json({ error: "TOO_BIG" }, { status: 413 });
  const room = await readRoom(card.id);
  if (!shotSignatureOk(room.secret, bytes, request.headers.get("x-mole-signature"))) return NextResponse.json({ error: "BAD_SIGNATURE" }, { status: 401 });
  const type = imageType(bytes);
  if (!type) return NextResponse.json({ error: "BAD_IMAGE" }, { status: 400 });
  const screen = q.get("screen") ?? "";
  const structure = await readStructure(card.id);
  if (!(structure?.screens ?? []).some((s) => s.id === screen)) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  const sha = /^[0-9a-f]{7,40}$/.test(q.get("sha") ?? "") ? q.get("sha")! : "";
  const v = await putShot(card.id, screen, "auto", type, bytes, Date.now(), sha);
  return NextResponse.json({ ok: true, v });
}

export const { GET, POST } = withTenant({ GET: handleGET, POST: handlePOST });

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}
