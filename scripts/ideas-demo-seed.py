"""
아이디어·사람 찾기(`ideas` 모듈) 확인용 가상 데이터 — **로컬 서버 전용**.

  1) 로컬 프로덕션 서버:
       npm run build
       AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> npx next start -p 3470
  2) 이 파일: BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/ideas-demo-seed.py > /tmp/ideas-demo.json
     구조도 캡처용: TENANT=main을 붙이면 기본 가게(mole 그대로, 데모 띠 없음)에 넣는다 →
       python3 scripts/structure-shots.py http://localhost:3470 main id_m01 <출력 password>

만드는 것 — 가게 `ideas-demo` "mole"(공동창업 프로젝트 템플릿)
- 학생 8명, 기술 프로필(기계설계·모터제어·react·디자인·영상편집 등)
- 아이디어 글 2개, 사람 찾기 글 2개(태그 맞는 사람에게 알림, 가능해요 응답), 반응
- 사람 찾기 글에서 시작한 프로젝트 카드 1개(일부 자리 참)
- mole 자신을 고치는 프로젝트 카드(구조도 = 이 서비스, 블록 몇 개 맡음)
- 카드 8개를 웹에 공개하고 카드 모양(아이콘·대표 이미지·통째 카드, scripts/ideas_demo_art.py 그림)을 입힘
- 보는 회원(`id_m01`)은 사람 찾기 글을 쓴 사람

다시 돌리면 글이 또 생긴다(처음부터는 서버를 새로 띄움 — 메모리 저장).
출력(JSON): base, tenant, member, password
"""
import hashlib, hmac, json, os, sys, urllib.error, urllib.request, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ideas_demo_art  # noqa: E402

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")

# TENANT=main: 따로 가게를 만들지 않고 기본 가게(mole 그대로 — 데모 띠 없음)에 넣는다. 구조도 캡처(scripts/structure-shots.py)용.
T = os.environ.get("TENANT", "ideas-demo")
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

owner = account("id_owner", "mole 운영")
owner_id = must(call("/api/account/me", None, token=owner), "내 계정")["account"]["id"]
s, _ = (200, {}) if T == "main" else call("/api/ops", {"action": "create", "id": T, "template": "venture", "brand": {"name": "mole", "description": "대학생 프로젝트 둘러보기", "headline": ["mole"], "colors": {"night": "#000000", "surface": "#111111", "line": "#2b2b2b", "ink": "#ededed", "muted": "#8c8c8c", "marigold": "#ffffff", "rose": "#ff8a9a"}, "themeColor": "#000000"}, "owners": [owner_id]}, ops=True)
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

ideas("card.join", tok["id_m08"], id=card["id"], roleId=card["roles"][3]["id"])

# 프로젝트 방: 대화·할 일·결정·링크·GitHub·웹훅(서명해서 PR 열림·미리보기·합쳐짐)
cid = card["id"]
for who, text in [("id_m01", "자리 다 찼어요! 이번 주 목요일 7시 공학관 3층에서 첫 회의 어때요?"), ("id_m02", "좋아요. 바퀴 지름 후보 세 개 들고 갈게요"), ("id_m03", "모터 드라이버 두 종류 가격 비교해 둘게요"), ("id_m08", "외관 스케치 초안 Figma에 올렸어요")]:
    ideas("room.say", tok[who], id=cid, text=text)
roles = {r["name"]: r["id"] for r in card["roles"]}
ids = {}
for who, title, area in [("id_m02", "Wheel mount 설계(CAD)", "기계설계"), ("id_m03", "Speed control 회로", "모터제어"), ("id_m08", "외관 커버 스케치 3안", "외관 디자인"), ("id_m01", "동아리 연합 선주문 설문", "기획")]:
    ideas("room.task.add", tok[who], id=cid, title=title, area=roles[area], assignee=must(call("/api/account/me", None, token=tok[who]), "me")["account"]["id"])
room = ideas("room.get", tok["id_m01"], id=cid)
tasks = room["room"]["tasks"]
ideas("room.task.update", tok["id_m01"], id=cid, taskId=tasks[3]["id"], status="done")
ideas("room.task.update", tok["id_m08"], id=cid, taskId=tasks[2]["id"], status="doing")
ideas("room.decide", tok["id_m01"], id=cid, text="바퀴 두 개 방식으로 간다 · 부품비 상한 25만 원")
ideas("room.decide", tok["id_m02"], id=cid, text="시제품은 학교 메이커스페이스 3D 프린터로")
ideas("room.link.add", tok["id_m08"], id=cid, label="Figma", url="https://www.figma.com/file/pitching-machine")
ideas("room.link.add", tok["id_m02"], id=cid, label="부품 목록", url="https://docs.google.com/spreadsheets/d/parts")
ideas("room.repo", tok["id_m03"], id=cid, repo="gachi-lab/pitching-machine")
for who, login in [("id_m01", "seojun-p"), ("id_m02", "doyun-mech"), ("id_m03", "harin-ee"), ("id_m08", "serin-id")]:
    ideas("room.github", tok[who], id=cid, login=login)
ideas("room.paths", tok["id_m03"], id=cid, roleId=roles["모터제어"], paths="firmware/\nhardware/pcb/")
ideas("room.paths", tok["id_m02"], id=cid, roleId=roles["기계설계"], paths="hardware/cad/")
ideas("room.paths", tok["id_m08"], id=cid, roleId=roles["외관 디자인"], paths="hardware/cover/\ndocs/brand/")

room = ideas("room.get", tok["id_m01"], id=cid)
secret, hook = room["room"]["secret"], room["room"]["webhookUrl"]
speed = room["room"]["tasks"][1]
def webhook(event, body):
    raw = json.dumps(body).encode()
    sig = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    req = urllib.request.Request(hook, data=raw, method="POST", headers={"Content-Type": "application/json", "X-GitHub-Event": event, "X-Hub-Signature-256": sig})
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.loads(res.read())
pr = lambda action, merged=False: {"action": action, "repository": {"full_name": "gachi-lab/pitching-machine"}, "pull_request": {"number": 3, "title": "PWM 속도 제어 펌웨어", "html_url": "https://github.com/gachi-lab/pitching-machine/pull/3", "merged": merged, "user": {"login": "harin-ee"}, "head": {"ref": speed["branch"]}}}
assert webhook("pull_request", pr("opened"))["applied"]
assert webhook("deployment_status", {"repository": {"full_name": "gachi-lab/pitching-machine"}, "deployment_status": {"state": "success", "environment_url": "https://pitching-machine-pr3.vercel.app"}, "deployment": {"ref": speed["branch"]}})["applied"]
wheel = room["room"]["tasks"][0]
pr2 = {"action": "closed", "repository": {"full_name": "gachi-lab/pitching-machine"}, "pull_request": {"number": 2, "title": "바퀴 마운트 CAD v1", "html_url": "https://github.com/gachi-lab/pitching-machine/pull/2", "merged": True, "user": {"login": "doyun-mech"}, "head": {"ref": wheel["branch"]}}}
assert webhook("pull_request", pr2)["applied"]
for who in ["id_m04", "id_m05", "id_m06", "id_m07"]:
    ideas("wait", tok[who], id=cid)

# mole 자신을 고치는 프로젝트 — 구조도는 이 서비스의 public/structure.json(npm run structure)
own = ideas("card.start", tok["id_m04"], title="mole 만들기", problem="학생 프로젝트 팀원 모으기와 피드백 받기", roles=[{"name": "기획", "need": 1}, {"name": "개발", "need": 2}, {"name": "디자인", "need": 1}], joinAs=1)["card"]
ideas("card.join", tok["id_m03"], id=own["id"], roleId=own["roles"][1]["id"])
ideas("card.join", tok["id_m05"], id=own["id"], roleId=own["roles"][2]["id"])
ideas("card.join", tok["id_m07"], id=own["id"], roleId=own["roles"][0]["id"])
oid = own["id"]
ideas("room.structure.url", tok["id_m04"], id=oid, url="self")
ideas("room.owner", tok["id_m04"], id=oid, nodeId="ideas", on=True)
ideas("room.owner", tok["id_m03"], id=oid, nodeId="ideas.card.start", on=True)
ideas("room.owner", tok["id_m05"], id=oid, nodeId="club", on=True)
ideas("room.owner", tok["id_m05"], id=oid, nodeId="screen.club", on=True)
ideas("room.owner", tok["id_m03"], id=oid, nodeId="screen.ideas", on=True)
ideas("room.demo", tok["id_m04"], id=oid, url="self")

# 웹 둘러보기(/w)에 공개 — 카드 만든 사람이 켠다.
campus = ideas("card.start", tok["id_m02"], title="우리 학교 커뮤니티 앱", problem="학과 공지·시간표 공유·빈 강의실 찾기를 한 앱에서. 학교 메일로 인증한 학생만.", roles=[{"name": "기획", "need": 1}, {"name": "개발", "need": 2}, {"name": "디자인", "need": 1}], joinAs=0)["card"]
# 카드 더 — 웹 둘러보기 격자를 채우는 가상 프로젝트들(모양까지)
more = [
    ("id_m05", "시험 기간 야간 스터디카페", "시험 기간에만 여는 학교 앞 야간 스터디카페. 선구매 이용권으로 시작.", [("기획", 1), ("공간 운영", 1), ("홍보", 1)], 0),
    ("id_m06", "전공책 바꿔 쓰기", "학기 끝나면 버려지는 전공책을 다음 학기 수강생에게.", [("개발", 1), ("디자인", 1)], 1),
    ("id_m07", "캠퍼스 플리마켓", "학생이 만든 물건을 한자리에서 파는 장터. 판매자 모집 중.", [("기획", 1), ("판매자", 2)], 0),
    ("id_m08", "팀플 일정 맞추기", "조원 빈 시간을 한 번에 겹쳐 보고 회의 시간 정하기.", [("기획", 1), ("개발", 2)], 0),
    ("id_m03", "오늘 학식", "학식 메뉴와 붐비는 시간을 알려 주는 앱.", [("개발", 1), ("디자인", 1)], 0),
]
made = {}
for who, title, problem, roles, join_as in more:
    made[title] = (who, ideas("card.start", tok[who], title=title, problem=problem, roles=[{"name": n, "need": k} for n, k in roles], joinAs=join_as)["card"]["id"])

# (만든 사람, 카드, 모양 종류, 그림 키, 한 줄, 분류)
looks = [
    ("id_m02", campus["id"], "icon", "school", "학과 공지·시간표·빈 강의실을 한 앱에서", "app"),
    ("id_m01", cid, "image", "pitch", "바퀴 두 개 방식, 부품비 20만 원대 시제품", "thing"),
    ("id_m04", oid, "icon", "mole", "팀원 모으기와 피드백을 한곳에서", "app"),
    (*made["시험 기간 야간 스터디카페"], "image", "cafe", "시험 기간에만 여는 학교 앞 스터디카페", "place"),
    (*made["전공책 바꿔 쓰기"], "icon", "book", "학기 끝난 전공책을 다음 수강생에게", "thing"),
    (*made["캠퍼스 플리마켓"], "card", "flea", "학생이 만든 물건을 한자리에서 팔아요", "event"),
    (*made["팀플 일정 맞추기"], "icon", "schedule", "조원 빈 시간을 한 번에 겹쳐 보기", "app"),
    (*made["오늘 학식"], "icon", "meal", "학식 메뉴와 붐비는 시간을 알려 줘요", "app"),
]
pictures = ideas_demo_art.png_data_urls([key for _, _, _, key, _, _ in looks])
for who, card_id, kind, key, line, category in looks:
    ideas("card.look", tok[who], id=card_id, kind=kind, line=line, category=category, image=pictures[key])
    ideas("room.web", tok[who], id=card_id, on=True)
for who in ("id_m05", "id_m06", "id_m07"):
    ideas("wait", tok[who], id=campus["id"])
ideas("room.say", tok["id_m05"], id=oid, text="첫 화면 참여하기 버튼이 너무 커요. 카드 안으로 줄일게요.", ref={"kind": "screen", "id": "screen.club", "label": "홈"})
ideas("room.say", tok["id_m03"], id=oid, text="프로젝트 만들 때 역할 자리를 4개까지만 받는 게 어때요?", ref={"kind": "action", "id": "ideas.card.start", "label": "프로젝트 만들어볼게요"})

# 요청 — 누구나 남기고 공감. 써 본 사람(tried)의 공감은 2로 센다. 비슷한 것은 대표 밑으로 묶는다.
for who in ("id_m01", "id_m02", "id_m06", "id_m08"):
    ideas("tried", tok[who], id=oid)
req = lambda who, text, kind="change", ref=None: ideas("req.add", tok[who], id=oid, text=text, kind=kind, **({"ref": ref} if ref else {}))["requests"]
find = lambda rs, text: next(r for r in rs if r["text"] == text)
req("id_m01", "프로젝트 카드에서 바로 데모를 열 수 있으면 좋겠어요", ref={"kind": "screen", "id": "ideas", "label": "아이디어"})
req("id_m06", "목록에서 데모 있는 프로젝트만 보고 싶어요")
rs = req("id_m08", "카드 눌러야 데모가 보여서 불편해요")
req("id_m02", "사진 올릴 때 앱이 멈춰요", kind="bug", ref={"kind": "action", "id": "ideas.card.look", "label": "카드 꾸미기"})
rs = req("id_m06", "역할 자리 이름을 나중에 바꿀 수 있게 해 주세요", ref={"kind": "action", "id": "ideas.card.start", "label": "프로젝트 만들어볼게요"})
rs = req("id_m02", "다크 모드 말고 밝은 화면도 있었으면")
top = find(rs, "프로젝트 카드에서 바로 데모를 열 수 있으면 좋겠어요")
ideas("req.merge", tok["id_m04"], id=oid, reqId=find(rs, "카드 눌러야 데모가 보여서 불편해요")["id"], into=top["id"])
ideas("req.merge", tok["id_m04"], id=oid, reqId=find(rs, "목록에서 데모 있는 프로젝트만 보고 싶어요")["id"], into=top["id"])
for who in ("id_m02", "id_m06", "id_m07", "id_m03"):
    ideas("req.like", tok[who], id=oid, reqId=top["id"])
role = find(rs, "역할 자리 이름을 나중에 바꿀 수 있게 해 주세요")
for who in ("id_m01", "id_m05"):
    ideas("req.like", tok[who], id=oid, reqId=role["id"])
ideas("req.like", tok["id_m07"], id=oid, reqId=find(rs, "다크 모드 말고 밝은 화면도 있었으면")["id"])
ideas("req.take", tok["id_m03"], id=oid, reqId=role["id"])

# 공개회의실 — 멤버가 열고, 누구나 채팅·건의. 진행자가 데모를 띄우고 글을 요청으로.
ideas("meet.open", tok["id_m04"], id=oid, title="이번 주 요청 정리", streamUrl="")
ideas("meet.demo", tok["id_m04"], id=oid, url="self")
talk = [
    ("id_m04", "chat", "이번 주는 카드에서 바로 데모 여는 것부터 볼게요"),
    ("id_m01", "chat", "좋아요! 지금 띄운 데모로 눌러 볼게요"),
    ("id_m06", "suggest", "목록에 데모 있는 프로젝트 표시가 있으면 좋겠어요"),
    ("id_m08", "chat", "카드 열면 데모 버튼이 위에 있었으면"),
    ("id_m02", "suggest", "회의 끝나면 요약을 알림으로 받고 싶어요"),
    ("id_m03", "chat", "데모 버튼은 이번 주 안에 할 수 있어요"),
]
for who, kind, text in talk:
    ideas("meet.say", tok[who], id=oid, text=text, kind=kind)
    time.sleep(0.05)
msgs = ideas("meet.get", tok["id_m04"], id=oid, since=0)["messages"]
ideas("meet.request", tok["id_m04"], id=oid, msgId=next(m for m in msgs if m["text"].startswith("회의 끝나면"))["id"])

# 업데이트(결정) · 공개 채팅(사용자 화면 "채팅" 칸)
ideas("room.decide", tok["id_m04"], id=oid, text="둘러보기에서 분류 칩을 빼고 검색·정렬만 두기")
ideas("room.decide", tok["id_m04"], id=oid, text="프로젝트 화면은 업데이트 · 구조도 · 채팅 세 칸으로")
for who, kind, text, ref in [
    ("id_m01", "chat", "데모 써 봤는데 카드 넘기는 게 부드러워요", None),
    ("id_m06", "suggest", "프로젝트 아이콘을 누르면 바로 열리면 좋겠어요", None),
    ("id_m08", "chat", "구조도 보니까 어디를 고치면 되는지 감이 와요", None),
    ("id_m02", "suggest", "글쓰기 칸이 조금 작아요", {"kind": "screen", "id": "ideas", "label": "아이디어"}),
    ("id_m04", "chat", "좋아요, 이번 주 후보에 넣어 볼게요", None),
]:
    ideas("chat.say", tok[who], id=oid, text=text, kind=kind, **({"ref": ref} if ref else {}))
    time.sleep(0.05)

# 후보 고르기 — 빌드 하나에 두 안을 넣고 주소(?v=a·?v=b)로 고르는 방식 + 지금 그대로.
ideas("round.open", tok["id_m03"], id=oid, title="데모 버튼 자리", task="카드에서 데모 열어 보기", days=7, keep=True,
      candidates=[{"label": "카드 위에 데모 버튼", "url": "self?v=a", "mine": True}, {"label": "목록에 데모 표시", "url": "self?v=b"}])
rnd = ideas("round.get", tok["id_m04"], id=oid)["round"]
for who, pick, why in [("id_m04", 0, "카드 열자마자 보여서 좋아요"), ("id_m05", 1, "목록에서 바로 골라져요"), ("id_m02", 0, "버튼이 눈에 잘 띄어요")]:
    if who == "id_m02":
        ideas("wait", tok[who], id=oid)  # 써보고 싶어요 = 테스터
    for c in rnd["candidates"]:
        for _ in range(3):
            ideas("round.try", tok[who], id=oid, cand=c["id"], ms=20000)
    canon = sorted(rnd["candidates"], key=lambda c: c["label"] != "카드 위에 데모 버튼")
    ideas("round.vote", tok[who], id=oid, cand=canon[pick]["id"], reason=why)

# 데모 가게로 표시(앱 위 "데모 · 가상 데이터" 띠). 가상 사용자(agents 모듈)는 플랫폼이 아니라 각 데모 앱 안에서 돈다 — scripts/agents-demo-seed.py.
if T != "main":
    must(call("/api/ops", {"action": "update", "id": T, "demo": True}, ops=True), "데모 가게")

print(json.dumps({"base": BASE, "tenant": T, "member": "id_m01", "visitor": "id_m05", "card": cid, "own": oid, "password": PASSWORD}, ensure_ascii=False))
