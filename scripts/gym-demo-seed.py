"""
헬스장·PT 장면 스크린샷용 가상 헬스장 — 판매 사이트(software-market /demo/gym)용. **로컬 서버 전용**.
예약·이용권·출석(book) + 회원 결제(pay) + 역할(직원)을 쓴다.

  1) 가짜 포트원(결제됨 장면용): python3 scripts/fake-portone.py &        (127.0.0.1:3999)
  2) 로컬 프로덕션 서버를 시계 옮기기와 함께:
       npm run build
       echo 0 > /tmp/demo-clock
       DEMO_CLOCK_FILE=/tmp/demo-clock NODE_OPTIONS="--require ./scripts/demo-clock.cjs" \
         AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> PAY_KEYS_SECRET=<32자 이상 아무 값> \
         PAY_PORTONE_API_BASE=http://127.0.0.1:3999 npx next start -p 3470
  3) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/gym-demo-seed.py > /tmp/gym-demo.json
  4) 장면: python3 scripts/gym-demo-shots.py

만드는 것 — 가게 `gym-shots` "모아 피트니스"(헬스장·PT 템플릿 + 회원 결제)
- 이용권 4종(10회·20회 PT, 1개월·3개월 자유 이용), 시간표 6개(평일 모닝 서킷·점심 스트레칭·저녁 그룹 PT, 화·목 하이록스, 주말 바디펌프·일요 요가)
- 관리자 1·매니저 1·코치 1, 회원 24명(이용권 남은 횟수·끝 날짜가 다 다르게)
- **명단 날**(가장 최근 평일): 그날 수업 예약·대기, QR 출석·코치 출석 표시, 자유 이용 출석 — 시계를 그날로 옮겨서 씀
- 앞으로 수업 예약(한 수업은 정원이 차서 대기), 청구(결제됨·결제 전·기한 지남), 보는 회원(`gym_m01`)은 오늘 아직 출석 안 함
- 다시 돌리면 이미 있는 것은 두고 이어서 씀(처음부터 다시 찍으려면 서버를 새로 띄움 — 메모리 저장)

출력(JSON): base, tenant, owner, member, password, desk, boardDay
"""
import hashlib, hmac, json, os, random, sys, time, urllib.error, urllib.request, base64, struct, zlib

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
CLOCK = os.environ.get("DEMO_CLOCK_FILE", "/tmp/demo-clock")
FAKE_PG = os.environ.get("FAKE_PG", "http://127.0.0.1:3999")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

T = "gym-shots"
H = 3600 * 1000
D = 24 * H
KST = 9 * H
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"gym-shots", hashlib.sha256).hexdigest()[:14]
rng = random.Random(11)
REAL_NOW = int(time.time() * 1000)


def log(text):
    print(text, file=sys.stderr)


def clock_at(ms):
    """서버 시계를 그 시각(ms)으로."""
    with open(CLOCK, "w") as f:
        f.write(str(int(ms - REAL_NOW)))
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


def png(color):
    raw = b"".join(b"\x00" + bytes(color) * 8 for _ in range(8))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    body = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 8, 8, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
    return "data:image/png;base64," + base64.b64encode(body).decode()


def account(username, nickname, photo=False):
    """가입(이미 있으면 로그인) + 이름. photo면 앱 시작 화면을 넘기게 가게 안 프로필·사진까지."""
    s, r = call("/api/account/password/signup", {"username": username, "password": PASSWORD})
    if s != 200:
        r = must(call("/api/account/password/login", {"username": username, "password": PASSWORD}), f"{username} 로그인")
    token = r["token"]
    call("/api/account/profile", {"nickname": nickname, "bio": ""}, token=token)
    if photo:
        call("/api/dating", {"action": "save", "gender": "f", "birthYear": 1994, "region": "seoul", "want": {"genders": ["m", "f"], "ageMin": 20, "ageMax": 60, "regions": []}, "visible": False}, token=token)
        if not call("/api/dating", {"action": "me"}, token=token)[1].get("profile", {}).get("photos"):
            call("/api/dating", {"action": "photoAdd", "image": png([120, 170, 150])}, token=token)
    return token


def login(username):
    return must(call("/api/account/password/login", {"username": username, "password": PASSWORD}), f"{username} 로그인")["token"]


def book(action, token, **body):
    return call("/api/book", {"action": action, **body}, token=token)


def kst_day_start(ms):
    return (ms + KST) // D * D - KST


def ymd(ms):
    return time.strftime("%Y%m%d", time.gmtime((ms + KST) / 1000))


# ── 가게 · 직원 ─────────────────────────────────────────
clock_at(REAL_NOW)
must(call("/api/ops", {"action": "modules"}, ops=True), "운영자 키 확인")
owner = account("gym_owner", "박관장", photo=True)
owner_id = must(call("/api/account/me", None, token=owner), "내 계정")["account"]["id"]
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "gym", "brand": {"name": "모아 피트니스", "description": "예약하고, QR로 출석하세요"}, "owners": [owner_id]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "owners": [owner_id]}, ops=True), "가게 고치기")
must(call("/api/ops", {"action": "update", "id": T, "modules": {"pay": True}}, ops=True), "회원 결제 켜기")
s, r = call("/api/ops", {"action": "payKeys.save", "id": T, "storeId": "store-demo-gym", "channelKey": "channel-key-demo-gym", "secret": "local-secret"}, ops=True)
if s != 200:
    log(f"가게 PG 키 저장 못 함({r}) — PAY_KEYS_SECRET 없이 띄웠으면 결제 장면은 '결제 준비 중'으로 나와요")
account("gym_manager", "이매니저")
account("gym_coach", "김코치")
must(call("/api/admin", {"action": "staff.set", "target": "gym_manager", "role": "manager"}, token=owner), "매니저")
must(call("/api/admin", {"action": "staff.set", "target": "gym_coach", "role": "staff"}, token=owner), "코치")

# ── 이용권 종류 · 시간표 ─────────────────────────────────
PRODUCTS = [
    {"name": "PT 10회", "kind": "count", "count": 10, "days": 90, "price": 550000},
    {"name": "PT 20회", "kind": "count", "count": 20, "days": 180, "price": 990000},
    {"name": "자유 이용 1개월", "kind": "period", "days": 30, "price": 99000},
    {"name": "자유 이용 3개월", "kind": "period", "days": 90, "price": 270000},
]
have = {p["name"]: p for p in must(book("products", owner), "이용권 종류")["products"]}
products = {}
for item in PRODUCTS:
    found = have.get(item["name"])
    rows = must(book("product.save", owner, product={**item, **({"id": found["id"]} if found else {})}), "이용권 종류 저장")["products"]
    products[item["name"]] = next(p for p in rows if p["name"] == item["name"])

SLOTS = [
    {"title": "모닝 서킷", "weekdays": [1, 2, 3, 4, 5, 6], "start": "07:00", "minutes": 50, "capacity": 12, "staff": "김코치"},
    {"title": "점심 스트레칭", "weekdays": [1, 2, 3, 4, 5], "start": "12:20", "minutes": 30, "capacity": 8, "staff": "이코치"},
    {"title": "저녁 그룹 PT", "weekdays": [1, 2, 3, 4, 5], "start": "19:00", "minutes": 50, "capacity": 10, "staff": "김코치"},
    {"title": "하이록스 클래스", "weekdays": [2, 4], "start": "20:30", "minutes": 60, "capacity": 12, "staff": "박관장"},
    {"title": "주말 바디펌프", "weekdays": [0, 6], "start": "10:00", "minutes": 50, "capacity": 14, "staff": "이코치"},
    {"title": "일요 리커버리 요가", "weekdays": [0], "start": "17:00", "minutes": 40, "capacity": 10, "staff": "이코치"},
]
have = {s["title"]: s for s in must(book("slots", owner), "시간표")["slots"]}
slots = {}
for item in SLOTS:
    found = have.get(item["title"])
    rows = must(book("slot.save", owner, slot={**item, **({"id": found["id"]} if found else {})}), "시간표 저장")["slots"]
    slots[item["title"]] = next(s for s in rows if s["title"] == item["title"])
must(book("settings.save", owner, settings={"cancelHours": 3, "openDays": 7, "waitlist": True}), "설정")
log("이용권 4종 · 시간표 6개")

# ── 회원 · 이용권 ──────────────────────────────────────
NAMES = ["정지수", "김도현", "이서윤", "박준영", "최유나", "한승우", "오세린", "윤재민", "장하늘", "임다은", "강태오", "신예린",
         "조민혁", "배수빈", "송가온", "홍지후", "문채은", "남궁현", "백서아", "유건", "서다인", "권민재", "노하율", "진우성"]
members = []
today = kst_day_start(REAL_NOW)
for i, name in enumerate(NAMES):
    username = f"gym_m{i + 1:02d}"
    token = account(username, name, photo=(i == 0))
    members.append({"username": username, "name": name, "token": token})
for i, m in enumerate(members):
    passes = must(book("passes", owner, target=m["username"]), "이용권 보기")["passes"]
    if passes:
        continue
    kind = ["PT 10회", "자유 이용 1개월", "PT 20회", "자유 이용 3개월", "PT 10회", "자유 이용 1개월"][i % 6]
    start = ymd(today - rng.randint(3, 25) * D)
    issued = must(book("pass.issue", owner, target=m["username"], productId=products[kind]["id"], start=start), "발급")["passes"][0]
    if issued["kind"] == "count":
        used = rng.randint(1, issued["total"] - 3) if i else 2
        must(book("pass.adjust", owner, target=m["username"], passId=issued["id"], left=issued["total"] - used), "남은 횟수")
log(f"회원 {len(members)}명 · 이용권")

# ── 명단 날(가장 최근 평일) ─────────────────────────────
board = today
while time.gmtime((board + KST) / 1000).tm_wday > 4 or board + 21 * H > REAL_NOW:
    board -= D
board_ymd = ymd(board)
sessions = [(slots["모닝 서킷"], 7 * 60, 7), (slots["점심 스트레칭"], 12 * 60 + 20, 5), (slots["저녁 그룹 PT"], 19 * 60, 9)]
if time.gmtime((board + KST) / 1000).tm_wday in (1, 3):
    sessions.append((slots["하이록스 클래스"], 20 * 60 + 30, 0))
regulars = members[1:]  # 보는 회원(gym_m01)은 명단 날 기록 없이
board_state = must(book("board", owner, ymd=board_ymd), "명단")["sessions"]
if not any(row["booked"] for row in board_state):
    clock_at(board + 5 * H)  # 새벽 5시에 예약
    tokens = {m["username"]: login(m["username"]) for m in regulars}
    pool = regulars[:]
    rng.shuffle(pool)
    events = []  # (그날 몇 분, 회원) — 출석은 시각 순서대로 써야 기록이 자연스럽다
    for slot, minutes, count in sessions:
        sid = f"{slot['id']}.{board_ymd}"
        people, pool = pool[:count], pool[count:]  # 수업마다 다른 사람(하루 한 번 출석)
        for m in people:
            s, r = book("book", tokens[m["username"]], id=sid)
            if s != 200:
                log(f"예약 못 함 {m['name']} {r}")
        for j, m in enumerate(people):
            if rng.random() < 0.15:
                continue  # 노쇼
            events.append((minutes - 12 + j, m))
    for k, m in enumerate(pool):  # 남은 사람은 자유 이용
        events.append((9 * 60 + k * 83, m))
    desk = must(book("desk", login("gym_owner")), "출석 키")["key"]
    lunch = f"{slots['점심 스트레칭']['id']}.{board_ymd}"
    lunch_people = []
    events.append((12 * 60 + 40, None))  # 코치가 점심 수업 명단에서 출석 표시하는 때
    coach = None
    for minutes, m in sorted(events, key=lambda e: e[0]):
        if m is None:
            clock_at(board + minutes * 60 * 1000)
            coach = login("gym_coach")
            for p in lunch_people:
                call("/api/book", {"action": "attend", "id": lunch, "target": p["username"], "on": True}, token=coach)
            continue
        if 12 * 60 + 8 <= minutes <= 12 * 60 + 20 and len(lunch_people) < 2:
            lunch_people.append(m)  # 점심 수업 두 명은 QR 대신 코치가 명단에서
            continue
        clock_at(board + minutes * 60 * 1000)
        book("checkin", tokens[m["username"]], key=desk)
    clock_at(REAL_NOW)
log(f"명단 날 {board_ymd}")

# ── 앞으로 수업 예약(내일·모레) ─────────────────────────
clock_at(REAL_NOW)
tokens = {m["username"]: login(m["username"]) for m in members}
viewer = members[0]
for offset in (1, 2):
    day = today + offset * D
    wd = (time.gmtime((day + KST) / 1000).tm_wday + 1) % 7  # 0 = 일요일
    for slot in slots.values():
        if wd not in slot["weekdays"]:
            continue
        sid = f"{slot['id']}.{ymd(day)}"
        full = slot["title"] == "저녁 그룹 PT" and offset == 1
        n = slot["capacity"] + 2 if full else rng.randint(slot["capacity"] // 3, slot["capacity"] - 2)
        for m in rng.sample(members[1:], min(len(members) - 1, n)):
            book("book", tokens[m["username"]], id=sid)
        if slot["title"] == "모닝 서킷" and offset == 1:
            book("book", tokens[viewer["username"]], id=sid)
        if full:
            book("book", tokens[viewer["username"]], id=sid)  # 정원이 차 있어 대기
log("앞으로 수업 예약")

# ── 청구 ─────────────────────────────────────────────
def pay(action, token, **body):
    return call("/api/pay", {"action": action, **body}, token=token)


def fake_paid(payment_id, amount):
    req = urllib.request.Request(FAKE_PG + "/__pay", json.dumps({"id": payment_id, "amount": amount}).encode(), {"Content-Type": "application/json"}, method="POST")
    try:
        urllib.request.urlopen(req, timeout=5)
        return True
    except Exception:
        return False


manager = login("gym_manager")
if not must(pay("list", manager), "청구 목록")["invoices"]:
    month = time.strftime("%-m", time.gmtime((REAL_NOW + KST) / 1000))
    due_past = ymd(today - 3 * D)
    due_next = ymd(today + 5 * D)
    # 결제됨: 회원 몇 명이 이용권을 사고 결제(가짜 포트원)
    for m in members[3:9]:
        product = products["PT 10회"] if m["name"] in ("박준영", "한승우") else products["자유 이용 1개월"]
        inv = must(pay("buy", tokens[m["username"]], productId=product["id"]), "구매")["invoice"]
        start = must(pay("start", tokens[m["username"]], id=inv["id"]), "결제 시작")
        if fake_paid(start["paymentId"], inv["amount"]):
            pay("confirm", tokens[m["username"]], id=inv["id"], paymentId=start["paymentId"])
    # 결제 전·기한 지남
    must(pay("create", manager, targets=[m["username"] for m in members[9:13]], productId=products["자유 이용 1개월"]["id"], title=f"{month}월 자유 이용 연장", due=due_past), "기한 지난 청구")
    must(pay("create", manager, targets=[m["username"] for m in members[13:17]], title="락커 이용료(3개월)", amount=30000, due=due_next), "락커 청구")
    must(pay("create", manager, targets=[viewer["username"]], productId=products["PT 10회"]["id"], title="PT 10회 재등록", due=due_next), "보는 회원 청구")
log("청구")

desk = must(book("desk", owner), "출석 키")["key"]
clock_at(REAL_NOW)
print(json.dumps({"base": BASE, "tenant": T, "owner": "gym_owner", "member": viewer["username"], "password": PASSWORD, "desk": desk, "boardDay": board_ymd}, ensure_ascii=False, indent=1))
