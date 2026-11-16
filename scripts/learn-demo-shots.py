"""
학원 학습 모듈 장면 스크린샷 — 판매 사이트(software-market /demo/academy)용.

  1) 로컬 프로덕션 서버(개발 서버는 왼쪽 아래 Next 표시가 찍힘), 📷 사진 질문까지 찍으려면 가짜 AI를 먼저:
       python3 scripts/fake-anthropic.py &
       npm run build && AUTH_SECRET=<아무 값> OPS_KEY=<아무 값> ANTHROPIC_API_KEY=fake ANTHROPIC_API_BASE=http://127.0.0.1:3998 npx next start -p 3470
  2) 가상 데이터: FAKE_AI=http://127.0.0.1:3998 BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/learn-demo-seed.py > /tmp/learn-demo.json
  3) 이 파일: python3 scripts/learn-demo-shots.py   (playwright·크롬 필요, /tmp/shots/*.png)
  4) software-market img/academy/*.jpg로 줄여 넣기(관리자 화면은 여백 잘라 가로 1440, 휴대폰은 780)

📘 교재(book-1~5): 정답 사진 장면(book-5)은 가짜 AI가 있을 때만.
학생 화면을 먼저 찍는다(관리자 화면에서 시험지를 새로 만들면 학생 목록에 한 장 더 생김).
장면 이름(diag-1 …)은 software-market demo/academy.html의 GROUPS와 같다.
"""
import json, os, sys, urllib.request
from playwright.sync_api import sync_playwright
d = json.load(open("/tmp/learn-demo.json"))
B, T = d["base"], d["tenant"]
OUT = "/tmp/shots"

def api(path, body, headers={}):
    req = urllib.request.Request(B + path, json.dumps(body).encode(), {"Content-Type": "application/json", **headers})
    return json.loads(urllib.request.urlopen(req).read())

token = api("/api/account/password/login", {"username": d["teacher"], "password": d["password"]})["token"]

with sync_playwright() as p:
    br = p.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"))
    def shot(page, name, full=False):
        page.wait_for_timeout(500); page.screenshot(path=f"{OUT}/{name}.png", full_page=full); print(name)
    # ── 학생(휴대폰) ──
    def phone(code):
        ctx = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); pg.goto(f"{B}/learn?t={T}")
        pg.fill("input[aria-label='입장 코드']", code); pg.click("text=입장"); pg.wait_for_selector("text=맞춤 연습"); pg.wait_for_timeout(800)
        return pg
    # 첫 화면: 수업 출결 번호가 열린 순간(출결 칸이 맨 위) → 닫고 평소 첫 화면
    api("/api/learn", {"action": "attend.code.start", "classId": d["classA"], "minutes": 10, "lateAfter": 5, "rotate": False}, {"x-auth-token": token, "x-tenant": T})
    st = phone(d["students"]["준호"]["code"]); shot(st, "home-1")
    api("/api/learn", {"action": "attend.code.stop", "classId": d["classA"]}, {"x-auth-token": token, "x-tenant": T})
    st.reload(); st.wait_for_selector("text=맞춤 연습"); shot(st, "solve-1")
    st.locator("button:has-text('11/15 맞춤 숙제')").click(); st.wait_for_selector("text=제출"); st.wait_for_timeout(600)
    # 그래프가 있는 문제를 찾아 연다(없으면 첫 문제)
    for i in range(st.locator("nav button").count()):
        st.locator("nav button").nth(i).click(); st.wait_for_timeout(400)
        if st.locator("svg[aria-label='그래프']").count(): break
    else:
        st.locator("nav button").first.click(); st.wait_for_timeout(400)
    if st.locator("button:has-text('힌트 1/')").count(): st.locator("button:has-text('힌트 1/')").click(); st.wait_for_timeout(800)
    shot(st, "solve-2")
    if st.locator("input[aria-label='답']").count(): st.fill("input[aria-label='답']", "99")
    else: st.locator("button[aria-pressed]").first.click()
    st.locator("button:has-text('제출')").click(); st.wait_for_timeout(1000); shot(st, "solve-3")
    # 정답 내기: 관리 API로 정답을 모르니 두 번째도 틀리면 해설이 열림 → 해설 화면
    if st.locator("input[aria-label='답']").count(): st.fill("input[aria-label='답']", "98")
    else: st.locator("button[aria-pressed]").nth(1).click()
    st.locator("button:has-text('제출')").click(); st.wait_for_timeout(1000)
    if st.locator("button[aria-label='숫자 보기']").count(): st.locator("button[aria-label='숫자 보기']").first.click()
    shot(st, "solve-4")
    # 다 푼 뒤 그래프 도구: 찾기 + 시작 그림의 두 점 잇기 → 기울기·식
    tool = st.locator("svg[aria-label='그래프']").first
    if tool.count():
        tool.scroll_into_view_if_needed()
        st.locator("button:has-text('찾기')").click(); st.wait_for_timeout(300)
        dots = tool.locator("circle")
        if dots.count() >= 2:
            st.locator("button:has-text('잇기')").click()
            for k in range(2):
                bb = dots.nth(k).bounding_box(); st.mouse.click(bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2); st.wait_for_timeout(200)
        tool.evaluate("e => e.scrollIntoView({block: 'start'})"); st.evaluate("window.scrollBy(0, -70)"); st.wait_for_timeout(400)
        shot(st, "solve-5")

    mj = phone(d["students"]["민지"]["code"])
    mj.locator("button:has-text('11/16 공통 숙제')").click(); mj.wait_for_selector("nav"); mj.wait_for_timeout(600)
    mj.locator("nav button").first.click(); mj.wait_for_timeout(600)
    mj.locator("text=질문 남기기").click(); mj.wait_for_timeout(300)
    if mj.locator("button:has-text('해설 1')").count(): mj.locator("button:has-text('해설 1')").click()
    mj.fill("textarea[aria-label='질문']", "이 식으로 왜 바꾸는지 모르겠어요")
    mj.locator("textarea[aria-label='질문']").scroll_into_view_if_needed(); shot(mj, "ask-1")

    sy = phone(d["students"]["서연"]["code"])
    sy.locator("button:has-text('11/16 공통 숙제')").click(); sy.wait_for_selector("nav"); sy.wait_for_timeout(600)
    sy.locator("nav button").nth(2).click(); sy.wait_for_timeout(800)
    sy.locator("text=수업에서 다룸").first.scroll_into_view_if_needed(); shot(sy, "ask-4")

    pa = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True).new_page()
    pa.goto(f"{B}/learn/report?t={T}&k={d['share']}"); pa.wait_for_selector("text=개념별 숙달도"); pa.wait_for_timeout(800)
    shot(pa, "parent-2")
    pa.evaluate("window.scrollTo(0, 600)"); shot(pa, "parent-3")
    # ── 관리자(PC) ──
    # ── 📷 사진 질문(시드에서 FAKE_AI로 만든 것이 있을 때) ──
    if d.get("snaps"):
        sn = phone(d["students"]["민지"]["code"])
        sn.wait_for_selector("text=모르는 문제 찍기"); sn.wait_for_timeout(500)
        shot(sn, "snap-1")                                         # 홈: 찍기 버튼 + 내 사진 질문
        sn.locator("button:has-text('삼각형 ABC')").first.click(); sn.wait_for_selector("img[alt='찍은 문제']"); sn.wait_for_timeout(900)
        shot(sn, "snap-2")                                         # 사진 + 읽은 문제 + 그래프
        sn.locator("text=힌트 1").first.scroll_into_view_if_needed(); sn.evaluate("window.scrollBy(0, 120)"); sn.wait_for_timeout(500)
        shot(sn, "snap-3")                                         # 힌트 + 내 질문
    # ── 📘 교재 회독(학생) ──
    if d.get("book"):
        bk = phone(d["students"]["민지"]["code"])
        bk.locator("button:has-text('고1 수학 유형 연습')").click(); bk.wait_for_selector("text=회독 ·"); bk.wait_for_timeout(600)
        bk.locator("h2:has-text('근과 계수')").scroll_into_view_if_needed(); bk.evaluate("window.scrollBy(0, -80)")
        shot(bk, "book-1")                                         # 번호 칸: 맞음·틀림·★
        bk.locator("button[aria-label='87번']").click(); bk.wait_for_selector("input[aria-label='답']")
        ans = d["bookAnswers"].get("04aa04bb:87", "③")
        bk.fill("input[aria-label='답']", "②" if ans != "②" else "③"); bk.locator("button:has-text('확인')").click(); bk.wait_for_timeout(900)
        shot(bk, "book-2")                                         # 답 넣기 → 틀림 · 정답
        sy2 = phone(d["students"]["서연"]["code"])
        sy2.locator("button:has-text('고1 수학 유형 연습')").click(); sy2.wait_for_selector("text=회독 ·"); sy2.wait_for_timeout(600)
        shot(sy2, "book-3")                                        # 2회독: 틀린 것·★만
    ad = br.new_page(viewport={"width": 1280, "height": 820}, device_scale_factor=1.5)
    ad.goto(B + "/"); ad.evaluate(f"localStorage.setItem('ec_auth_token', '{token}')")
    def admin():
        ad.goto(f"{B}/admin?t={T}"); ad.wait_for_selector("text=문제은행"); ad.wait_for_timeout(1500)

    admin(); shot(ad, "diag-1")                                   # 반 카드
    ad.locator("button:has-text('고1 A반')").first.click(); ad.wait_for_selector("text=시험지 만들기"); ad.wait_for_timeout(1500)
    shot(ad, "manage-2")                                          # 학생 프로필 카드
    ad.locator("button[aria-pressed]:has-text('표')").click(); ad.wait_for_timeout(800); shot(ad, "diag-2")   # 숙달도 표
    ad.locator("button[aria-pressed]:has-text('표')").click(); ad.wait_for_timeout(500)
    # 질문 모음
    ad.locator("h2:has-text('질문'), h3:has-text('질문')").first.scroll_into_view_if_needed(); ad.wait_for_timeout(500)
    sec = ad.locator("section:has(h2:has-text('질문')), section:has(h3:has-text('질문'))").first
    sec.screenshot(path=f"{OUT}/ask-2.png"); print("ask-2")
    ad.locator("button[aria-pressed]:has-text('전체')").click(); ad.wait_for_timeout(800)
    sec.screenshot(path=f"{OUT}/ask-3.png"); print("ask-3")
    # 학생 리포트
    ad.evaluate("window.scrollTo(0,0)")
    ad.locator("button:has-text('민지')").first.click(); ad.wait_for_selector("text=학부모 리포트"); ad.wait_for_timeout(1500)
    shot(ad, "diag-3")
    # 맞춤 시험지
    ad.evaluate("window.scrollTo(0,0)")
    ad.locator("button:has-text('←')").first.click(); ad.wait_for_selector("text=시험지 만들기"); ad.wait_for_timeout(1000)
    ad.locator("button:has-text('시험지 만들기')").click(); ad.wait_for_timeout(1000)
    shot(ad, "sheet-1")
    ad.locator("button:has-text('만들기')").last.click(); ad.wait_for_selector("text=모두 인쇄"); ad.wait_for_timeout(1000)
    shot(ad, "sheet-2")
    ad.locator("button:has-text('보기')").first.click(); ad.wait_for_timeout(1500)
    shot(ad, "sheet-3")
    # 인쇄 화면
    pr = br.new_page(viewport={"width": 900, "height": 1100}, device_scale_factor=1.5)
    pr.goto(B + "/"); pr.evaluate(f"localStorage.setItem('ec_auth_token', '{token}')")
    pr.goto(f"{B}/learn/print?t={T}&ids={d['mySheet']}"); pr.wait_for_selector("text=인쇄"); pr.wait_for_timeout(1200); shot(pr, "sheet-4")
    # 명단·풀이 설정
    admin(); ad.locator("[role=tab]:has-text('명단')").click(); ad.wait_for_timeout(1000); shot(ad, "manage-1")
    ad.locator("[role=tab]:has-text('풀이')").click(); ad.wait_for_timeout(1000)
    ad.locator("section:has(h2:has-text('힌트')), section:has(h3:has-text('힌트'))").first.screenshot(path=f"{OUT}/manage-3.png"); print("manage-3")

    if d.get("snaps"):
        ad.locator("[role=tab]:has-text('📷 질문')").click(); ad.wait_for_selector("text=문제은행에 넣기"); ad.wait_for_timeout(800)
        ad.locator("li:has-text('민지')").first.screenshot(path=f"{OUT}/snap-4.png"); print("snap-4")
    if d.get("book"):
        ad.locator("[role=tab]:has-text('📘 교재')").click(); ad.wait_for_selector("text=회독 보기"); ad.wait_for_timeout(500)
        ad.locator("button:has-text('회독 보기')").first.click(); ad.wait_for_selector("text=많이 틀린 번호"); ad.wait_for_timeout(800)
        ad.locator("tr:has-text('민지') button").last.click(); ad.wait_for_timeout(500)
        shot(ad, "book-4")                                         # 반 회독 표 + 많이 틀린 번호 + 학생 다시 볼 목록
        if d.get("snaps"):                                         # 📷 정답 사진(가짜 AI)
            sys.path.insert(0, os.path.dirname(__file__))
            from importlib import import_module
            ph = import_module("learn-demo-photos")
            open("/tmp/learn-photo-answers.jpg", "wb").write(__import__("base64").b64decode(ph.make_photos()["answers"].split(",", 1)[1]))
            reply = {"sections": [{"name": t, "answers": [{"n": n, "a": a} for n, a in ans_]} for t, ans_ in ph.ANSWER_SECTIONS]}
            urllib.request.urlopen(urllib.request.Request(os.environ.get("FAKE_AI", "http://127.0.0.1:3998") + "/__next", json.dumps({"reply": reply}).encode(), {"Content-Type": "application/json"})).read()
            ad.locator("button:has-text('← 교재')").click(); ad.locator("button:has-text('+ 교재')").click(); ad.wait_for_timeout(300)
            ad.fill("label:has-text('교재 이름') input", "고1 수학 유형 연습 2")
            ad.locator("button:has-text('고1 A반')").first.click()
            ad.set_input_files("input[aria-label='정답 사진']", "/tmp/learn-photo-answers.jpg"); ad.wait_for_selector("text=정답 40개 읽음")
            ad.locator("button:has-text('정답 24/24')").click(); ad.wait_for_timeout(500)
            shot(ad, "book-5")                                     # 정답 사진 → 묶음·정답표 채움
            ad.locator("button:has-text('취소')").click()
    # 수업 화면 그래프 도구(관리자 '학습 → 그래프')
    ad.locator("[role=tab]:has-text('그래프')").click(); ad.wait_for_timeout(600)
    for expr in ["x² - 4x + 1", "-x + 1"]:
        ad.fill("input[aria-label='식']", expr); ad.locator("button:has-text('그리기')").click(); ad.wait_for_timeout(200)
    ad.locator("button:has-text('찾기')").click(); ad.wait_for_timeout(500)
    ad.locator("div:has(> svg[aria-label='그래프'])").first.screenshot(path=f"{OUT}/manage-4.png"); print("manage-4")

    br.close()
