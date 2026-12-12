"""
공동창업 프로젝트(`venture` 모듈) 확인·장면용 가상 프로젝트 — **로컬 서버 전용**. 선구매(회원 결제 청구서) + 출자·실적·배당 기록.

  1) 가짜 포트원(결제됨 만들기): python3 scripts/fake-portone.py &        (127.0.0.1:3999)
  2) 로컬 프로덕션 서버:
       npm run build
       AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> PAY_KEYS_SECRET=<32자 이상 아무 값> \
         PAY_PORTONE_API_BASE=http://127.0.0.1:3999 npx next start -p 3470
  3) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/venture-demo-seed.py > /tmp/venture-demo.json

만드는 것 — 가게 `venture-demo` "후문 공유 스터디룸"(공동창업 프로젝트 템플릿)
- 관리자 1, 참여자 12명. 선구매 2종(10시간 이용권 3만 원·한 달 정기권 9만 원, 정기권은 20개 한정)
- 참여자 10명이 선구매하고 가짜 포트원으로 결제됨, 1명은 결제 전, 마감 뒤 성사
- 출자 기록 5명(지분 합 100%: 제안자 기여 15%·출자 85%), 3~8월 실적, 7월 배당 기록
- 보는 회원(`vt_m01`)은 선구매·결제 전 주문·출자·배당이 모두 있음

다시 돌리면 가게가 이미 있으면 이어서 씀(처음부터는 서버를 새로 띄움 — 메모리 저장).
출력(JSON): base, tenant, owner, member, password
"""
import hashlib, hmac, json, os, sys, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
FAKE_PG = os.environ.get("FAKE_PG", "http://127.0.0.1:3999")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

T = "venture-demo"
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"venture-demo", hashlib.sha256).hexdigest()[:14]


def log(text):
    print(text, file=sys.stderr)


def call(path, body=None, token=None, ops=False, base=BASE):
    headers = {"Content-Type": "application/json", "x-tenant": T}
    if token:
        headers["x-auth-token"] = token
    if ops:
        headers["x-ops-key"] = OPS_KEY
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(base + path, data=data, headers=headers, method="POST" if data else "GET")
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


def account(username, nickname):
    s, r = call("/api/account/password/signup", {"username": username, "password": PASSWORD})
    if s != 200:
        r = must(call("/api/account/password/login", {"username": username, "password": PASSWORD}), f"{username} 로그인")
    token = r["token"]
    call("/api/account/profile", {"nickname": nickname, "bio": ""}, token=token)
    return token


def venture(action, token, **body):
    return call("/api/venture", {"action": action, **body}, token=token)


def pay_order(token, reward_id, paid=True):
    """선구매 주문 → 결제 시작 → (가짜 포트원에서 결제됨) → 서버 확인."""
    order = must(venture("order", token, rewardId=reward_id), "주문")
    if not paid:
        return order
    start = must(call("/api/pay", {"action": "start", "id": order["invoiceId"]}, token=token), "결제 시작")
    must(call("/__pay", {"id": start["paymentId"], "amount": start["amount"]}, base=FAKE_PG), "가짜 결제")
    must(call("/api/pay", {"action": "confirm", "id": order["invoiceId"], "paymentId": start["paymentId"]}, token=token), "결제 확인")
    return order


# ── 가게 ─────────────────────────────────────────
owner = account("vt_owner", "김제안")
owner_id = must(call("/api/account/me", None, token=owner), "내 계정")["account"]["id"]
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "venture", "brand": {"name": "후문 공유 스터디룸", "description": "시험 기간 좌석을 우리가 만든다"}, "owners": [owner_id]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "owners": [owner_id]}, ops=True), "가게 고치기")
s, r = call("/api/ops", {"action": "payKeys.save", "id": T, "storeId": "store-demo-venture", "channelKey": "channel-key-demo-venture", "secret": "local-secret"}, ops=True)
if s != 200:
    log(f"가게 PG 키 저장 못 함({r}) — PAY_KEYS_SECRET 없이 띄웠으면 결제는 '결제 준비 중'")

# ── 프로젝트 · 선구매 ─────────────────────────────
must(venture("save", owner, title="후문 공유 스터디룸", summary="시험 기간마다 도서관 자리가 모자라다는 설문(312명)에서 시작한 학생 공동 소유 공부 공간.\n선구매한 이용권은 오픈 첫 달부터 쓸 수 있어요.", goal=600000, minPeople=10, deadline="20261231", capital=15000000), "기본 정보")
project = must(venture("admin", owner), "관리자 보기")["project"]
if not project["rewards"]:
    must(venture("reward.save", owner, reward={"name": "10시간 이용권", "price": 30000, "limit": 0, "note": "오픈 첫 달부터"}), "상품 1")
    must(venture("reward.save", owner, reward={"name": "한 달 정기권", "price": 90000, "limit": 20, "note": "전용 좌석"}), "상품 2")
    project = must(venture("admin", owner), "관리자 보기")["project"]
hours, monthly = project["rewards"][0]["id"], project["rewards"][1]["id"]
if project["status"] == "draft":
    must(venture("open", owner, open=True), "모집 열기")

NAMES = ["박서연", "이준호", "최민지", "정우진", "한지민", "오세훈", "윤하린", "장도윤", "임채원", "강시우", "신유나", "조현우"]
members = [account(f"vt_m{i + 1:02d}", name) for i, name in enumerate(NAMES)]
member_ids = [must(call("/api/account/me", None, token=t), "계정")["account"]["id"] for t in members]

state = must(venture("admin", owner), "관리자 보기")
if state["project"]["status"] == "open":
    if not any(o["status"] == "paid" for o in state["orders"]):
        for i, token in enumerate(members[:10]):
            pay_order(token, monthly if i % 3 == 0 else hours)
        pay_order(members[0], hours)
        pay_order(members[0], hours, paid=False)
        log("선구매 12건(결제됨 11 · 결제 전 1)")
    must(venture("close", owner, outcome="launch"), "성사로 마감")

# ── 출자 · 실적 · 배당 ───────────────────────────
HOLDS = [("vt_owner", 0, 15, "제안자 기여"), ("vt_m01", 300000, 1.7, ""), ("vt_m02", 4500000, 25.5, ""), ("vt_m03", 6000000, 34, ""), ("vt_m04", 4200000, 23.8, "")]
for target, paid, pct, note in HOLDS:
    must(venture("hold.save", owner, target=target, paid=paid, sharePct=pct, note=note), f"출자 {target}")
PERF = [("202603", 4800000, 5000000, "오픈"), ("202604", 5300000, 5100000, ""), ("202605", 6100000, 5200000, "중간고사"), ("202606", 5600000, 5150000, ""), ("202607", 5900000, 5200000, ""), ("202608", 6400000, 5250000, "")]
for month, revenue, cost, note in PERF:
    must(venture("perf.save", owner, month=month, revenue=revenue, cost=cost, note=note), f"실적 {month}")
if not must(venture("admin", owner), "관리자 보기")["dividends"]:
    must(venture("dividend", owner, total=900000), "배당 기록")
log("출자 5명 · 실적 6달 · 배당 1번")

print(json.dumps({"base": BASE, "tenant": T, "owner": "vt_owner", "member": "vt_m01", "password": PASSWORD}, ensure_ascii=False))
