"""
아이디어·사람 찾기(`ideas` 모듈) 확인용 가상 데이터 — **로컬 서버 전용**.

  1) 로컬 프로덕션 서버:
       npm run build
       AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> npx next start -p 3470
  2) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/ideas-demo-seed.py > /tmp/ideas-demo.json

만드는 것 — 가게 `ideas-demo` "같이창업"(공동창업 프로젝트 템플릿)
- 학생 8명, 기술 프로필(기계설계·모터제어·react·디자인·영상편집 등)
- 아이디어 글 2개, 사람 찾기 글 2개(태그 맞는 사람에게 알림, 가능해요 응답), 반응
- 사람 찾기 글에서 시작한 프로젝트 카드 1개(일부 자리 참)
- 보는 회원(`id_m01`)은 사람 찾기 글을 쓴 사람

다시 돌리면 글이 또 생긴다(처음부터는 서버를 새로 띄움 — 메모리 저장).
출력(JSON): base, tenant, member, password
"""
import hashlib, hmac, json, os, sys, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

T = "ideas-demo"
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"ideas-demo", hashlib.sha256).hexdigest()[:14]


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


def account(username, nickname):
    s, r = call("/api/account/password/signup", {"username": username, "password": PASSWORD})
    if s != 200:
        r = must(call("/api/account/password/login", {"username": username, "password": PASSWORD}), f"{username} 로그인")
    token = r["token"]
    call("/api/account/profile", {"nickname": nickname, "bio": ""}, token=token)
    return token


def ideas(action, token, **body):
    return must(call("/api/ideas", {"action": action, **body}, token=token), action)


PEOPLE = [
    ("id_m01", "박서준 · 체육교육", ["코칭", "기획"], False),
    ("id_m02", "이도윤 · 기계공학", ["기계설계", "cad", "3d프린팅"], True),
    ("id_m03", "최하린 · 전자공학", ["모터제어", "아두이노", "회로"], True),
    ("id_m04", "정우진 · 컴퓨터공학", ["react", "백엔드", "앱개발"], False),
    ("id_m05", "한소율 · 시각디자인", ["디자인", "ui", "브랜딩"], True),
    ("id_m06", "윤지호 · 미디어", ["영상편집", "숏폼"], False),
    ("id_m07", "강민서 · 경영", ["마케팅", "기획"], False),
    ("id_m08", "오세린 · 산업디자인", ["제품디자인", "cad"], False),
]

owner = account("id_owner", "같이창업 운영")
owner_id = must(call("/api/account/me", None, token=owner), "내 계정")["account"]["id"]
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "venture", "brand": {"name": "같이창업", "description": "우리가 필요한 건, 우리가 만든다"}, "owners": [owner_id]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "owners": [owner_id]}, ops=True), "가게 고치기")

tok = {}
for username, nick, tags, open_ in PEOPLE:
    tok[username] = account(username, nick)
    ideas("skill.save", tok[username], tags=tags, open=open_, notify=True)

ideas("post", tok["id_m04"], kind="idea", text="PPT 대신 블록으로 슬라이드를 짜는 디자인 툴 만들 수 있지 않나? 팀플 발표 자료 만들 때마다 정렬 맞추느라 시간 다 감", tags=["디자인", "react"])
ideas("post", tok["id_m07"], kind="idea", text="시험 기간에만 여는 학교 앞 야간 스터디카페. 선구매 이용권으로 시작하면 될 듯", tags=["공간"])
mech = ideas("post", tok["id_m01"], kind="call", text="야구 연습 기계(피칭 머신) 구동부 설계 가능한 분? 동아리 연습용으로 싸게 만들고 싶어요", tags=["기계설계", "모터제어"])["post"]
ideas("post", tok["id_m06"], kind="call", text="신메뉴 숏폼 같이 찍을 디자인·영상 하는 분 있나요", tags=["영상편집", "디자인"])

ideas("comment", tok["id_m02"], id=mech["id"], text="졸업작품으로 회전 발사 장치 해봤어요. 바퀴 두 개 방식이면 부품비 20만 원 안쪽", can=True)
ideas("comment", tok["id_m03"], id=mech["id"], text="속도 조절 회로 맡을게요. 아두이노로 시제품 가능", can=True)
ideas("comment", tok["id_m07"], id=mech["id"], text="동아리 연합에 선주문 받아볼까요?", can=False)

posts = ideas("home", tok["id_m01"])["posts"]
for username, kinds in [("id_m02", ["want"]), ("id_m03", ["want", "can"]), ("id_m05", ["want"]), ("id_m06", ["have"]), ("id_m08", ["want", "can"])]:
    for p in posts:
        for k in kinds:
            call("/api/ideas", {"action": "react", "id": p["id"], "react": k}, token=tok[username])

card = ideas("card.start", tok["id_m01"], postId=mech["id"], title="동아리용 저가 피칭 머신", problem="동아리 연습용 피칭 머신은 수백만 원. 바퀴 두 개 방식으로 부품비 20만 원대 시제품.", roles=[{"name": "기획", "need": 1}, {"name": "기계설계", "need": 1}, {"name": "모터제어", "need": 1}, {"name": "외관 디자인", "need": 1}], joinAs=0)["card"]
ideas("card.join", tok["id_m02"], id=card["id"], roleId=card["roles"][1]["id"])
ideas("card.join", tok["id_m03"], id=card["id"], roleId=card["roles"][2]["id"])

print(json.dumps({"base": BASE, "tenant": T, "member": "id_m01", "password": PASSWORD}, ensure_ascii=False))
