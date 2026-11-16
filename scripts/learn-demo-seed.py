"""
학원 학습 모듈 데모 가게를 가상 데이터로 채운다 — 판매 사이트 스크린샷·체험용.

  BASE=<주소> OPS_KEY=<운영자 키> python3 scripts/learn-demo-seed.py [가게 주소=demo-academy] > /tmp/learn-demo.json

넣는 것(모두 가상):
  - 가게 "샘플 수학학원"(학원 템플릿), 관리자 계정 demo_<4자>_teacher(비밀번호는 OPS_KEY에서 만듦, 끝에 찍음)
  - 문제 45개(고1 수학, 그래프 문제 포함): 1단원 이차방정식(풀이·판별식·근과 계수), 2단원 이차함수(꼭짓점·최대·최소·이차함수와 직선), 힌트·해설 단계
  - 반 2개·학생 11명, 지난 회차 4번 채점 기록(학생마다 실력·오름세 다르게)
  - 고1 A반: 학생마다 맞춤 숙제 + 반 공통 숙제, 학생 몇 명이 앱에서 풀고 공통 숙제 문제에 질문
  - 질문 셋 중 하나는 "수업에서 다룸", 하나는 답장, 하나는 처리 전
  - 민지 학부모 리포트 링크
  - 공지 2개(학생 첫 화면에 뜸)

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


# 공지 — 학생 첫 화면 아래에 뜬다
for text in ["11월 모의고사 대비 보충 수업: 토요일 오후 2시", "이번 주 숙제는 금요일 수업 전까지 앱에서 풀어 오세요"]:
    must(call("/api/club", {"action": "post", "text": text, "notice": True}, token=token, tenant=TENANT), "공지")


def student(action, **body):
    return call("/api/learn/student", {"action": action, **body}, tenant=TENANT)


# ── 문제 45개 ─────────────────────────
LEVEL = {1: "기본", 2: "중간", 3: "심화"}
rows = []


def add(unit, concept, level, text, answer, hints, steps, choices="", graph=""):
    q = lambda v: '"' + str(v).replace('"', '""') + '"'
    rows.append(",".join(map(q, [unit, concept, LEVEL[level], text, answer, choices, *(hints + ["", "", ""])[:3], "|".join(steps), graph])))


def span(b, c, lo, hi, a=1):
    """그래프 범위 줄: x는 lo-1~hi+1, y는 그 구간 값의 위아래 한 칸."""
    ys = [f(b, c, x / 4, a) for x in range(int(lo * 4), int(hi * 4) + 1)]
    return f"범위 x {lo - 1}~{hi + 1}, y {min(-1, int(min(ys)) - 1)}~{max(1, int(max(ys)) + 1)}"


U1, U2 = "1단원 이차방정식", "2단원 이차함수"


def poly(*cs, v="x"):
    """계수 → '2x² - 7x + 3' (가장 높은 차수부터)."""
    deg = len(cs) - 1
    out = ""
    for i, c in enumerate(cs):
        k = deg - i
        if c == 0:
            continue
        sign = "-" if c < 0 else "+"
        a = abs(c)
        body = (v + ("²" if k == 2 else "") if a == 1 else f"{a}{v}" + ("²" if k == 2 else "")) if k else str(a)
        out += (("-" if c < 0 else "") if not out else f" {sign} ") + body
    return out or "0"


def f(b, c, x, a=1):
    return a * x * x + b * x + c


# 이차방정식 풀이 — 인수분해되는 방정식
for p_, q_ in [(2, 3), (1, 5), (-2, 4)]:
    add(U1, "이차방정식 풀이", 1, f"{poly(1, -(p_ + q_), p_ * q_)} = 0 의 두 근 중 큰 근은?", max(p_, q_),
        [f"곱해서 {p_ * q_}, 더해서 {p_ + q_}가 되는 두 수를 찾아요"], [f"(x - {p_})(x - {q_}) = 0".replace("- -", "+ "), f"x = {p_} 또는 x = {q_}", f"큰 근은 {max(p_, q_)}"])
for (a, r, s) in [(2, 1, 3), (2, -1, 4), (3, 2, -5)]:
    # (a·x - r)(x - s) = a x² - (a s + r) x + r s
    add(U1, "이차방정식 풀이", 2, f"{poly(a, -(a * s + r), r * s)} = 0 의 정수인 근은?", s,
        ["인수분해해서 두 근을 구해요", "분수인 근은 빼요"], [f"({poly(a, -r)})({poly(1, -s)}) = 0", f"x = {r}/{a} 또는 x = {s}", f"정수인 근은 {s}"])
# 판별식
for b in [4, 6, -8]:
    k = b * b // 4
    add(U1, "판별식", 1, f"{poly(1, b, 0)} + k = 0 이 중근을 가질 때 k의 값은?", k, ["중근이면 판별식 D = 0"], [f"D = ({b})² - 4k = 0" if b < 0 else f"D = {b}² - 4k = 0", f"k = {k}"])
for b in [6, 5, -4]:
    k = (b * b - 1) // 4
    add(U1, "판별식", 2, f"{poly(1, b, 0)} + k = 0 이 서로 다른 두 실근을 가질 때 정수 k의 최댓값은?", k,
        ["서로 다른 두 실근이면 D > 0", "부등식을 k에 대해 풀어요"], [f"D = {b * b} - 4k > 0", f"k < {b * b}/4", f"정수 k의 최댓값은 {k}"])
for k, c in [(3, 6), (4, 12), (5, 20)]:
    add(U1, "판별식", 3, f"x² - 2kx + k + {c} = 0 이 중근을 가질 때 양수 k의 값은?", k,
        ["짝수 계수면 D/4를 써요", "k에 대한 이차방정식이 나와요"], [f"D/4 = k² - (k + {c}) = 0", f"(k - {k})(k + {k - 1}) = 0", f"양수 k = {k}"])
# 근과 계수의 관계
for b, c in [(-5, 6), (3, -10)]:
    add(U1, "근과 계수", 1, f"{poly(1, b, c)} = 0 의 두 근의 곱은?", c, ["두 근의 곱 = c/a"], [f"αβ = {c}/1 = {c}"])
for b, c in [(-3, -5), (4, 1), (-5, 2)]:
    s_, p_ = -b, c
    add(U1, "근과 계수", 2, f"{poly(1, b, c)} = 0 의 두 근을 α, β라 할 때 α² + β²의 값은?", s_ * s_ - 2 * p_,
        ["α + β와 αβ를 먼저 구해요", "α² + β² = (α + β)² - 2αβ"], [f"α + β = {s_}, αβ = {p_}", f"α² + β² = ({s_})² - 2 × ({p_})", f"= {s_ * s_ - 2 * p_}"])
for b, c in [(-2, -1), (-6, 4)]:
    s_, p_ = -b, c
    add(U1, "근과 계수", 3, f"{poly(1, b, c)} = 0 의 두 근을 α, β라 할 때 (α - β)²의 값은?", s_ * s_ - 4 * p_,
        ["(α - β)² = (α + β)² - 4αβ"], [f"α + β = {s_}, αβ = {p_}", f"(α - β)² = ({s_})² - 4 × ({p_})", f"= {s_ * s_ - 4 * p_}"])
add(U1, "근과 계수", 3, f"{poly(1, -6, 2)} = 0 의 두 근을 α, β라 할 때 1/α + 1/β의 값은?", 3,
    ["통분하면 (α + β)/αβ"], ["α + β = 6, αβ = 2", "1/α + 1/β = 6/2", "= 3"])
# 꼭짓점
for b, c in [(-6, 5), (4, 1)]:
    add(U2, "꼭짓점", 1, f"y = {poly(1, b, c)} 의 꼭짓점의 x좌표는?", -b // 2, ["y = (x - p)² + q 꼴로 바꿔요"], [f"x = -({b})/2 = {-b // 2}"])
for b, c in [(-6, 5), (4, 1), (-2, 7)]:
    v = -b // 2
    add(U2, "꼭짓점", 2, f"y = {poly(1, b, c)} 의 꼭짓점의 y좌표는?", f(b, c, v),
        ["완전제곱식으로 바꿔요", "꼭짓점의 x좌표를 넣어도 돼요"], [f"y = (x {'-' if v > 0 else '+'} {abs(v)})² {'-' if f(b, c, v) < 0 else '+'} {abs(f(b, c, v))}", f"꼭짓점의 y좌표 = {f(b, c, v)}"])
add(U2, "꼭짓점", 3, "y = x² - 2ax + a² + 2a - 3 의 꼭짓점이 직선 y = x 위에 있을 때 a의 값은?", 3,
    ["꼭짓점을 a로 나타내요", "그 점을 직선에 넣어요"], ["y = (x - a)² + 2a - 3", "꼭짓점 (a, 2a - 3)", "2a - 3 = a", "a = 3"])
add(U2, "꼭짓점", 3, "y = x² - 2ax + a² + 2a - 3 의 꼭짓점이 직선 y = -x + 3 위에 있을 때 a의 값은?", 2,
    ["꼭짓점을 a로 나타내요", "그 점을 직선에 넣어요"], ["꼭짓점 (a, 2a - 3)", "2a - 3 = -a + 3", "a = 2"])
# 최대·최소
add(U2, "최대·최소", 1, "그림은 y = -x² + 4x + 1 의 그래프이다. 최댓값은?", 5, ["위로 볼록이면 꼭짓점에서 최대"], ["y = -(x - 2)² + 5", "최댓값 5"],
    graph="범위 x -1~5, y -4~7\n곡선 y = -x² + 4x + 1 : \n점 P(2, 5)\n점선 P → x축\n눈금 없음")
add(U2, "최대·최소", 1, "y = x² - 6x + 10 의 최솟값은?", 1, ["아래로 볼록이면 꼭짓점에서 최소"], ["y = (x - 3)² + 1", "최솟값 1"])
for b, c, lo, hi, kind in [(-4, 1, -1, 4, "최댓값"), (-2, -3, 0, 3, "최솟값"), (2, 0, -3, 1, "최댓값")]:
    vals = [f(b, c, x) for x in range(lo, hi + 1)]
    ans = max(vals) if kind == "최댓값" else min(vals)
    add(U2, "최대·최소", 2, f"그림과 같이 {lo} ≤ x ≤ {hi} 에서 y = {poly(1, b, c)} 의 {kind}은?", ans,
        ["꼭짓점이 범위 안에 있는지 봐요", "양 끝값과 꼭짓점의 값을 비교해요"],
        [f"꼭짓점 x = {-b // 2}", f"f({lo}) = {f(b, c, lo)}, f({hi}) = {f(b, c, hi)}, f({-b // 2}) = {f(b, c, -b // 2)}", f"{kind} {ans}"],
        graph=f"{span(b, c, lo, hi)}\n점선 y = {poly(1, b, c)} : \n곡선 y = {poly(1, b, c)} [{lo}~{hi}] : \n점 ({lo}, {f(b, c, lo)}) ({hi}, {f(b, c, hi)})\n점선 x = {lo}\n점선 x = {hi}\n눈금 없음")
add(U2, "최대·최소", 3, "0 ≤ x ≤ 3 에서 y = x² - 2x + k 의 최댓값이 7일 때 최솟값은?", 3,
    ["꼭짓점에서 먼 끝에서 최대", "k를 먼저 구해요"], ["최대는 x = 3: 3 + k = 7", "k = 4", "최소는 x = 1: 1 - 2 + 4 = 3"])
# 이차함수와 직선
add(U2, "이차함수와 직선", 1, "그림과 같이 y = x² 의 그래프와 직선 y = x + 6 이 두 점 A, B에서 만난다. 점 B의 x좌표는?", 3, ["두 식을 같다고 놓아요"], ["x² - x - 6 = 0", "(x - 3)(x + 2) = 0", "B는 오른쪽 교점 → 3"],
    graph="범위 x -4~5, y -2~11\n곡선 y = x²\n직선 y = x + 6\n점 A(-2, 4) B(3, 9)\n눈금 없음")
add(U2, "이차함수와 직선", 1, "y = x² 의 그래프와 직선 y = 2x + 3 의 교점의 x좌표 중 작은 값은?", -1, ["두 식을 같다고 놓아요"], ["x² - 2x - 3 = 0", "(x - 3)(x + 1) = 0", "작은 값 -1"])
for b, c, m in [(2, 3, 2), (0, 1, 4), (-1, 5, 3)]:
    k = c - (b - m) ** 2 // 4
    tx = (m - b) / 2  # 접점 x
    lo, hi = int(tx) - 2, int(tx) + 2
    add(U2, "이차함수와 직선", 2, f"그림과 같이 y = {poly(1, b, c)} 의 그래프와 직선 y = {poly(m, 0)} + k 가 한 점에서 접할 때 k의 값은?", k,
        ["두 식을 같다고 놓은 이차방정식", "접하면 D = 0"], [f"{poly(1, b - m, c)} - k = 0", (f"D = {(b - m) ** 2} - 4({c} - k) = 0" if b != m else f"D = -4({c} - k) = 0"), f"k = {k}"],
        graph=f"{span(b, c, lo, hi)}\n곡선 y = {poly(1, b, c)}\n직선 y = {poly(m, k)} : y = {poly(m, 0)} + k\n점 T({tx:g}, {f(b, c, tx):g})\n눈금 없음")
add(U2, "이차함수와 직선", 3, "그림에서 색칠한 부분은 y = x² - 4x + 1 의 그래프와 직선 y = -x + 1 로 둘러싸여 있다. 두 교점 A, B의 x좌표의 합은?", 3,
    ["두 식을 같다고 놓아요", "근과 계수의 관계로 두 근의 합"], ["x² - 4x + 1 = -x + 1", "x² - 3x = 0", "두 근의 합 = 3"],
    graph="범위 x -1~5, y -4~4\n곡선 y = x² - 4x + 1\n직선 y = -x + 1 : \n점 A(0, 1) B(3, -2)\n색칠 0~3\n눈금 없음")
# 판별식 + 그래프: x축에 접함
add(U1, "판별식", 2, "그림과 같이 y = x² - 4x + k 의 그래프가 x축에 접할 때 k의 값은?", 4,
    ["x축에 접하면 y = 0 이 중근", "D/4 = 0"], ["x² - 4x + k = 0 이 중근", "D/4 = 4 - k = 0", "k = 4"],
    graph="범위 x -1~5, y -2~6\n곡선 y = x² - 4x + 4 : y = x² - 4x + k\n점 (2, 0)\n눈금 없음")
for b, m, n in [(-3, 1, -1), (2, -2, 0)]:
    # x² + (b - m)x + k - n = 0, D > 0 → k < n + (b - m)²/4
    q = (b - m) ** 2
    k = n + (q - 1) // 4
    add(U2, "이차함수와 직선", 3, f"y = {poly(1, b, 0)} + k 의 그래프와 직선 y = {poly(m, n)} 이 서로 다른 두 점에서 만날 때 정수 k의 최댓값은?", k,
        ["두 식을 같다고 놓아요", "서로 다른 두 점이면 D > 0"], [f"{poly(1, b - m, 0)} + k" + (f" {'+' if -n > 0 else '-'} {abs(n)}" if n else "") + " = 0", (f"D = {q} - 4(k {'+' if -n > 0 else '-'} {abs(n)}) > 0" if n else f"D = {q} - 4k > 0"), f"정수 k의 최댓값 {k}"])

csv = "단원,개념,난이도,문제,정답,보기,힌트1,힌트2,힌트3,해설,그래프\n" + "\n".join(rows)
must(learn("import", text=csv, dryRun=False), f"문제 {len(rows)}개")

# ── 반·학생 ─────────────────────────
A = ["민지", "준호", "서연", "도윤", "하은", "지후"]
B = ["수아", "예준", "지아", "시우", "유나"]
roster = "\n".join([f"{n}, 고1 A반" for n in A] + [f"{n}, 고1 B반" for n in B])
students = must(learn("students.add", text=roster, classId=None), "학생 11명")["students"]
by_name = {s["name"]: s for s in students}
outline = must(learn("outline"), "단원 읽기")
concepts = {c["name"]: c["id"] for u in outline["units"] for c in u["concepts"]}
class_a = students[0]["classId"]
bank = {name: list(reversed(must(learn("problems", concept=cid), f"{name} 문제")["problems"])) for name, cid in concepts.items()}

# 학생 실력(개념별 기본 정답 확률)과 회차마다 오르는 정도
SKILL = {
    "민지": (0.55, {"최대·최소": -0.25, "이차함수와 직선": -0.2}, 0.08), "준호": (0.65, {"최대·최소": -0.15}, 0.05), "서연": (0.88, {}, 0.03),
    "도윤": (0.58, {"근과 계수": -0.2, "판별식": -0.1}, 0.02), "하은": (0.55, {"이차함수와 직선": -0.1}, 0.07), "지후": (0.5, {"판별식": -0.1}, 0.04),
    "수아": (0.7, {}, 0.04), "예준": (0.45, {"꼭짓점": -0.15}, 0.06), "지아": (0.8, {}, 0.02), "시우": (0.5, {}, 0.05), "유나": (0.65, {"최대·최소": -0.1}, 0.03),
}
U1C, ALLC = ["이차방정식 풀이", "판별식", "근과 계수"], ["이차방정식 풀이", "판별식", "근과 계수", "꼭짓점", "최대·최소", "이차함수와 직선"]
SESSIONS = [("11/1 진단평가", U1C), ("11/5 숙제", U1C), ("11/8 단원평가", U1C + ["꼭짓점", "최대·최소"]), ("11/12 숙제", ALLC)]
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
    "이차방정식 풀이": ["인수분해가 안 보이면 근의 공식으로 풀어도 돼요?", "두 수를 빨리 찾는 방법이 있어요?", "분수 근은 왜 빼요?", "근이 하나만 나오면 어떻게 써요?"],
    "판별식": ["왜 b² - 4ac를 보면 근의 개수를 알아요?", "D/4는 언제 써요?", "중근이면 근이 하나인 거예요?", "D < 0이면 근이 아예 없어요?"],
    "근과 계수": ["α² + β² 공식이 왜 그렇게 돼요?", "근을 직접 구해서 풀어도 돼요?", "a가 1이 아니면 어떻게 돼요?"],
    "꼭짓점": ["완전제곱식 만드는 게 헷갈려요", "꼭짓점 x좌표를 공식으로 바로 구해도 돼요?", "a가 문자로 나오면 어떻게 해요?"],
    "최대·최소": ["꼭짓점이 범위 밖이면요?", "양 끝값만 비교하면 안 돼요?", "위로 볼록이랑 아래로 볼록 구분이 헷갈려요"],
    "이차함수와 직선": ["접한다는 게 D = 0이랑 같은 말이에요?", "교점의 개수는 어떻게 세요?", "직선 식을 어느 쪽으로 옮겨요?"],
}
cname = {cid: name for name, cid in concepts.items()}

items = must(student("sheet", key=keys["민지"], id=common["id"]), "공통 숙제 열기")["items"]
targets = items[:3]
askers = [["민지", "도윤", "지후", "하은"], ["준호", "하은"], ["서연", "지후"]]
for item, people in zip(targets, askers):
    concept = cname.get(next(i["concept"] for i in common["items"] if i["problem"] == item["problem"]), "판별식")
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
must(learn("asks.settle", ids=[a["id"] for a in g2["asks"]], status="answered", reply="좋은 질문! 내일 수업에서 그래프로 같이 볼게요. 교재 32쪽 참고."), "답장")

# 민지: 맞춤 숙제 일부를 힌트 쓰며 풀기
mj = next(s for s in mine if s["student"] == by_name["민지"]["id"])
mj_items = must(student("sheet", key=keys["민지"], id=mj["id"]), "민지 맞춤 숙제")["items"]
for i, item in enumerate(mj_items[:4]):
    if i % 2 == 0:
        student("hint", key=keys["민지"], sheet=mj["id"], problem=item["problem"])
    student("answer", key=keys["민지"], sheet=mj["id"], problem=item["problem"], given="999", ms=50000)

share = must(learn("share.make", student=by_name["민지"]["id"]), "민지 학부모 링크")["share"]

# ── 📘 교재 회독(가상 교재 — 실제 출판사 교재 아님) ─────────────────────────
PARTS = [("이차방정식 풀이", 1, 24), ("판별식", 25, 48), ("근과 계수", 49, 72), ("꼭짓점", 73, 96), ("최대·최소", 97, 120)]
CH = "①②③④⑤"
book_answers, part_ids = {}, {}
draft_parts = []
for i, (name, lo, hi) in enumerate(PARTS):
    pid = f"{i + 1:02d}aa{i + 1:02d}bb"[:8]
    part_ids[name] = pid
    draft_parts.append({"id": pid, "name": name, "from": lo, "to": hi, "concept": concepts[name]})
    if i < 4:  # 마지막 묶음은 정답표 없이(학생이 맞음·틀림)
        for n in range(lo, hi + 1):
            book_answers[f"{pid}:{n}"] = CH[rng.randrange(5)] if n % 3 else str(rng.randrange(-9, 20))
book = must(learn("book.save", book={"title": "고1 수학 유형 연습", "classIds": [class_a], "parts": draft_parts, "answers": book_answers}), "교재")["book"]

def wrong(a):
    return CH[(CH.index(a) + 1) % 5] if a in CH else str(int(a) + 1)

def solve_book(name, upto, round_chance=0.0):
    k = keys[name]
    base, adjust, rise = SKILL[name]
    for pname, lo, hi in PARTS:
        pid = part_ids[pname]
        for n in range(lo, min(hi, upto) + 1):
            item = f"{pid}:{n}"
            right = rng.random() < max(0.1, min(0.97, base + 0.1 + adjust.get(pname, 0) + round_chance))
            if item in book_answers:
                student("book.step", key=k, book=book["id"], op="mark", item=item, given=book_answers[item] if right else wrong(book_answers[item]))
            else:
                student("book.step", key=k, book=book["id"], op="mark", item=item, result="o" if right else "x")
            if right and rng.random() < 0.06:
                student("book.step", key=k, book=book["id"], op="star", item=item, on=True)

for name, upto in [("민지", 86), ("준호", 60), ("도윤", 40), ("하은", 72), ("지후", 30)]:
    solve_book(name, upto)
# 서연: 1회독 끝 → 2회독(다시 볼 것만) 절반
solve_book("서연", 120)
view = must(student("book.step", key=keys["서연"], book=book["id"], op="round"), "서연 2회독")["book"]
for item in view["targets"][: len(view["targets"]) // 2]:
    if item in book_answers:
        student("book.step", key=keys["서연"], book=book["id"], op="mark", item=item, given=book_answers[item])
    else:
        student("book.step", key=keys["서연"], book=book["id"], op="mark", item=item, result="o")

# 📷 사진 질문(가짜 AI가 켜져 있을 때만): FAKE_AI=http://127.0.0.1:3998 + 서버 ANTHROPIC_API_KEY=fake·ANTHROPIC_API_BASE
snaps = {}
if os.environ.get("FAKE_AI"):
    sys.path.insert(0, os.path.dirname(__file__))
    from importlib import import_module
    photos = import_module("learn-demo-photos").make_photos()
    def queue(read):
        req = urllib.request.Request(os.environ["FAKE_AI"] + "/__next", data=json.dumps({"reply": read}).encode(), headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req).read()
    def key_of(name):
        if name not in keys:
            keys[name] = must(student("login", code=by_name[name]["code"]), f"{name} 입장")["key"]
        return keys[name]
    AREA = {"readable": True, "text": "그림과 같이 이차함수 y = x² - 2x - 3 의 그래프가 x축과 만나는 두 점을 A, B, y축과 만나는 점을 C라 할 때, 삼각형 ABC의 넓이는?\n① 4  ② 5  ③ 6  ④ 7  ⑤ 8",
            "graph": "범위 x -3~5, y -5~4\n곡선 y = x² - 2x - 3 : \n점 A(-1, 0) B(3, 0) C(0, -3)\n다각형 A B C\n눈금 없음", "concept": "이차방정식 풀이", "level": 2,
            "hints": ["A, B는 y = 0 일 때의 x, C는 x = 0 일 때의 y예요", "x² - 2x - 3 = 0 을 인수분해해 보세요", "밑변 AB의 길이와 높이(C까지 거리)를 구해요"],
            "steps": ["x² - 2x - 3 = (x - 3)(x + 1) = 0 → A(-1, 0), B(3, 0)", "x = 0 → C(0, -3)", "넓이 = 1/2 × 4 × 3 = 6", "③"], "answer": "③"}
    ROOTS = {"readable": True, "text": "이차방정식 x² - 6x + k = 0 의 두 근의 차가 2일 때, 상수 k의 값을 구하시오.", "graph": "", "concept": "근과 계수", "level": 3,
             "hints": ["두 근을 α, β라 하고 α + β, αβ를 k로 나타내요", "(α - β)² = (α + β)² - 4αβ", "(α - β)² = 4 로 식을 세워요"],
             "steps": ["α + β = 6, αβ = k", "(α - β)² = 36 - 4k = 4", "k = 8"], "answer": "8"}
    queue(AREA)
    a1 = must(student("snap.add", key=key_of("민지"), image=photos["area"]), "민지 사진 질문")["snap"]
    student("snap.hint", key=key_of("민지"), id=a1["id"]); student("snap.hint", key=key_of("민지"), id=a1["id"])
    must(student("snap.ask", key=key_of("민지"), id=a1["id"], text="C가 왜 (0, -3)인지 모르겠어요. 높이가 3인 이유도요"), "민지 질문")
    queue(ROOTS)
    a2 = must(student("snap.add", key=key_of("준호"), image=photos["roots"]), "준호 사진 질문")["snap"]
    student("snap.hint", key=key_of("준호"), id=a2["id"])
    queue(dict(ROOTS, text="이차방정식 x² - 6x + k = 0 의 두 근의 차가 2일 때, 상수 k의 값을 구하시오."))
    a3 = must(student("snap.add", key=key_of("하은"), image=photos["roots"]), "하은 사진 질문")["snap"]
    must(student("snap.ask", key=key_of("하은"), id=a3["id"], text="근을 직접 구해서 풀어도 되나요?"), "하은 질문")
    must(learn("snaps.settle", id=a3["id"], status="answered", reply="돼요! 3 ± 1 로 두 근이 4, 2라서 k = 8. 다만 근과 계수로 풀면 더 빨라요."), "하은 답장")
    snaps = {"area": a1["id"], "roots": a2["id"]}

print(json.dumps({
    "base": BASE, "tenant": TENANT, "teacher": USER, "password": PASSWORD,
    "students": {s["name"]: {"id": s["id"], "code": s["code"]} for s in students},
    "classA": class_a, "mySheet": mj["id"], "commonSheet": common["id"], "share": share["key"],
    "askProblem": targets[0]["problem"], "snaps": snaps, "book": book["id"], "bookAnswers": book_answers,
}, ensure_ascii=False, indent=2))
