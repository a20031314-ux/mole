"""
판매용 데모 가게 두 개를 채운다 — 크몽·숨고 상품 페이지에 거는 체험 링크용.

  BASE=https://<배포 주소> OPS_KEY=<운영자 키> python3 scripts/demo-seed.py

  demo-club  동호회 템플릿 "마포 클라이밍 클럽" — 바로 가입, 공지·게시글, 정기 모임(일정) 2개
  demo-date  소개팅 템플릿 "오늘의 인연" — 추천에 나올 데모 회원 8명

체험 주소: <BASE>/?t=demo-club, <BASE>/?t=demo-date (방문자는 직접 가입해서 써 본다)

- 먼저 운영자 키가 맞는지 확인하고, 틀리면 아무것도 만들지 않고 멈춘다.
- 데모 회원 아이디는 demo_<4자>_ 로 시작한다. 4자와 비밀번호는 OPS_KEY에서 만들어서(같은 키면 늘 같음) 다시 돌려도 로그인된다.
  키를 바꾸면 새 데모 회원 묶음이 만들어진다(가게 관리자도 새 묶음으로 바뀜).
- 다시 돌려도 된다: 있는 가게·계정은 그대로 두고, 모임은 지난 것만 새로 만든다(모임은 7일 안·끝나고 2시간 뒤 사라짐 → 주 1회 돌리기).
- 끝에 동호회 관리자(demo_<4자>_owner) 아이디·비밀번호를 찍는다. /admin?t=demo-club 체험용으로 쓸지 판매자가 정한다.
- 운영 키는 화면·로그에 찍지 않는다.
"""
import base64, hashlib, hmac, json, os, struct, sys, time, urllib.error, urllib.request, zlib

BASE = os.environ.get("BASE", "http://localhost:3460").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")


def call(path, body=None, token=None, tenant=None, ops=False):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["x-auth-token"] = token
    if tenant:
        headers["x-tenant"] = tenant
    if ops:
        headers["x-ops-key"] = OPS_KEY
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method="POST" if data else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


TAG = hmac.new(OPS_KEY.encode(), b"demo-tag", hashlib.sha256).hexdigest()[:4]


def uname(name):
    """demo_<키에서 만든 4자>_<이름> — 20자 안."""
    return f"demo_{TAG}_{name}"[:20]


def say(ok, label):
    print(("✓ " if ok else "✗ ") + label)


def password_for(username):
    return "Demo-" + hmac.new(OPS_KEY.encode(), username.encode(), hashlib.sha256).hexdigest()[:14]


def avatar(top, bottom, w=240, h=320):
    """세로 그라데이션 PNG(사진 대신)."""
    rows = []
    for y in range(h):
        t = y / (h - 1)
        px = bytes(round(a + (b - a) * t) for a, b in zip(top, bottom))
        rows.append(b"\x00" + px * w)

    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(b"".join(rows), 9)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(png).decode()


def account(username, nickname, bio):
    """가입(이미 있으면 로그인) → 토큰·계정."""
    pw = password_for(username)
    s, r = call("/api/account/password/signup", {"username": username, "password": pw})
    if s != 200:
        s, r = call("/api/account/password/login", {"username": username, "password": pw})
    if s != 200:
        sys.exit(f"{username}: 가입·로그인 실패 {s} {r}")
    call("/api/account/profile", {"nickname": nickname, "bio": bio}, token=r["token"])
    return {"token": r["token"], "id": r["account"]["id"], "username": username}


def profile(user, tenant, gender, birth_year, colors, want=None):
    """가게 안 프로필 + 사진 한 장(없을 때만)."""
    s, r = call("/api/dating", {"action": "me"}, token=user["token"], tenant=tenant)
    if s == 200 and r.get("profile") and r["profile"]["photos"]:
        return True
    want = want or {"genders": ["m", "f"], "ageMin": 20, "ageMax": 45, "regions": []}
    s, _ = call("/api/dating", {"action": "save", "gender": gender, "birthYear": birth_year, "region": "seoul", "want": want, "visible": True}, token=user["token"], tenant=tenant)
    s2, _ = call("/api/dating", {"action": "photoAdd", "image": avatar(*colors)}, token=user["token"], tenant=tenant)
    return s == 200 and s2 == 200


def tenant(tid, template, brand, owner):
    s, r = call("/api/ops", {"action": "create", "id": tid, "template": template, "brand": brand, "owners": [owner["id"]]}, ops=True)
    if s == 200:
        say(True, f"{tid}: 가게 만들기")
        return
    s, r = call("/api/ops", {"action": "update", "id": tid, "brand": brand, "owners": [owner["id"]]}, ops=True)
    say(s == 200, f"{tid}: 이미 있어 이름·관리자만 맞춤 ({s})")


# ── 운영자 키 확인 ─────────────────────────────────────
s, r = call("/api/ops", {"action": "modules"}, ops=True)
if s == 503:
    sys.exit("서버에 OPS_KEY가 없어요 — Vercel 환경 변수에 넣고 다시 배포한 뒤 돌려 주세요")
if s != 200:
    sys.exit(f"운영자 키가 서버 값과 달라요({s}) — Vercel의 OPS_KEY와 같은 값을 넣어 주세요. 아무것도 만들지 않았어요")
say(True, "운영자 키 확인")

# ── 동호회 ─────────────────────────────────────────────
CLUB = "demo-club"
owner = account(uname("owner"), "클럽장 지훈", "볼더링 8년차, 화·목 저녁 정모 운영")
tenant(CLUB, "club", {"name": "마포 클라이밍 클럽", "description": "화·목 저녁 홍대 암장 정모 · 초보 환영"}, owner)
say(profile(owner, CLUB, "m", 1990, ((240, 138, 75), (60, 40, 30))), "클럽장 프로필")
s, _ = call("/api/club", {"action": "mode", "joinMode": "open"}, token=owner["token"], tenant=CLUB)
say(s == 200, "가입 방식: 바로 가입(체험하는 사람이 기다리지 않게)")

crew = [
    (uname("club01"), "수아", "f", 1996, "작년 가을에 시작했어요", ((250, 190, 120), (90, 60, 50))),
    (uname("club02"), "민재", "m", 1993, "주말엔 북한산 릿지", ((120, 180, 160), (30, 50, 50))),
    (uname("club03"), "하린", "f", 1998, "V3 목표!", ((230, 150, 170), (70, 40, 60))),
    (uname("club04"), "도윤", "m", 1995, "장비는 거의 다 있어요", ((150, 160, 230), (40, 40, 80))),
    (uname("club05"), "예진", "f", 1992, "사진 담당", ((250, 210, 140), (100, 70, 40))),
]
members = []
for username, nick, gender, year, bio, colors in crew:
    user = account(username, nick, bio)
    made = profile(user, CLUB, gender, year, colors)
    s, _ = call("/api/club", {"action": "join"}, token=user["token"], tenant=CLUB)
    if made and s == 200:
        members.append(user)
say(len(members) == len(crew), f"회원 {len(members)}/{len(crew)}명 가입")

s, r = call("/api/club", {"action": "home"}, token=owner["token"], tenant=CLUB)
if s == 200 and not r.get("notices") and not r.get("posts"):
    # 공지는 나중에 올린 게 위 — 정모 안내를 마지막에.
    call("/api/club", {"action": "post", "notice": True, "text": "11월 회비는 이번 주 금요일까지 부탁드려요 🙏"}, token=owner["token"], tenant=CLUB)
    call("/api/club", {"action": "post", "notice": True, "text": "📌 정모 안내\n화·목 19:30 홍대 더클라임\n첫 방문은 암장 입장료만 각자 내요.\n초보는 클럽장에게 미리 말해 주세요!"}, token=owner["token"], tenant=CLUB)
    posts = [
        (0, "오늘 처음으로 초록 문제 완등했어요!! 다들 응원해 주셔서 감사해요 🧗‍♀️"),
        (1, "이번 주 토요일 북한산 인수봉 가실 분? 장비 같이 챙겨요"),
        (4, "지난 정모 사진 앨범에 올렸어요. 표정 관리 실패한 분들 죄송 ㅎㅎ"),
        (2, "초크백 추천 부탁드려요~ 입문용으로요"),
    ]
    for index, text in posts:
        call("/api/club", {"action": "post", "text": text}, token=members[index]["token"], tenant=CLUB)
    say(True, "공지 2개·게시글 4개")
else:
    say(s == 200, "공지·게시글은 이미 있음")

# 정기 모임(일정) — 지난 것만 새로. 모임 시각은 7일 안이어야 한다.
s, r = call("/api/meet", {"action": "mine"}, token=owner["token"], tenant=CLUB)
upcoming = [m for m in r.get("meets", []) if not m.get("closed") and m["at"] > time.time() * 1000] if s == 200 else []
if len(upcoming) < 2:
    day = 24 * 3600 * 1000
    # 한국 시각 저녁 7시 반(UTC 10:30)으로 맞춘다.
    now = int(time.time() * 1000) // day * day + (10 * 60 + 30) * 60 * 1000
    plans = [
        (now + 2 * day, "홍대", "더클라임 홍대점 1층 카운터 앞", "정모 · 초보 문제 위주", 8),
        (now + 4 * day, "홍대", "더클라임 홍대점 1층 카운터 앞", "정모 · 끝나고 저녁 같이", 10),
    ]
    for at, area, place, note, total in plans[len(upcoming):]:
        s, r = call("/api/meet", {"action": "create", "region": "seoul", "area": area, "place": place, "at": at, "seats": {"kind": "any", "total": total}, "cost": "each", "note": note}, token=owner["token"], tenant=CLUB)
        say(s == 200, f"일정 만들기: {note} ({s} {r.get('error', '')})")
        if s == 200:
            mid = r["meet"]["id"]
            for user in members[:3]:
                call("/api/meet", {"action": "apply", "id": mid}, token=user["token"], tenant=CLUB)
                call("/api/meet", {"action": "approve", "id": mid, "target": user["id"]}, token=owner["token"], tenant=CLUB)
            call("/api/meet", {"action": "send", "id": mid, "text": "이번 주도 7시 반에 봬요!"}, token=owner["token"], tenant=CLUB)
else:
    say(True, "다가오는 일정 2개 이상 있음")

# ── 소개팅 ─────────────────────────────────────────────
DATE = "demo-date"
host = account(uname("date_owner"), "운영팀", "")
tenant(DATE, "dating", {"name": "오늘의 인연", "description": "서로 조건이 맞는 사람만 소개해요", "headline": ["오늘,", "좋은 인연"]}, host)
say(profile(host, DATE, "m", 1990, ((80, 80, 90), (30, 30, 35)), want={"genders": ["f"], "ageMin": 20, "ageMax": 45, "regions": []}), "운영 계정 프로필")
people = [
    (uname("date01"), "지은", "f", 1996, "전시 보는 거 좋아해요", ((245, 170, 160), (110, 60, 70))),
    (uname("date02"), "서연", "f", 1994, "주말엔 한강 러닝", ((250, 200, 150), (120, 80, 60))),
    (uname("date03"), "유나", "f", 1998, "고양이 두 마리랑 살아요", ((220, 170, 230), (80, 50, 90))),
    (uname("date04"), "다은", "f", 1992, "맛집 탐방 같이 해요", ((170, 210, 240), (50, 70, 100))),
    (uname("date05"), "현우", "m", 1993, "캠핑·요리 좋아합니다", ((140, 190, 170), (40, 60, 55))),
    (uname("date06"), "준서", "m", 1995, "개발자, 주말엔 테니스", ((150, 170, 230), (40, 45, 85))),
    (uname("date07"), "태민", "m", 1991, "여행 사진 찍는 걸 좋아해요", ((230, 190, 130), (90, 70, 40))),
    (uname("date08"), "지호", "m", 1997, "음악·공연 자주 가요", ((200, 150, 150), (70, 45, 50))),
]
made = 0
for username, nick, gender, year, bio, colors in people:
    user = account(username, nick, bio)
    made += profile(user, DATE, gender, year, colors)
say(made == len(people), f"추천에 나올 데모 회원 {made}/{len(people)}명")

print()
print(f"동호회 체험: {BASE}/?t={CLUB}")
print(f"소개팅 체험: {BASE}/?t={DATE}")
print(f"동호회 관리자 화면: {BASE}/admin?t={CLUB}  (아이디 {owner['username']} / 비밀번호 {password_for(owner['username'])})")
