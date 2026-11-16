"""
헬스장·PT 장면 스크린샷 — 판매 사이트(software-market /demo/gym)용.

  1) 로컬 서버 + 가상 헬스장: scripts/gym-demo-seed.py 머리 주석대로 → /tmp/gym-demo.json
  2) 이 파일: python3 scripts/gym-demo-shots.py   (playwright, /tmp/gym-shots/*.png)
     CHROME=<크롬 경로>를 주면 그 크롬, 없으면 playwright 기본 chromium.
  3) software-market img/gym/*.jpg로 줄여 넣기(관리자 화면은 1440폭, 휴대폰은 780폭)

장면 이름(book-1 …)은 software-market demo/gym.html의 GROUPS와 같다.
보는 회원(gym_m01)은 여기서 처음 QR 출석한다(checkin-1) — 다시 찍으려면 서버를 새로 띄워 seed부터.
"""
import json, os, urllib.request
from playwright.sync_api import sync_playwright

d = json.load(open("/tmp/gym-demo.json"))
B, T = d["base"], d["tenant"]
OUT = os.environ.get("OUT", "/tmp/gym-shots")
os.makedirs(OUT, exist_ok=True)


def token(username):
    req = urllib.request.Request(B + "/api/account/password/login", json.dumps({"username": username, "password": d["password"]}).encode(), {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req).read())["token"]


member, owner = token(d["member"]), token(d["owner"])
chrome = os.environ.get("CHROME")

with sync_playwright() as p:
    br = p.chromium.launch(**({"executable_path": chrome} if chrome else {}))

    def shot(page, name, full=False):
        page.wait_for_timeout(700)
        page.screenshot(path=f"{OUT}/{name}.png", full_page=full)
        print(name)

    # ── 회원(휴대폰) ──
    ph = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True).new_page()
    ph.goto(f"{B}/?t={T}"); ph.evaluate(f"localStorage.setItem('ec_auth_token', '{member}')")
    ph.goto(f"{B}/?t={T}"); ph.wait_for_selector("[aria-label='예약']"); ph.get_by_label("예약").click()
    ph.wait_for_selector("text=내 예약"); ph.wait_for_timeout(1200)
    shot(ph, "book-1")                                                     # 내 이용권 · 내 예약(대기) · 날짜 · 수업(남은 자리·마감)
    ph.goto(f"{B}/checkin?t={T}&k={d['desk']}"); ph.wait_for_selector("text=출석했어요"); ph.wait_for_timeout(800)
    shot(ph, "checkin-1")                                                  # QR 찍으면 바로 출석 · 남은 횟수
    ph.goto(f"{B}/pay?t={T}"); ph.wait_for_selector("text=PT 10회 재등록"); ph.wait_for_timeout(1000)
    shot(ph, "pay-1")                                                      # 결제할 것 · 이용권 사기

    # ── 관리자(PC) ──
    ad = br.new_page(viewport={"width": 1280, "height": 860}, device_scale_factor=1.5)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{owner}')")

    def admin(tab):
        ad.goto(f"{B}/admin?t={T}"); ad.wait_for_selector("[role=tab]"); ad.wait_for_timeout(1000)
        ad.locator(f"[role=tab]:text-is('{tab}')").first.click(); ad.wait_for_timeout(1000)

    def sub(name):
        ad.locator(f"[role=tab]:text-is('{name}')").last.click(); ad.wait_for_timeout(1000)

    admin("예약")
    # 명단 날까지 ‹
    for _ in range(7):
        if ad.locator("text=" + f"{int(d['boardDay'][4:6])}/{int(d['boardDay'][6:8])}(").count():
            break
        ad.get_by_label("전날").click(); ad.wait_for_timeout(700)
    ad.wait_for_timeout(800)
    shot(ad, "book-3")                                                     # 오늘 명단 · 출석
    ad.locator("h2", has_text="출석 ").last.scroll_into_view_if_needed(); ad.evaluate("window.scrollBy(0, -120)")
    shot(ad, "checkin-3")                                                  # 그날 출석 기록(QR·직접, 수업·자유 이용)
    sub("출석 QR"); shot(ad, "checkin-2")                                  # 매장 QR 인쇄
    sub("회원 이용권")
    ad.locator("input[placeholder='이름 찾기']").fill("정지수"); ad.wait_for_timeout(500)
    ad.locator("button", has_text="정지수").first.click(); ad.wait_for_timeout(1000)
    shot(ad, "manage-1")                                                   # 이용권 발급 · 남은 횟수 고치기
    sub("시간표"); shot(ad, "manage-2")
    sub("이용권 종류"); shot(ad, "manage-4")
    admin("청구"); ad.locator("button[aria-pressed]:text-is('전체')").click(); ad.wait_for_timeout(800)
    shot(ad, "pay-2")                                                      # 합계 · 청구 만들기
    chip = ad.locator("button[aria-pressed]:text-is('미납')")
    chip.click(); ad.wait_for_timeout(600)
    chip.evaluate("(el) => { el.scrollIntoView({block: 'start'}); window.scrollBy(0, -40); }"); ad.wait_for_timeout(400)
    shot(ad, "pay-3")                                                      # 미납 · 다시 알림
    admin("직원"); shot(ad, "manage-3")                                    # 매니저 · 코치
    br.close()
