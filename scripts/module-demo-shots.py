"""
모듈 소개 이미지 — 판매 사이트(software-market) 첫 페이지 모듈 카드를 누르면 뜨는 화면(`img/mod/<모듈>.jpg`).

  1) 로컬 서버 + 가상 모임: scripts/module-demo-seed.py 머리 주석대로 → /tmp/module-demo.json
  2) 이 파일: python3 scripts/module-demo-shots.py   (playwright·크롬·PIL 필요, /tmp/module-shots/*.jpg)
  3) software-market img/mod/에 그대로 넣기

software-market docs/design.md 4번: 1장 = 기능 1개, 앱 공통 UI(제목·탭)는 잘라 내고, 업종 색 없는 가상 데이터.
여기서 찍는 것은 업종 색 없는 가상 모임으로 찍을 수 있는 모듈만 — 회원·가입, 공지·게시판, 단체 채팅, 모임·일정, 관리자 화면(사용량), 설치 링크.
나머지 모듈(예약·출석·결제·기록·대회·문제은행 등)은 업종 장면(img/<업종>/st-*.jpg)에서 잘라 쓴다.
"""
import io, json, os, urllib.request
from PIL import Image
from playwright.sync_api import sync_playwright

d = json.load(open("/tmp/module-demo.json"))
B, T, PW = d["base"], d["tenant"], d["password"]
OUT = os.environ.get("OUT", "/tmp/module-shots")
os.makedirs(OUT, exist_ok=True)


def token(username):
    req = urllib.request.Request(B + "/api/account/password/login", json.dumps({"username": username, "password": PW}).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())["token"]


def save(png, name, box):
    """화면 전체를 찍어 기능 영역(box, 기기 픽셀)만 잘라 JPG로."""
    Image.open(io.BytesIO(png)).convert("RGB").crop(box).save(f"{OUT}/{name}.jpg", quality=86)
    print(name)


with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

    def phone(username, path="/"):
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.goto(B + "/")
        pg.evaluate(f"localStorage.setItem('ec_auth_token', '{token(username)}')")
        pg.goto(f"{B}{path}?t={T}")
        pg.wait_for_selector("nav[aria-label='탭']")
        pg.wait_for_timeout(1200)
        return pg

    ow = phone(d["owner"]); save(ow.screenshot(), "members", (16, 352, 764, 862))          # 가입 신청 수락·거절
    me = phone(d["member"]); save(me.screenshot(), "community", (16, 404, 764, 784))       # 공지 하나
    nb = phone(d["newbie"])
    nb.locator("nav button[aria-label='일정']").click(); nb.wait_for_timeout(1200)
    save(nb.screenshot(), "events", (16, 228, 764, 884))                                   # 모임 카드 두 개
    o3 = phone(d["owner"])
    o3.locator("nav button[aria-label='일정']").click(); o3.wait_for_timeout(1200)
    o3.locator("ul li button").first.click(); o3.wait_for_selector("text=참가자"); o3.wait_for_timeout(1000)
    o3.locator("button:has-text('채팅')").click(); o3.wait_for_timeout(1800)
    save(o3.screenshot(), "chat", (0, 570, 780, 1080))                                     # 단체방 대화 셋

    # 관리자 화면은 좁은 화면에서 찍어 표 글자를 키운다
    ad = br.new_page(viewport={"width": 420, "height": 860}, device_scale_factor=2)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{token(d['owner'])}')")
    ad.goto(f"{B}/admin?t={T}"); ad.wait_for_timeout(2500)
    ad.locator("button:has-text('사용량')").first.click(); ad.wait_for_timeout(1500)
    card = ad.locator("section:has-text('사용량'), div:has(> h2:has-text('사용량'))").last
    box = card.bounding_box() if card.count() else None
    png = ad.screenshot()
    if box:
        save(png, "admin", (int(box["x"] * 2), int(box["y"] * 2), int((box["x"] + box["width"]) * 2), int((box["y"] + box["height"]) * 2)))
    else:
        Image.open(io.BytesIO(png)).save(f"{OUT}/admin-full.png"); print("admin: 표 영역을 못 찾음 — admin-full.png 보고 자르기")

    ins = br.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    ins.goto(f"{B}/install?t={T}"); ins.wait_for_timeout(2000)
    save(ins.screenshot(), "install", (60, 580, 720, 1160))                                 # 이름·아이콘 + 홈 화면에 추가
    br.close()
