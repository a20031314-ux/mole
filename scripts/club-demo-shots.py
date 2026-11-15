"""
동호회 장면 스크린샷 — 판매 사이트(software-market /demo/club)용.

  1) 로컬 서버 + 가상 동호회: scripts/club-demo-seed.py 머리 주석대로 → /tmp/club-demo.json
  2) 이 파일: python3 scripts/club-demo-shots.py   (playwright·크롬 필요, /tmp/club-shots/*.png)
  3) software-market img/club/*.jpg로 줄여 넣기(휴대폰 780, 관리자 화면은 여백 잘라 1440)

장면 이름(join-1 …)은 software-market demo/club.html의 GROUPS와 같다.
"""
import json, os, urllib.request
from playwright.sync_api import sync_playwright

d = json.load(open("/tmp/club-demo.json"))
B, T, PW = d["base"], d["tenant"], d["password"]
OUT = os.environ.get("OUT", "/tmp/club-shots")
os.makedirs(OUT, exist_ok=True)


def token(username):
    req = urllib.request.Request(B + "/api/account/password/login", json.dumps({"username": username, "password": PW}).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())["token"]


with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

    def shot(page, name):
        page.wait_for_timeout(600)
        page.screenshot(path=f"{OUT}/{name}.png")
        print(name)

    def phone(username, path="/"):
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page()
        pg.goto(B + "/")
        pg.evaluate(f"localStorage.setItem('ec_auth_token', '{token(username)}')")
        pg.goto(f"{B}{path}?t={T}")
        pg.wait_for_selector("nav[aria-label='탭']")
        pg.wait_for_timeout(1200)
        return pg

    # ── 가입 · 회원 관리 ──
    vi = phone(d["visitor"]); shot(vi, "join-1")                        # 방문자: 공지만 보이고 "가입 신청"
    ow = phone(d["owner"]); shot(ow, "join-2")                          # 운영진: 가입 신청 수락·거절
    ow.locator("button:has-text('회원 ')").first.click(); ow.wait_for_timeout(1000); shot(ow, "join-3")   # 회원 목록·승인제
    ow.keyboard.press("Escape"); ow.wait_for_timeout(300)

    # ── 공지 · 게시판 ──
    me = phone(d["member"])
    me.locator("text=정모 안내").first.scroll_into_view_if_needed(); shot(me, "board-1")
    me.locator("article:has-text('오늘 처음으로')").first.evaluate("e => e.scrollIntoView({block: 'start'})"); shot(me, "board-2")
    ow2 = phone(d["owner"])
    ow2.locator("textarea").first.fill("이번 주 토요일은 암장 정기 휴무라 정모 없어요. 대신 일요일 오후 2시에 번개 열게요!")
    ow2.locator("button:has-text('공지')").first.click()
    ow2.locator("textarea").first.scroll_into_view_if_needed(); shot(ow2, "board-3")

    # ── 정모 일정 · 참가 신청 ──
    nb = phone(d["newbie"])
    nb.locator("nav button[aria-label='일정']").click(); nb.wait_for_timeout(1200); shot(nb, "meet-1")
    nb.locator("ul li button").first.click(); nb.wait_for_selector("text=참가 신청"); nb.wait_for_timeout(1000); shot(nb, "meet-2")
    ow3 = phone(d["owner"])
    ow3.locator("nav button[aria-label='일정']").click(); ow3.wait_for_timeout(1200)
    ow3.locator("ul li button").first.click(); ow3.wait_for_selector("text=참가자"); ow3.wait_for_timeout(1000); shot(ow3, "meet-3")
    ow3.locator("button:has-text('채팅')").click(); ow3.wait_for_timeout(1800); shot(ow3, "meet-4")

    # ── 운영진 화면(PC) ──
    ad = br.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=1.5)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{token(d['owner'])}')")
    ad.goto(f"{B}/admin?t={T}"); ad.wait_for_selector("text=가게 꾸미기"); ad.wait_for_timeout(1500)
    shot(ad, "admin-1")
    ad.locator("button:has-text('회원')").first.click(); ad.wait_for_timeout(1500); shot(ad, "admin-2")
    ad.locator("button:has-text('사용량')").first.click(); ad.wait_for_timeout(1500); shot(ad, "admin-3")
    br.close()
