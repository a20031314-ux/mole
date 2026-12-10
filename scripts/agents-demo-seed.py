#!/usr/bin/env python3
"""
데모 앱 하나를 가게로 만들고 가상 사용자(agents 모듈)를 돌린다 — 예: "우리 학교 커뮤니티 앱" 데모.

  BASE=http://localhost:3470 OPS_KEY=... python3 scripts/agents-demo-seed.py [scripts/agents-sample/campus-community.json]

- 가게 `campus-demo`(이름 캠퍼스톡, 아이디어 게시판 + 가상 사용자 모듈, 데모 가게)를 만들고(있으면 고침)
- 가게 주인 계정으로 /api/agents에 페르소나·대본을 저장하고 대본을 처음부터 시작한다.
- 앱 주소: {BASE}/?t=campus-demo, 관리: {BASE}/admin?t=campus-demo(가상 사용자 탭) — 글을 올리면 1~10분 뒤 가상 사용자가 반응(AI 키가 있으면 댓글·답글).
비밀값은 환경 변수로만(OPS_KEY). 출력에 비밀번호를 남기지 않는다.
"""
import json, os, secrets, sys, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
T = os.environ.get("TENANT", "campus-demo")
SAMPLE = sys.argv[1] if len(sys.argv) > 1 else "scripts/agents-sample/campus-community.json"
PASSWORD = os.environ.get("OWNER_PASSWORD") or "Demo-" + secrets.token_hex(8)
OWNER = T.replace("-", "_") + "_owner"  # 아이디는 영문 소문자·숫자·_·.만


def call(path, body, token=None, ops=False):
    headers = {"Content-Type": "application/json", "x-tenant": T}
    if token:
        headers["x-auth-token"] = token
    if ops:
        headers["x-ops-key"] = OPS_KEY
    req = urllib.request.Request(BASE + path, data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            return res.status, json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        return err.code, json.loads(err.read() or b"{}")


def must(result, label):
    status, body = result
    if status != 200:
        sys.exit(f"{label}: {status} {body}")
    return body


if not OPS_KEY:
    sys.exit("OPS_KEY가 필요해요")
sample = json.load(open(SAMPLE, encoding="utf-8"))

s, r = call("/api/account/password/signup", {"username": OWNER, "password": PASSWORD})
if s != 200:
    r = must(call("/api/account/password/login", {"username": OWNER, "password": PASSWORD}), "주인 로그인(OWNER_PASSWORD 확인)")
token, owner_id = r["token"], r["account"]["id"]
call("/api/account/profile", {"nickname": "캠퍼스톡 운영", "bio": ""}, token=token)

brand = {"name": "캠퍼스톡", "description": "우리 학교 커뮤니티 — 아이디어·사람 찾기", "headline": ["캠퍼스톡"]}
modules = {"ideas": True, "agents": True, "venture": False, "pay": False, "club": False}
s, _ = call("/api/ops", {"action": "create", "id": T, "template": "venture", "brand": brand, "modules": modules, "owners": [owner_id]}, ops=True)
if s != 200:
    must(call("/api/ops", {"action": "update", "id": T, "brand": brand, "modules": modules, "owners": [owner_id]}, ops=True), "가게 고치기")
must(call("/api/ops", {"action": "update", "id": T, "demo": True}, ops=True), "데모 가게")

agents = lambda action, **body: must(call("/api/agents", {"action": action, **body}, token=token), action)
agents("personas.save", personas=sample["personas"])
agents("script.save", script=sample["script"])
status = agents("start")["status"]
print(json.dumps({"app": f"{BASE}/?t={T}", "admin": f"{BASE}/admin?t={T}", "tenant": T, "owner": OWNER, "personas": len(status["personas"]), "script": len(status["script"]), "active": status["active"]}, ensure_ascii=False))
