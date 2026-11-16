"""
대회 모듈 장면 스크린샷용 대회 — 판매 사이트(software-market /demo/sports)용. **로컬 서버 전용**.
scripts/sports-demo-seed.py로 가상 학원(`sports-shots`)을 만든 뒤 같은 서버에 돌린다.

  BASE=http://localhost:3470 OPS_KEY=<같은 값> python3 scripts/comp-demo-seed.py > /tmp/comp-demo.json
  python3 scripts/comp-demo-shots.py

만드는 것
- "겨울 풋살 대회"(조별 리그 + 토너먼트, 8팀 2개 조, 조 2위까지): 조별 끝, 4강 끝, 결승 전 — 공개 링크
- "1:1 팔씨름 토너먼트"(토너먼트, 명단 입시 A반 12명, 섞어서): 1회전 일부만
- "가을 리그"(리그, 5팀): 끝
출력(JSON): base, tenant, owner, password, share, cup(겨울 풋살 대회 id)
"""
import hashlib, hmac, json, os, random, sys, urllib.error, urllib.request

BASE = os.environ.get("BASE", "http://localhost:3470").rstrip("/")
OPS_KEY = os.environ.get("OPS_KEY", "")
if not OPS_KEY:
    sys.exit("OPS_KEY 환경 변수가 필요해요")
if not BASE.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("로컬 서버 전용이에요(BASE=http://localhost:…)")
T = "sports-shots"
PASSWORD = "Demo-" + hmac.new(OPS_KEY.encode(), b"sports-shots", hashlib.sha256).hexdigest()[:14]
rng = random.Random(5)


def call(path, body, token=None, ops=False):
    headers = {"Content-Type": "application/json", "x-tenant": T}
    if token:
        headers["x-auth-token"] = token
    if ops:
        headers["x-ops-key"] = OPS_KEY
    req = urllib.request.Request(BASE + path, json.dumps(body).encode(), headers, method="POST")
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


owner = must(call("/api/account/password/login", {"username": "sp_owner", "password": PASSWORD}), "관리자 로그인")["token"]
must(call("/api/ops", {"action": "update", "id": T, "modules": {"comp": True}}, ops=True), "대회 모듈 켜기")


def comp(action, **body):
    return must(call("/api/comp", {"action": action, **body}, token=owner), action)["comp"] if action != "list" else must(call("/api/comp", {"action": "list"}, token=owner), "list")


def score(c, m, sa, sb, winner=None):
    return comp("result", id=c["id"], rev=c["rev"], match=m["id"], sa=sa, sb=sb, winner=winner)


for old in comp("list")["comps"]:
    must(call("/api/comp", {"action": "remove", "id": old["id"]}, token=owner), "지우기")

# ── 가을 리그(끝) ──
c = comp("create", name="가을 리그", day="20261024", format="league")
c = comp("players.set", id=c["id"], rev=c["rev"], text="한빛 A\n한빛 B\n강남 스포츠\n분당 FC\n일산 유소년")
c = comp("draw", id=c["id"], rev=c["rev"], mode="shuffle")
power = {p["id"]: rng.random() for p in c["players"]}
for m in list(c["matches"]):
    pa, pb = power[m["a"]], power[m["b"]]
    sa, sb = max(0, round(pa * 4 + rng.random() * 1.5)), max(0, round(pb * 4 + rng.random() * 1.5))
    c = score(c, m, sa, sb)

# ── 1:1 팔씨름(진행 중) ──
roster = comp("list")["roster"]
class_a = next(x["id"] for x in roster["classes"] if x["name"] == "입시 A반")
c = comp("create", name="1:1 팔씨름 토너먼트", day="20261114", format="knockout")
c = comp("players.roster", id=c["id"], rev=c["rev"], classIds=[class_a])
c = comp("draw", id=c["id"], rev=c["rev"], mode="shuffle")
for m in [m for m in c["matches"] if m["round"] == 1 and not m.get("bye")][:2]:
    c = score(c, m, 2, 1)

# ── 겨울 풋살(결승 전) ──
c = comp("create", name="겨울 풋살 대회", day="20261121", format="groups", groupCount=2, advance=2)
teams = ["한빛 A, 한빛", "강남 스포츠, 강남", "분당 FC, 분당", "일산 유소년, 일산", "한빛 B, 한빛", "수원 키즈, 수원", "강남 주니어, 강남", "송파 FC, 송파"]
c = comp("players.set", id=c["id"], rev=c["rev"], text="\n".join(teams))
c = comp("draw", id=c["id"], rev=c["rev"], mode="order")
power = {p["id"]: 1.0 - i * 0.09 + rng.random() * 0.25 for i, p in enumerate(c["players"])}
for m in list(c["matches"]):
    sa = max(0, round(power[m["a"]] * 3 + rng.gauss(0, 0.9)))
    sb = max(0, round(power[m["b"]] * 3 + rng.gauss(0, 0.9)))
    c = score(c, m, sa, sb)
c = comp("knockout.start", id=c["id"], rev=c["rev"])
for m in [m for m in c["matches"] if m["stage"] == "ko" and m["round"] == 1]:
    a_wins = power[m["a"]] >= power[m["b"]]
    if rng.random() < 0.5:
        c = score(c, m, 1, 1, m["a"] if a_wins else m["b"])  # 승부차기
    else:
        c = score(c, m, 2 if a_wins else 0, 0 if a_wins else 1)
c = comp("share", id=c["id"], on=True)
print(json.dumps({"base": BASE, "tenant": T, "owner": "sp_owner", "password": PASSWORD, "share": c["share"], "cup": c["id"]}, ensure_ascii=False, indent=1))
