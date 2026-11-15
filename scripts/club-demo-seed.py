"""
동호회 장면 스크린샷용 가상 동호회 — 판매 사이트(software-market /demo/club)용. **로컬 서버 전용**.

  1) 로컬 프로덕션 서버를 시계 옮기기와 함께(글·채팅 시각이 "방금"으로만 찍히지 않게):
       npm run build
       echo 0 > /tmp/demo-clock
       DEMO_CLOCK_FILE=/tmp/demo-clock NODE_OPTIONS="--require ./scripts/demo-clock.cjs" \
         AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> npx next start -p 3470
  2) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/club-demo-seed.py > /tmp/club-demo.json
  3) 장면: python3 scripts/club-demo-shots.py

만드는 것 — 가게 `club-shots` "마포 클라이밍 클럽"(동호회 템플릿, 승인제)
- 운영진 2명(클럽장·총무 = 가게 관리자), 회원 18명, 가입 신청 대기 3명, 가입 안 한 방문자 1명
- 공지 2개, 게시글 8개(지난 며칠에 걸쳐), 다가오는 정모 3개(신청·수락·대기), 정모 단체방 대화
- 시각은 DEMO_CLOCK_FILE에 밀리초를 적어 서버 시계를 과거로 돌려 놓고 쓴다. 끝나면 0으로 돌려 둔다.
- 계정 비밀번호는 OPS_KEY에서 만든다(같은 키면 다시 돌려도 로그인). 다시 돌리면 이미 있는 글·모임 위에 더 쌓이니 서버를 새로 띄워서 돌린다.

출력(JSON): base, tenant, password, owner, member, visitor, meets
"""
import base64, hashlib, hmac, io, json, os, struct, sys, time, urllib.error, urllib.request, zlib

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
CLOCK = os.environ.get("DEMO_CLOCK_FILE", "/tmp/demo-clock")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

T = "club-shots"
H = 3600 * 1000
D = 24 * H
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"club-shots", hashlib.sha256).hexdigest()[:14]


def log(text):
    print(text, file=sys.stderr)


def clock(ms_ago):
    """서버 시계를 ms_ago 밀리초 전으로."""
    with open(CLOCK, "w") as f:
        f.write(str(-int(ms_ago)))
    time.sleep(0.15)


def call(path, body=None, token=None, ops=False):
    headers = {"Content-Type": "application/json", "x-tenant": T}
    if token:
        headers["x-auth-token"] = token
    if ops:
        headers["x-ops-key"] = OPS_KEY
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method="POST" if data else "GET")
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def must(result, label):
    s, r = result
    if s != 200:
        sys.exit(f"{label}: {s} {r}")
    return r


def avatar(name, color):
    """이름 첫 글자 동그라미(사진 대신). PIL이 없으면 단색."""
    try:
        from PIL import Image, ImageDraw, ImageFont

        img = Image.new("RGB", (240, 320), color)
        draw = ImageDraw.Draw(img)
        font = None
        for path in ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", "/System/Library/Fonts/AppleSDGothicNeo.ttc"):
            if os.path.exists(path):
                font = ImageFont.truetype(path, 120)
                break
        if font:
            draw.text((120, 160), name[0], font=font, fill=(255, 250, 244), anchor="mm")
        buf = io.BytesIO()
        img.save(buf, "PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    except ImportError:
        row = b"\x00" + bytes(color) * 240
        raw = row * 320

        def chunk(kind, payload):
            return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)

        png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 240, 320, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
        return "data:image/png;base64," + base64.b64encode(png).decode()


PALETTE = [(196, 104, 62), (74, 120, 110), (150, 86, 120), (82, 96, 160), (170, 130, 60), (110, 130, 70), (160, 80, 80), (70, 110, 150)]


def person(username, nickname, gender, year, bio, index, profile=True):
    s, r = call("/api/account/password/signup", {"username": username, "password": PASSWORD})
    if s != 200:
        r = must(call("/api/account/password/login", {"username": username, "password": PASSWORD}), f"{username} 로그인")
    user = {"token": r["token"], "id": r["account"]["id"], "username": username, "name": nickname}
    call("/api/account/profile", {"nickname": nickname, "bio": bio}, token=user["token"])
    user["args"] = (gender, year, index)
    if profile:
        make_profile(user)
    return user


def make_profile(user):
    gender, year, index = user["args"]
    nickname = user["name"]
    s, me = call("/api/dating", {"action": "me"}, token=user["token"])
    if not (s == 200 and me.get("profile") and me["profile"]["photos"]):
        want = {"genders": ["m", "f"], "ageMin": 20, "ageMax": 45, "regions": []}
        must(call("/api/dating", {"action": "save", "gender": gender, "birthYear": year, "region": "seoul", "want": want, "visible": False}, token=user["token"]), f"{nickname} 프로필")
        must(call("/api/dating", {"action": "photoAdd", "image": avatar(nickname, PALETTE[index % len(PALETTE)])}, token=user["token"]), f"{nickname} 사진")


clock(0)
must(call("/api/ops", {"action": "modules"}, ops=True), "운영자 키 확인")

# ── 사람 ───────────────────────────────────────────────
clock(40 * D)
owner = person("cs_owner", "지훈", "m", 1990, "클럽장 · 볼더링 8년차", 0, profile=False)
staff = person("cs_staff", "예진", "f", 1992, "총무 · 사진 담당", 1, profile=False)
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "club", "brand": {"name": "마포 클라이밍 클럽", "description": "화·목 저녁 홍대 암장 정모 · 초보 환영"}, "owners": [owner["id"], staff["id"]]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "owners": [owner["id"], staff["id"]]}, ops=True), "가게 고치기")
make_profile(owner)
make_profile(staff)
must(call("/api/club", {"action": "mode", "joinMode": "approval"}, token=owner["token"]), "승인제")

CREW = [
    ("수아", "f", 1996), ("민재", "m", 1993), ("하린", "f", 1998), ("도윤", "m", 1995), ("서준", "m", 1994), ("지아", "f", 1997),
    ("현우", "m", 1991), ("유나", "f", 1999), ("태민", "m", 1992), ("다은", "f", 1995), ("준서", "m", 1996), ("소율", "f", 1994),
    ("건우", "m", 1990), ("채원", "f", 1998), ("시우", "m", 1997), ("나연", "f", 1993), ("우진", "m", 1995), ("가은", "f", 1996),
]
members = []
for i, (name, gender, year) in enumerate(CREW):
    clock((38 - i * 1.8) * D)
    user = person(f"cs_m{i:02d}", name, gender, year, "", i + 2)
    must(call("/api/club", {"action": "join"}, token=user["token"]), f"{name} 가입 신청")
    must(call("/api/club", {"action": "approve", "target": user["id"]}, token=owner["token"]), f"{name} 수락")
    members.append(user)
log(f"회원 {len(members)}명")

pending = []
for i, (name, gender, year, ago) in enumerate([("민서", "f", 1997, 5 * H), ("재윤", "m", 1994, 3 * H), ("하은", "f", 2000, 40 * 60 * 1000)]):
    clock(ago)
    user = person(f"cs_p{i}", name, gender, year, "", i + 5)
    must(call("/api/club", {"action": "join"}, token=user["token"]), f"{name} 가입 신청")
    pending.append(user)
clock(0)
visitor = person("cs_visit", "서윤", "f", 1998, "", 3)
log("가입 신청 3명 · 방문자 1명")

# ── 공지 · 게시글 ──────────────────────────────────────
def post(user, text, ago, notice=False):
    clock(ago)
    must(call("/api/club", {"action": "post", "text": text, "notice": notice}, token=user["token"]), "글")


# 공지는 나중에 올린 게 위.
post(staff, "11월 회비 2만 원은 이번 주 금요일까지 총무에게 부탁드려요 🙏", 9 * D, True)
post(owner, "📌 정모 안내\n화·목 19:30 홍대 더클라임 1층\n첫 방문은 암장 입장료만 각자 내요.\n초보는 클럽장에게 미리 말해 주세요!", 3 * D, True)
for user, text, ago in [
    (members[2], "초크백 추천 부탁드려요~ 입문용으로요", 6 * D),
    (members[9], "다음 달에 실내 리드 체험 가실 분 있나요? 장비 대여 된대요", 5 * D + 4 * H),
    (staff, "지난 목요일 정모 사진 앨범에 올렸어요. 표정 관리 실패한 분들 죄송 ㅎㅎ", 4 * D),
    (members[1], "이번 주 토요일 북한산 인수봉 가실 분? 장비 같이 챙겨요", 2 * D + 6 * H),
    (members[6], "손가락 테이핑 하는 법 영상 공유해요. 처음엔 이것만 알아도 덜 아파요", 2 * D),
    (members[13], "다음 정모 처음 가요! 신발은 암장에서 빌리면 되나요?", 26 * H),
    (members[4], "클럽 단체 티셔츠 수요조사 한번 해 봐요. 색 투표 받습니다", 9 * H),
    (members[0], "오늘 처음으로 초록 문제 완등했어요!! 다들 응원해 주셔서 감사해요 🧗‍♀️", 2 * H),
]:
    post(user, text, ago)
log("공지 2 · 게시글 8")

# ── 정모 일정 ──────────────────────────────────────────
# 한국 시각 저녁 7시 반(UTC 10:30). 모임은 만든 시각부터 7일 안이어야 해서 하루 전으로 돌려 놓고 만든다.
real_now = int(time.time() * 1000)
KST = 9 * H


def next_day(weekday, hour, minute=0, after=None):
    """다음 그 요일(월 0 … 일 6) 한국 시각 hour:minute, 밀리초."""
    start = after or real_now + 6 * H
    day = (start + KST) // D * D - KST  # 한국 날짜 0시
    for k in range(0, 8):
        at = day + k * D + (hour * 60 + minute) * 60 * 1000
        if at > start and time.gmtime((at + KST) / 1000).tm_wday == weekday:
            return at
    raise RuntimeError


tue, thu, sat = next_day(1, 19, 30), next_day(3, 19, 30), next_day(5, 10)
first, second, third = sorted([(tue, "화"), (thu, "목"), (sat, "토")])
PLANS = []
for (at, day), people in zip([first, second, third], [([staff] + members[:7], members[8:10]), (members[8:12], [members[12]]), (members[12:14], [])]):
    if day == "토":
        PLANS.append((at, "홍대", "더클라임 홍대점 1층 카운터 앞", "토요 오전 정모 · 지구력 연습, 점심 같이", 8, *people))
    else:
        PLANS.append((at, "홍대", "더클라임 홍대점 1층 카운터 앞", f"{day}요 정모 · 초보 문제 위주, 끝나고 저녁 같이", 10, *people))
meets = []
for at, area, place, note, total, approved, waiting in PLANS:
    back = max(2 * H, min(D, 7 * D - (at - real_now) - H))
    clock(back)
    r = must(call("/api/meet", {"action": "create", "region": "seoul", "area": area, "place": place, "at": at, "seats": {"kind": "any", "total": total}, "cost": "each", "note": note}, token=owner["token"]), "정모 만들기")
    mid = r["meet"]["id"]
    for k, user in enumerate(approved):
        clock(back - (k + 1) * back / (len(approved) + 2))
        must(call("/api/meet", {"action": "apply", "id": mid}, token=user["token"]), "참가 신청")
        must(call("/api/meet", {"action": "approve", "id": mid, "target": user["id"]}, token=owner["token"]), "수락")
    for user in waiting:
        clock(50 * 60 * 1000)
        must(call("/api/meet", {"action": "apply", "id": mid}, token=user["token"]), "참가 신청")
    meets.append(mid)

chat = [
    (owner, "이번 정모도 시간 맞춰 1층에서 봬요!", 20 * H),
    (members[0], "저 10분쯤 늦을 것 같아요 ㅠ 먼저 시작해 주세요", 6 * H),
    (members[3], "신발 사이즈 맞는 거 없으면 제 거 하나 더 가져갈게요", 5 * H),
    (members[5], "처음인데 잘 부탁드려요! 초크만 챙기면 될까요?", 3 * H),
    (staff, "네 초크만 있으면 돼요. 끝나고 근처에서 저녁 먹어요 🍜", 2 * H + 40 * 60 * 1000),
    (members[1], "저녁 메뉴는 국밥 한 표", 70 * 60 * 1000),
]
for user, text, ago in chat:
    clock(ago)
    must(call("/api/meet", {"action": "send", "id": meets[0], "text": text}, token=user["token"]), "단체방")
log("정모 3개 · 단체방 대화")

clock(0)
print(json.dumps({
    "base": BASE, "tenant": T, "password": PASSWORD,
    "owner": owner["username"], "staff": staff["username"], "member": members[0]["username"], "newbie": members[15]["username"], "visitor": visitor["username"],
    "meets": meets,
}, ensure_ascii=False, indent=1))
