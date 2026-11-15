"""
학원 학습 모듈 데모 가게를 가상 데이터로 채운다 — 판매 사이트 스크린샷·체험용.

  BASE=<주소> OPS_KEY=<운영자 키> python3 scripts/learn-demo-seed.py [가게 주소=demo-academy] > /tmp/learn-demo.json

넣는 것(모두 가상):
  - 가게 "샘플 수학학원"(학원 템플릿), 관리자 계정 demo_<4자>_teacher(비밀번호는 OPS_KEY에서 만듦, 끝에 찍음)
  - 문제 39개: 1단원 일차방정식(이항·계수·괄호 풀기), 2단원 일차함수(기울기·y절편·그래프 읽기), 힌트·해설 단계
  - 반 2개·학생 11명, 지난 회차 4번 채점 기록(학생마다 실력·오름세 다르게)
  - 중2 A반: 학생마다 맞춤 숙제 + 반 공통 숙제, 학생 몇 명이 앱에서 풀고 공통 숙제 문제에 질문
  - 질문 셋 중 하나는 "수업에서 다룸", 하나는 답장, 하나는 처리 전
  - 민지 학부모 리포트 링크

다시 돌리면 가게가 이미 있으니 멈춘다(같은 가게에 기록이 두 번 쌓이지 않게). 새로 하려면 다른 가게 주소로.
출력(JSON): 가게·관리자 계정·학생 입장 코드·시험지·학부모 링크 열쇠 — 스크린샷 스크립트가 읽는다. 운영 키는 찍지 않는다.
"""
import hashlib, hmac, json, os, random, sys, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
TENANT = sys.argv[1] if len(sys.argv) > 1 else "demo-academy"
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
rng = random.Random(20261115)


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
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def must(result, label):
    status, data = result
    if status != 200:
        sys.exit(f"✗ {label}: {status} {data}")
    print(f"✓ {label}", file=sys.stderr)
    return data


TAG = hmac.new(OPS_KEY.encode(), b"learn-demo", hashlib.sha256).hexdigest()[:4]
USER = f"demo_{TAG}_teacher"
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), USER.encode(), hashlib.sha256).hexdigest()[:14]

# ── 교사 계정·가게 ─────────────────────────
s, r = call("/api/account/password/signup", {"username": USER, "password": PASSWORD})
if s != 200:
    s, r = call("/api/account/password/login", {"username": USER, "password": PASSWORD})
token = must((s, r), "교사 계정")["token"]

s, r = call("/api/ops", {"action": "create", "id": TENANT, "template": "academy", "brand": {"name": "샘플 수학학원"}, "owners": [USER]}, ops=True)
if s == 409 or r.get("error") == "TAKEN":
    sys.exit(f"✗ 가게 {TENANT}가 이미 있어요 — 다른 주소로 돌려 주세요")
must((s, r), f"가게 {TENANT}")


def learn(action, **body):
    return call("/api/learn", {"action": action, **body}, token=token, tenant=TENANT)


def student(action, **body):
    return call("/api/learn/student", {"action": action, **body}, tenant=TENANT)


# ── 문제 39개 ─────────────────────────
LEVEL = {1: "기본", 2: "중간", 3: "심화"}
rows = []


def add(unit, concept, level, text, answer, hints, steps, choices=""):
    q = lambda v: '"' + str(v).replace('"', '""') + '"'
    rows.append(",".join(map(q, [unit, concept, LEVEL[level], text, answer, choices, *(hints + ["", "", ""])[:3], "|".join(steps)])))


U1, U2 = "1단원 일차방정식", "2단원 일차함수"
for i, (a, b) in enumerate([(3, 8), (7, 2), (-4, 6), (5, 12), (9, 4), (-6, -1)]):
    add(U1, "이항", 1 if i < 3 else 2, f"x {'+' if a > 0 else '-'} {abs(a)} = {b} 일 때 x는?", b - a,
        [f"좌변의 {'+' if a > 0 else '-'}{abs(a)}를 우변으로 옮겨요", "옮기면 부호가 바뀌어요"], [f"x = {b} {'-' if a > 0 else '+'} {abs(a)}", f"x = {b - a}"])
for i, (a, b, c) in enumerate([(2, 5, 9), (3, 1, 13), (4, -2, 7), (5, 3, -5)]):
    x = (c - b) // (a - 1)
    add(U1, "이항", 3, f"{a}x {'+' if b >= 0 else '-'} {abs(b)} = x + {c} 일 때 x는?", x, ["x항은 왼쪽, 숫자는 오른쪽으로", "옮긴 항은 부호가 바뀌어요"],
        [f"{a}x - x = {c} {'-' if b >= 0 else '+'} {abs(b)}", f"{a - 1}x = {c - b}", f"x = {x}"])
for i, (a, x) in enumerate([(4, 3), (5, 7), (-3, -5), (6, 4), (-2, 8), (7, -3)]):
    choices = "|".join(str(v) for v in sorted({x, x + 1, x - 1, -x}))
    add(U1, "계수", 1 if i < 2 else 2 if i < 4 else 3, f"{a}x = {a * x} 일 때 x는?", x, [f"양변을 {a}로 나눠요"] + (["음수로 나누면 부호가 바뀌어요"] if a < 0 else []),
        [f"x = {a * x} ÷ ({a})", f"x = {x}"], choices)
for i, (k, a, c) in enumerate([(2, 3, 14), (3, -1, 6), (-2, 4, -6), (4, 2, 28), (5, -3, 10), (-3, 1, -15)]):
    x = (c // k) - a
    add(U1, "괄호 풀기", 2 if i < 4 else 3, f"{k}(x {'+' if a >= 0 else '-'} {abs(a)}) = {c} 일 때 x는?", x, ["괄호 앞의 수를 안의 두 항에 모두 곱해요", "그다음 이항해요"],
        [f"{k}x {'+' if k * a >= 0 else '-'} {abs(k * a)} = {c}", f"{k}x = {c - k * a}", f"x = {x}"])
for i, (a, b) in enumerate([(2, 1), (-3, 4), (1, -5), (4, 0)]):
    add(U2, "기울기", 1, f"y = {a}x {'+' if b >= 0 else '-'} {abs(b)} 의 기울기는?", a, ["x 앞의 수가 기울기예요"], [f"y = ax + b 에서 a = {a}"])
for (x1, y1, x2, y2) in [(1, 3, 3, 7), (0, 5, 2, 1), (-1, 2, 3, 10)]:
    m = (y2 - y1) // (x2 - x1)
    add(U2, "기울기", 2, f"두 점 ({x1}, {y1}), ({x2}, {y2})를 지나는 직선의 기울기는?", m, ["y의 증가량 ÷ x의 증가량"], [f"({y2} - {y1}) ÷ ({x2} - {x1})", f"= {m}"])
for i, (a, b) in enumerate([(2, 3), (-1, -4), (5, 0)]):
    add(U2, "y절편", 1, f"y = {a}x {'+' if b >= 0 else '-'} {abs(b)} 의 y절편은?", b, ["x = 0 일 때 y의 값이에요"], [f"x = 0 을 넣으면 y = {b}"])
for (m, x, y) in [(3, 2, 5), (-2, 1, 4), (4, -1, -6)]:
    b = y - m * x
    add(U2, "y절편", 3, f"기울기가 {m}이고 점 ({x}, {y})를 지나는 직선의 y절편은?", b, ["y = mx + b 에 점을 넣어요"], [f"{y} = {m} × ({x}) + b", f"b = {b}"])
for (a, b, x) in [(2, 1, 3), (-3, 4, 2), (1, -2, -1), (4, -1, 2)]:
    add(U2, "그래프 읽기", 2, f"y = {a}x {'+' if b >= 0 else '-'} {abs(b)} 의 그래프에서 x = {x} 일 때 y는?", a * x + b, ["x에 값을 넣어 계산해요"], [f"y = {a} × ({x}) {'+' if b >= 0 else '-'} {abs(b)}", f"y = {a * x + b}"])

csv = "단원,개념,난이도,문제,정답,보기,힌트1,힌트2,힌트3,해설\n" + "\n".join(rows)
must(learn("import", text=csv, dryRun=False), f"문제 {len(rows)}개")

# ── 반·학생 ─────────────────────────
A = ["민지", "준호", "서연", "도윤", "하은", "지후"]
B = ["수아", "예준", "지아", "시우", "유나"]
roster = "\n".join([f"{n}, 중2 A반" for n in A] + [f"{n}, 중2 B반" for n in B])
students = must(learn("students.add", text=roster, classId=None), "학생 11명")["students"]
by_name = {s["name"]: s for s in students}
outline = must(learn("outline"), "단원 읽기")
concepts = {c["name"]: c["id"] for u in outline["units"] for c in u["concepts"]}
class_a = students[0]["classId"]
bank = {name: list(reversed(must(learn("problems", concept=cid), f"{name} 문제")["problems"])) for name, cid in concepts.items()}

# 학생 실력(개념별 기본 정답 확률)과 회차마다 오르는 정도
SKILL = {
    "민지": (0.55, {"이항": -0.2, "괄호 풀기": -0.1}, 0.08), "준호": (0.65, {"계수": -0.15}, 0.05), "서연": (0.88, {}, 0.03),
    "도윤": (0.58, {"계수": -0.2, "이항": -0.1}, 0.02), "하은": (0.55, {"기울기": -0.1}, 0.07), "지후": (0.5, {"이항": -0.1}, 0.04),
    "수아": (0.7, {}, 0.04), "예준": (0.45, {"y절편": -0.15}, 0.06), "지아": (0.8, {}, 0.02), "시우": (0.5, {}, 0.05), "유나": (0.65, {"기울기": -0.1}, 0.03),
}
SESSIONS = [("11/1 진단평가", ["이항", "계수", "괄호 풀기"]), ("11/5 숙제", ["이항", "계수", "괄호 풀기"]),
            ("11/8 단원평가", ["이항", "계수", "괄호 풀기", "기울기", "y절편"]), ("11/12 숙제", ["이항", "계수", "괄호 풀기", "기울기", "y절편", "그래프 읽기"])]
for index, (session, names) in enumerate(SESSIONS):
    marks = []
    for s in students:
        base, adjust, rise = SKILL[s["name"]]
        for name in names:
            for p in rng.sample(bank[name], 3):
                chance = max(0.05, min(0.97, base + adjust.get(name, 0) + rise * index - 0.08 * (p["level"] - 2)))
                correct = rng.random() < chance
                marks.append({"student": s["id"], "problem": p["id"], "correct": correct, "hint": rng.choice([0, 0, 0, 1, 2]) if correct else 0})
    must(learn("grade.save", session=session, marks=marks), f"채점 {session}")

# ── 시험지 ─────────────────────────
mine = must(learn("sheet.make", mode="each", classId=class_a, title="11/15 맞춤 숙제", count=10), "A반 학생별 맞춤 숙제")["sheets"]
common = must(learn("sheet.make", mode="common", classId=class_a, title="11/16 공통 숙제", count=8), "A반 공통 숙제")["sheets"][0]
learn("sheet.make", mode="each", classId=students[-1]["classId"], title="11/15 맞춤 숙제", count=10)

# ── 학생이 앱에서 풀고 질문 ─────────────────────────
keys = {}
for name in A:
    keys[name] = must(student("login", code=by_name[name]["code"]), f"{name} 입장")["key"]

QUESTIONS = {
    "이항": ["왜 옮기면 부호가 바뀌어요?", "양변에서 같은 수를 빼는 거랑 같은 건가요?", "숫자를 넘긴다는 게 정확히 무슨 뜻이에요?", "넘긴 수는 왜 반대 부호가 돼요?"],
    "계수": ["음수로 나누면 왜 부호가 바뀌어요?", "나누기 대신 곱하기로 풀어도 돼요?", "답이 분수로 나오면 어떻게 써요?"],
    "괄호 풀기": ["괄호 앞이 음수면 다 바뀌어요?", "괄호 먼저 안 풀고 나눠도 돼요?", "분배법칙을 언제 써요?"],
    "기울기": ["기울기가 음수면 그래프가 어떻게 돼요?", "x 증가량이 0이면요?", "순서를 바꿔서 빼도 돼요?"],
    "y절편": ["y절편이랑 x절편이 헷갈려요", "b가 0이면 원점을 지나요?", "점을 넣을 때 순서가 있어요?"],
    "그래프 읽기": ["음수를 넣을 때 괄호를 꼭 해야 해요?", "그래프에서 바로 읽는 방법은요?", "표로 그려도 돼요?"],
}
cname = {cid: name for name, cid in concepts.items()}

items = must(student("sheet", key=keys["민지"], id=common["id"]), "공통 숙제 열기")["items"]
targets = items[:3]
askers = [["민지", "도윤", "지후", "하은"], ["준호", "하은"], ["서연", "지후"]]
for item, people in zip(targets, askers):
    concept = cname.get(next(i["concept"] for i in common["items"] if i["problem"] == item["problem"]), "이항")
    for j, name in enumerate(people):
        k = keys[name]
        student("hint", key=k, sheet=common["id"], problem=item["problem"])
        student("answer", key=k, sheet=common["id"], problem=item["problem"], given="0", ms=60000)
        student("answer", key=k, sheet=common["id"], problem=item["problem"], given="1", ms=90000)
        text = QUESTIONS[concept][j % len(QUESTIONS[concept])]
        must(student("ask", key=k, sheet=common["id"], problem=item["problem"], step=0 if j % 2 == 0 else None, text=text), f"{name} 질문")

board = must(learn("asks", classId=class_a), "질문 모음")
groups = {g["problem"]: g for g in board["groups"]}
g2, g3 = groups[targets[1]["problem"]], groups[targets[2]["problem"]]
must(learn("asks.settle", ids=[a["id"] for a in g3["asks"]], status="class", reply="11/14 수업 시작 10분에 칠판으로 다시 설명했어요. 노트 2쪽 확인!"), "수업에서 다룸")
must(learn("asks.settle", ids=[a["id"] for a in g2["asks"]], status="answered", reply="좋은 질문! 기울기가 음수면 오른쪽으로 갈수록 내려가요. 교재 48쪽 그림 참고."), "답장")

# 민지: 맞춤 숙제 일부를 힌트 쓰며 풀기
mj = next(s for s in mine if s["student"] == by_name["민지"]["id"])
mj_items = must(student("sheet", key=keys["민지"], id=mj["id"]), "민지 맞춤 숙제")["items"]
for i, item in enumerate(mj_items[:4]):
    if i % 2 == 0:
        student("hint", key=keys["민지"], sheet=mj["id"], problem=item["problem"])
    student("answer", key=keys["민지"], sheet=mj["id"], problem=item["problem"], given="999", ms=50000)

share = must(learn("share.make", student=by_name["민지"]["id"]), "민지 학부모 링크")["share"]

print(json.dumps({
    "base": BASE, "tenant": TENANT, "teacher": USER, "password": PASSWORD,
    "students": {s["name"]: {"id": s["id"], "code": s["code"]} for s in students},
    "classA": class_a, "mySheet": mj["id"], "commonSheet": common["id"], "share": share["key"],
    "askProblem": targets[0]["problem"],
}, ensure_ascii=False, indent=2))
