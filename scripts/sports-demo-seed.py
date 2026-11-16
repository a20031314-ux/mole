"""
체대입시·유소년 기록 모듈 장면 스크린샷용 가상 학원 — 판매 사이트(software-market /demo/sports)용. **로컬 서버 전용**.

  1) 로컬 프로덕션 서버를 시계 옮기기와 함께(회차가 과거 날짜 순서로 쌓이게):
       npm run build
       echo 0 > /tmp/demo-clock
       DEMO_CLOCK_FILE=/tmp/demo-clock NODE_OPTIONS="--require ./scripts/demo-clock.cjs" \
         AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> npx next start -p 3470
  2) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/sports-demo-seed.py > /tmp/sports-demo.json
  3) 장면: python3 scripts/sports-demo-shots.py

만드는 것 — 가게 `sports-shots` "한빛 체대입시"(체대입시·유소년 템플릿)
- 종목 6개(제자리멀리뛰기·좌전굴·10m 왕복·메디신볼·윗몸일으키기·배근력), 반 2개(입시 A반 12명·입시 B반 8명)
- 매주 토요일 8회차 기록(학생마다 실력·성장 속도가 달라 추이가 자연스럽게)
- **가상** 기준표 3개(실제 대학 배점표가 아님 — 실제 기준은 학교별 모집요강 확인), 학생마다 목표, 코치 한 줄, 학부모 링크 1개
- 출석부: 지난 6주 월·수·금(학생마다 결석·지각 빈도가 다르게), 오늘은 A반 일부만 찍어 둠
- 다시 돌리면 같은 회차 값을 바꿔 쓴다(종목·기준표는 이름이 같으면 그대로).

출력(JSON): base, tenant, owner, password, share, student
"""
import hashlib, hmac, json, math, os, random, sys, time, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
CLOCK = os.environ.get("DEMO_CLOCK_FILE", "/tmp/demo-clock")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

T = "sports-shots"
D = 24 * 3600 * 1000
KST = 9 * 3600 * 1000
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"sports-shots", hashlib.sha256).hexdigest()[:14]
rng = random.Random(7)


def log(text):
    print(text, file=sys.stderr)


def clock(ms_ago):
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


def rec(action, token, **body):
    return must(call("/api/record", {"action": action, **body}, token=token), action)


# ── 관리자 · 가게 ──────────────────────────────────────
clock(0)
must(call("/api/ops", {"action": "modules"}, ops=True), "운영자 키 확인")
s, r = call("/api/account/password/signup", {"username": "sp_owner", "password": PASSWORD})
if s != 200:
    r = must(call("/api/account/password/login", {"username": "sp_owner", "password": PASSWORD}), "관리자 로그인")
owner = r["token"]
owner_id = r["account"]["id"]
call("/api/account/profile", {"nickname": "김코치", "bio": ""}, token=owner)
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "sports", "brand": {"name": "한빛 체대입시", "description": "실기 기록으로 보는 입시 준비"}, "owners": [owner_id]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "owners": [owner_id]}, ops=True), "가게 고치기")

# ── 종목 ───────────────────────────────────────────────
# (이름, 단위, 방향, 소수, 시작 평균, 시작 편차, 8주 성장 평균)
EVENTS = [
    ("제자리멀리뛰기", "cm", "up", 0, 228, 14, 14),
    ("좌전굴", "cm", "up", 1, 15.0, 4.0, 1.8),
    ("10m 왕복달리기", "초", "down", 2, 10.15, 0.35, 0.45),
    ("메디신볼 던지기", "m", "up", 1, 8.6, 1.1, 1.0),
    ("윗몸일으키기", "회", "up", 0, 50, 7, 9),
    ("배근력", "kg", "up", 0, 128, 18, 14),
]
outline = rec("outline", owner)
have = {e["name"]: e for e in outline["events"]}
events = []
for name, unit, better, digits, *_ in EVENTS:
    event = have.get(name) or rec("event.save", owner, event={"name": name, "unit": unit, "better": better, "digits": digits})["event"]
    events.append(event)
log(f"종목 {len(events)}개")

# ── 가상 기준표(실제 대학 아님) ─────────────────────────
def rows(top, step, points, digits, n=10):
    """만점 값에서 한 칸씩 내려가며 점수 줄."""
    out = []
    for i in range(n):
        value = round(top - step * i, digits)
        out.append(f"{value} {points - i * (points // 10)}")
    return "\n".join(out)


STANDARDS = {
    "가상 A체육대학": [rows(270, 6, 50, 0), rows(24.0, 2.0, 50, 1), rows(9.30, -0.15, 50, 2), rows(11.0, 0.5, 50, 1), rows(68, 3, 50, 0), rows(170, 8, 50, 0)],
    "가상 B대 체육교육과": [rows(262, 5, 50, 0), rows(22.0, 1.5, 50, 1), rows(9.50, -0.12, 50, 2), rows(10.4, 0.4, 50, 1), rows(64, 3, 50, 0), rows(160, 7, 50, 0)],
    "가상 C대 스포츠과학": [rows(252, 6, 40, 0), rows(20.0, 2.0, 40, 1), rows(9.75, -0.15, 40, 2), rows(9.8, 0.5, 40, 1), rows(60, 3, 40, 0), rows(150, 8, 40, 0)],
}
have = {s["name"]: s for s in rec("outline", owner)["standards"]}
standards = []
for name, texts in STANDARDS.items():
    body = {"name": name, "rows": {event["id"]: text for event, text in zip(events, texts)}}
    if name in have:
        body["id"] = have[name]["id"]
    standards.append(rec("standard.save", owner, standard=body)["standard"])
log("가상 기준표 3개")

# ── 명단 ───────────────────────────────────────────────
A = ["김민준", "이서준", "박도윤", "최하준", "정시우", "강지호", "윤서연", "임하은", "한지민", "오유준", "서예준", "신수아"]
B = ["권도현", "황지안", "안건우", "송채원", "전민서", "홍태윤", "유하린", "고은우"]
outline = rec("outline", owner)
if not outline["students"]:
    rec("students.add", owner, text="\n".join([f"{n}, 입시 A반" for n in A] + [f"{n}, 입시 B반" for n in B]), classId=None)
    outline = rec("outline", owner)
students = outline["students"]
log(f"학생 {len(students)}명")

# ── 8회차 기록 ─────────────────────────────────────────
now = int(time.time() * 1000)
# 지난 토요일부터 거꾸로 8주. 한국 시각 오후 4시.
day = (now + KST) // D * D - KST
while time.gmtime((day + KST) / 1000).tm_wday != 5 or day + 16 * 3600 * 1000 > now:
    day -= D
saturdays = [day - (7 - i) * 7 * D + 16 * 3600 * 1000 for i in range(8)]
labels = [time.strftime("%-m/%-d", time.gmtime((t + KST) / 1000)) for t in saturdays]

ability = {s["id"]: (rng.gauss(0, 1), max(0.3, rng.gauss(1.0, 0.35))) for s in students}
# 종목마다 성장 속도를 따로(학생마다 많이 는 종목이 다르게).
pace = {(s["id"], e[0]): max(0.2, rng.lognormvariate(0, 0.55)) for s in students for e in EVENTS}
for index, (at, label) in enumerate(zip(saturdays, labels)):
    clock(now - at)
    # 로그인 토큰은 발급 시각이 '지금'보다 뒤면 안 받는다 → 시계를 옮긴 뒤 다시 로그인.
    past = must(call("/api/account/password/login", {"username": "sp_owner", "password": PASSWORD}), "관리자 로그인")["token"]
    rows_out = []
    for student in students:
        if rng.random() < 0.06 and index not in (0, 7):
            continue  # 가끔 결석
        level, speed = ability[student["id"]]
        for event, (name, unit, better, digits, mean, sd, growth) in zip(events, EVENTS):
            base = mean + level * sd * (1 if better == "up" else -1)
            progress = growth * speed * pace[(student["id"], name)] * (1 - math.exp(-index / 3.2)) / (1 - math.exp(-7 / 3.2))
            value = base + (progress if better == "up" else -progress) + rng.gauss(0, sd * 0.08)
            rows_out.append({"student": student["id"], "event": event["id"], "value": f"{round(value, digits)}"})
    rec("entry.save", past, session=label, rows=rows_out)
clock(0)
log(f"회차 {labels[0]} ~ {labels[-1]}")

# ── 목표 · 코치 한 줄 · 학부모 링크 ─────────────────────
NOTES = {
    "김민준": "왕복달리기 스타트 반응이 좋아졌어요. 다음 4주는 방향 전환 연습을 더 넣어요.",
    "윤서연": "좌전굴이 꾸준히 늘고 있어요. 메디신볼은 하체 힘을 같이 쓰는 연습 중이에요.",
    "권도현": "멀리뛰기 착지가 안정됐어요.",
}
for i, student in enumerate(students):
    rec("target.set", owner, student=student["id"], standard=standards[i % 3]["id"] if i % 5 != 4 else standards[0]["id"])
    if student["name"] in NOTES:
        rec("note.set", owner, student=student["id"], text=NOTES[student["name"]])
clock(0)
# ── 출석부 ─────────────────────────────────────────────
today = time.strftime("%Y%m%d", time.gmtime((now + KST) / 1000))
habit = {s["id"]: (max(0.0, rng.gauss(0.07, 0.06)), max(0.0, rng.gauss(0.05, 0.04))) for s in students}
habit[next(s["id"] for s in students if s["name"] == "김민준")] = (0.03, 0.04)
for back in range(42, 0, -1):
    at = now - back * D
    if time.gmtime((at + KST) / 1000).tm_wday not in (0, 2, 4):
        continue
    day_text = time.strftime("%Y%m%d", time.gmtime((at + KST) / 1000))
    marks = []
    for student in students:
        out, late = habit[student["id"]]
        r = rng.random()
        status = "excused" if r < 0.02 else "out" if r < 0.02 + out else "late" if r < 0.02 + out + late else "in"
        marks.append({"student": student["id"], "status": status})
    rec("attend.save", owner, day=day_text, rows=marks)
class_a = [s for s in students if s["name"] in A]
rec("attend.save", owner, day=today, rows=[{"student": s["id"], "status": "late" if i == 5 else "in"} for i, s in enumerate(class_a[:9])])
log(f"출석부 ~ {today}")

first = next(s for s in students if s["name"] == "김민준")
share = rec("share.make", owner, student=first["id"])["share"]["key"]

print(json.dumps({"base": BASE, "tenant": T, "owner": "sp_owner", "password": PASSWORD, "share": share, "student": first["id"]}, ensure_ascii=False, indent=1))
