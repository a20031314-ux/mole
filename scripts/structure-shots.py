"""
구조도 화면 캡처 — 켜진 탭을 하나씩 눌러 public/structure/screens/<화면 id>.png로 찍는다.
public/structure.json(npm run structure)의 screens와 같은 id. 찍은 뒤 npm run structure를 다시 돌리면 image가 채워진다.

  python3 scripts/structure-shots.py <서버 주소> <가게 id> <아이디> <비밀번호>
  예) python3 scripts/structure-shots.py http://localhost:3470 ideas-demo id_m03 Demo-…

데모 데이터가 들어간 가게에서 찍는다(scripts/ideas-demo-seed.py 같은 것). 앱 화면 코드는 캡처용으로 바꾸지 않는다.
"""
import json
import os
import sys
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    base, tenant, username, password = sys.argv[1:5]
    structure = json.load(open(os.path.join(ROOT, "public/structure.json")))
    config = json.loads(urllib.request.urlopen(f"{base}/api/tenant?t={tenant}").read())["tenant"]
    req = urllib.request.Request(
        f"{base}/api/account/password/login",
        json.dumps({"username": username, "password": password}).encode(),
        {"Content-Type": "application/json"},
    )
    token = json.loads(urllib.request.urlopen(req).read())["token"]

    # 탭 이름 → 화면 id. 동호회가 켜진 가게는 홈 탭 이름이 가게 이름, 모임 탭은 "일정"(App.tsx tabsFor).
    by_label = {}
    for screen in structure["screens"]:
        label = screen["label"]
        if config["modules"].get("club"):
            if screen["id"] == "club":
                label = config["name"]
            if screen["id"] == "meet":
                label = "일정"
        by_label[label] = screen["id"]

    out_dir = os.path.join(ROOT, "public/structure/screens")
    os.makedirs(out_dir, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
        page = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=1, is_mobile=True, has_touch=True).new_page()
        page.goto(f"{base}/")
        page.evaluate(f"localStorage.setItem('ec_auth_token', {json.dumps(token)})")
        page.goto(f"{base}/?t={tenant}")
        page.wait_for_selector("nav[aria-label='탭']")
        page.wait_for_timeout(1200)
        labels = page.eval_on_selector_all("nav[aria-label='탭'] button", "els => els.map(e => e.getAttribute('aria-label'))")
        for label in labels:
            screen_id = by_label.get(label)
            if not screen_id:
                print("건너뜀(구조도에 없는 탭):", label)
                continue
            page.locator(f"nav[aria-label='탭'] button[aria-label='{label}']").click()
            page.wait_for_timeout(1200)
            path = os.path.join(out_dir, f"{screen_id}.png")
            page.screenshot(path=path)
            print("찍음:", screen_id, os.path.relpath(path, ROOT))
        browser.close()


if __name__ == "__main__":
    main()
