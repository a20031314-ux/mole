"""
회원 결제 Stripe 흐름 처음부터 끝까지 확인(로컬 서버 + 가짜 Stripe, 저장소는 메모리).

  python3 scripts/fake-stripe.py &
  npm run build && OPS_KEY=test-ops AUTH_SECRET=<32자 이상> PAY_KEYS_SECRET=<32자 이상> \
    PAY_STRIPE_API_BASE=http://127.0.0.1:3998 npx next start -p 3461
  python3 scripts/e2e-stripe.py

가게(결제 모듈) → 운영자가 Stripe 키(USD) → 관리자 청구 $49 → 회원 결제 시작(결제 페이지 주소) → Stripe에서 결제
→ 서명 틀린 웹훅 거절 → 서명 맞는 웹훅으로 결제됨 → 관리자 전액 환불. 서버를 새로 띄운 뒤 한 번만 돌린다.
"""
import hashlib, hmac, json, time, urllib.parse, urllib.request

B = "http://localhost:3461"
FAKE = "http://127.0.0.1:3998"
T = "nyc-studio"
WHSEC = "whsec_locale2e"


def call(path, body=None, token=None, tenant=None, ops=False, raw=None, headers=None):
    h = {"Content-Type": "application/json", "Origin": B}
    if token:
        h["x-auth-token"] = token
    if tenant:
        h["x-tenant"] = tenant
    if ops:
        h["x-ops-key"] = "test-ops"
    h.update(headers or {})
    data = raw.encode() if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(path if path.startswith("http") else B + path, data=data, headers=h, method="POST" if data is not None else "GET")
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


fails = 0


def ok(cond, label):
    global fails
    fails += 0 if cond else 1
    print(("✓ " if cond else "✗ ") + label)


users = {}
for name in ["owner1", "member1"]:
    s, r = call("/api/account/password/signup", {"username": name, "password": "passw0rd-long"})
    users[name] = r["token"]
s, r = call("/api/ops", {"action": "create", "id": T, "brand": {"name": "NYC Studio"}, "modules": {"pay": True}, "owners": ["owner1"]}, ops=True)
ok(s == 200, "운영자: 가게 만들기(결제 모듈)")
s, r = call("/api/ops", {"action": "payKeys.saveStripe", "id": T, "secret": "pk_test_nope", "currency": "usd"}, ops=True)
ok(s == 400, "공개 키(pk_)는 거절")
s, r = call("/api/ops", {"action": "payKeys.saveStripe", "id": T, "secret": "sk_test_local", "webhookSecret": WHSEC, "currency": "usd"}, ops=True)
ok(s == 200 and r["keys"]["provider"] == "stripe" and r["keys"]["mode"] == "test" and "sk_test" not in json.dumps(r), "운영자: Stripe 키 저장(비밀 키는 응답에 없음)")

s, r = call("/api/pay", {"action": "create", "targets": ["member1"], "title": "Monthly membership", "amount": 4900}, token=users["owner1"], tenant=T)
ok(s == 200 and r["created"] == 1, "관리자: $49.00 청구")
s, r = call("/api/pay", {"action": "home"}, token=users["member1"], tenant=T)
inv = r["invoices"][0]
ok(r["provider"] == "stripe" and r["currency"] == "usd" and inv["currency"] == "usd" and inv["amount"] == 4900, "회원: 청구가 USD로 보임")

s, r = call("/api/pay", {"action": "start", "id": inv["id"], "returnUrl": B + "/pay?t=" + T}, token=users["member1"], tenant=T)
ok(s == 200 and r["url"].startswith("https://checkout.stripe.com/"), "회원: 결제 시작 → Stripe 결제 페이지 주소")
s, r = call("/api/pay", {"action": "start", "id": inv["id"], "returnUrl": "https://evil.example/steal"}, token=users["member1"], tenant=T)
ok(s == 200, "다른 출처 돌아올 주소는 무시하고 이 서버 /pay로")
s, r = call("/api/pay", {"action": "home"}, token=users["member1"], tenant=T)
session = r["invoices"][0]["attempts"][0]

s, event = call(FAKE + "/__pay", {"id": session})
payload = json.dumps(event)
now = int(time.time())
bad_sig = f"t={now},v1=" + hmac.new(b"whsec_wrong", f"{now}.{payload}".encode(), hashlib.sha256).hexdigest()
s, r = call(f"/api/pay/stripe?t={T}", raw=payload, headers={"stripe-signature": bad_sig})
ok(s == 400, "서명 틀린 웹훅 거절")
sig = f"t={now},v1=" + hmac.new(WHSEC.encode(), f"{now}.{payload}".encode(), hashlib.sha256).hexdigest()
s, r = call(f"/api/pay/stripe?t={T}", raw=payload, headers={"stripe-signature": sig})
ok(s == 200 and r.get("paid") is True, "서명 맞는 웹훅 → 결제됨")
s, r = call("/api/pay", {"action": "home"}, token=users["member1"], tenant=T)
ok(r["invoices"][0]["status"] == "paid", "회원: 결제됨으로 보임")
s, r = call("/api/pay", {"action": "confirm", "id": inv["id"], "paymentId": session}, token=users["member1"], tenant=T)
ok(s == 200, "돌아온 주소로 한 번 더 확인해도 그대로")

s, r = call("/api/pay", {"action": "list"}, token=users["owner1"], tenant=T)
ok(r["totals"]["paidThisMonth"] == 4900, "관리자: 이번 달 결제 $49.00")
s, r = call("/api/pay", {"action": "refund", "id": inv["id"], "reason": "test"}, token=users["owner1"], tenant=T)
s2, refunds = call(FAKE + "/__refunds")
ok(s == 200 and r["invoice"]["status"] == "refunded" and refunds == [f"pi_{session}"], "관리자: 전액 환불(Stripe PaymentIntent)")

print("실패", fails)
raise SystemExit(1 if fails else 0)
