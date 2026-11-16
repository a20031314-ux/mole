"""
체대입시·유소년 기록 모듈 장면 스크린샷 — 판매 사이트(software-market /demo/sports)용.

  1) 로컬 서버 + 가상 학원: scripts/sports-demo-seed.py 머리 주석대로 → /tmp/sports-demo.json
  2) 이 파일: python3 scripts/sports-demo-shots.py   (playwright·크롬 필요, /tmp/sports-shots/*.png)
  3) software-market img/sports/*.jpg로 줄여 넣기(관리자 화면은 여백 잘라 1440, 휴대폰은 780)

장면 이름(rec-1 …)은 software-market demo/sports.html의 GROUPS와 같다.
"""
import json, os, urllib.request
from playwright.sync_api import sync_playwright

d = json.load(open("/tmp/sports-demo.json"))
B, T = d["base"], d["tenant"]
OUT = os.environ.get("OUT", "/tmp/sports-shots")
os.makedirs(OUT, exist_ok=True)

req = urllib.request.Request(B + "/api/account/password/login", json.dumps({"username": d["owner"], "password": d["password"]}).encode(), {"Content-Type": "application/json"})
token = json.loads(urllib.request.urlopen(req).read())["token"]

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

    def shot(page, name):
        page.wait_for_timeout(700)
        page.screenshot(path=f"{OUT}/{name}.png")
        print(name)

    # ── 학부모(휴대폰) ──
    pa = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True).new_page()
    pa.goto(f"{B}/record/report?t={T}&k={d['share']}"); pa.wait_for_selector("text=코치"); pa.wait_for_timeout(1000)
    shot(pa, "parent-1")
    pa.locator("text=출석").last.scroll_into_view_if_needed(); pa.evaluate("[...document.querySelectorAll('section')].find((s) => s.querySelector('ol')).scrollIntoView({block: 'start'}); window.scrollBy(0, -16)"); shot(pa, "attend-3")   # 이번 달 출석(학부모)
    pa.evaluate("[...document.querySelectorAll('section')].find((s) => s.querySelector('svg[role=img]')).scrollIntoView({block: 'start'}); window.scrollBy(0, -16)"); shot(pa, "parent-2")

    # ── 관리자(PC) ──
    ad = br.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=1.5)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{token}')")

    def admin():
        ad.goto(f"{B}/admin?t={T}"); ad.wait_for_selector("text=기록 입력"); ad.wait_for_timeout(1500)

    def sub(name):
        ad.locator(f"[role=tab]:has-text('{name}')").last.click(); ad.wait_for_timeout(1200)

    admin(); shot(ad, "manage-1")                                       # 반 카드
    ad.locator("button:has-text('입시 A반')").first.click(); ad.wait_for_selector("text=← 반 목록"); ad.wait_for_timeout(1200)
    shot(ad, "rec-2")                                                   # 학생 카드(목표 점수·가장 좋아진 종목)
    ad.locator("button[aria-pressed]:has-text('표')").click(); ad.wait_for_timeout(900); shot(ad, "goal-2")   # 반 표
    ad.locator("button[aria-pressed]:has-text('표')").click(); ad.wait_for_timeout(500)
    ad.locator("button:has-text('김민준')").first.click(); ad.wait_for_selector("text=코치 한 줄"); ad.wait_for_timeout(1500)
    shot(ad, "goal-1")                                                  # 문장 + 목표 점수
    ad.evaluate("[...document.querySelectorAll('section')].find((s) => s.querySelector('ol')).scrollIntoView({block: 'start'}); window.scrollBy(0, -90)"); shot(ad, "attend-2")   # 학생 출석 달력
    ad.evaluate("[...document.querySelectorAll('section')].find((s) => s.querySelector('svg[role=img]')).scrollIntoView({block: 'start'}); window.scrollBy(0, -90)"); shot(ad, "rec-3")   # 종목별 추이
    ad.locator("text=학부모 리포트").first.scroll_into_view_if_needed(); ad.evaluate("window.scrollBy(0, -200)"); shot(ad, "parent-3")   # 코치 한 줄·링크

    admin(); sub("출석"); ad.wait_for_selector("text=모두 출석"); ad.wait_for_timeout(800)
    shot(ad, "attend-1")                                                # 출석부(오늘, A반)

    admin(); sub("기록 입력")
    ad.locator("button[aria-pressed]").filter(has_text="/").first.click(); ad.wait_for_timeout(1200)   # 가장 최근 회차
    first = ad.locator("table input").nth(0)
    first.fill(str(first.input_value()))  # 그대로(입력 칸 모양만)
    shot(ad, "rec-1")

    sub("종목 · 기준표"); shot(ad, "manage-3")
    ad.locator("button:has-text('가상 A체육대학')").click(); ad.wait_for_timeout(900)
    ad.locator("text=이름").first.scroll_into_view_if_needed(); ad.evaluate("window.scrollBy(0, -120)"); shot(ad, "goal-3")
    sub("명단"); shot(ad, "manage-2")
    br.close()
