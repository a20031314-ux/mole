"""
대회 모듈 장면 스크린샷 — 판매 사이트(software-market /demo/sports)용.

  1) scripts/sports-demo-seed.py → scripts/comp-demo-seed.py (> /tmp/comp-demo.json)
  2) 이 파일: python3 scripts/comp-demo-shots.py   (playwright·크롬 필요, /tmp/sports-shots/comp-*.png)
"""
import json, os, urllib.request
from playwright.sync_api import sync_playwright

d = json.load(open("/tmp/comp-demo.json"))
B, T = d["base"], d["tenant"]
OUT = os.environ.get("OUT", "/tmp/sports-shots")
os.makedirs(OUT, exist_ok=True)
req = urllib.request.Request(B + "/api/account/password/login", json.dumps({"username": d["owner"], "password": d["password"]}).encode(), {"Content-Type": "application/json"})
token = json.loads(urllib.request.urlopen(req).read())["token"]

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))

    def shot(page, name, full=False):
        page.wait_for_timeout(700)
        page.screenshot(path=f"{OUT}/{name}.png", full_page=full)
        print(name)

    # ── 공개 링크(휴대폰) ──
    ph = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True).new_page()
    ph.goto(f"{B}/comp?t={T}&k={d['share']}"); ph.wait_for_selector("text=토너먼트"); ph.wait_for_timeout(1000)
    shot(ph, "comp-3")
    ph.evaluate("[...document.querySelectorAll('h3')].find((h) => h.textContent === 'B조').closest('section').scrollIntoView({block: 'start'}); window.scrollBy(0, -16)"); shot(ph, "comp-4")   # B조 순위

    # ── 관리자(PC) ──
    ad = br.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=1.5)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{token}')")
    ad.goto(f"{B}/admin?t={T}"); ad.wait_for_selector("[role=tab]:has-text('대회')"); ad.wait_for_timeout(1000)
    ad.locator("[role=tab]:has-text('대회')").first.click(); ad.wait_for_selector("text=새 대회"); ad.wait_for_timeout(1000)
    shot(ad, "comp-0")                                                  # 대회 카드
    ad.locator("button:has-text('겨울 풋살 대회')").click(); ad.wait_for_selector("text=← 대회 목록"); ad.wait_for_timeout(1200)
    shot(ad, "comp-1")                                                  # 대진표 + 조별
    ad.locator("button:has-text('송파 FC'), button:has-text('한빛 A')").last.scroll_into_view_if_needed()
    final = ad.locator("div.flex.w-40").last.locator("button").first
    final.scroll_into_view_if_needed(); final.click(); ad.wait_for_selector("[role=dialog]")
    ad.locator("[role=dialog] input").nth(0).fill("2"); ad.locator("[role=dialog] input").nth(1).fill("1")
    shot(ad, "comp-2")                                                  # 점수 넣기
    ad.keyboard.press("Escape"); ad.mouse.click(5, 5)
    ad.locator("button[aria-pressed]:has-text('참가자')").click(); ad.wait_for_timeout(800); shot(ad, "comp-5")   # 참가자·방식
    br.close()
