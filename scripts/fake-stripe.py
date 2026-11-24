"""
로컬 확인용 **가짜 Stripe API** — 회원 결제(`pay`)의 Stripe 흐름을 실제 Stripe 계정 없이 확인할 때만. 배포에서는 쓰지 않는다.
(요청 모양이 Stripe 규격에 맞는지는 공식 stripe-mock으로 따로 확인 — 그건 상태를 기억하지 않아 결제됨을 못 만든다.)

  python3 scripts/fake-stripe.py &          # 127.0.0.1:3998
  서버: PAY_STRIPE_API_BASE=http://127.0.0.1:3998 (가게 Stripe 비밀 키는 "sk_test_local")
  결제됨 만들기: POST /__pay {"id": <cs_…>}  → 그 세션의 웹훅 본문(checkout.session.completed)을 돌려줌
  확인: GET /__refunds → 환불한 PaymentIntent 목록

POST /v1/checkout/sessions(폼) → 세션, GET /v1/checkout/sessions/<id>, POST /v1/refunds. 메모리에만(끄면 사라짐).
"""
import json, http.server, re, urllib.parse, itertools

SESSIONS = {}
REFUNDS = []
SECRET = "Bearer sk_test_local"
COUNTER = itertools.count(1)


def session_json(sid):
    s = SESSIONS[sid]
    return {
        "id": sid,
        "object": "checkout.session",
        "status": "complete" if s["paid"] else "open",
        "payment_status": "paid" if s["paid"] else "unpaid",
        "amount_total": s["amount"],
        "currency": s["currency"],
        "metadata": s["metadata"],
        "payment_intent": f"pi_{sid}" if s["paid"] else None,
        "payment_method_types": ["card"],
        "url": None if s["paid"] else f"https://checkout.stripe.com/c/pay/{sid}",
    }


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()

    def do_GET(self):
        if self.path == "/__refunds":
            return self.reply(200, REFUNDS)
        if self.headers.get("Authorization") != SECRET:
            return self.reply(401, {"error": {"message": "Invalid API Key"}})
        m = re.match(r"/v1/checkout/sessions/([^/?]+)", self.path)
        if m and m.group(1) in SESSIONS:
            return self.reply(200, session_json(m.group(1)))
        self.reply(404, {"error": {"message": "No such checkout.session"}})

    def do_POST(self):
        raw = self.body()
        if self.path == "/__pay":
            sid = json.loads(raw or "{}").get("id", "")
            if sid not in SESSIONS:
                return self.reply(404, {})
            SESSIONS[sid]["paid"] = True
            return self.reply(200, {"id": f"evt_{sid}", "type": "checkout.session.completed", "data": {"object": session_json(sid)}})
        if self.headers.get("Authorization") != SECRET:
            return self.reply(401, {"error": {"message": "Invalid API Key"}})
        form = dict(urllib.parse.parse_qsl(raw))
        if self.path == "/v1/checkout/sessions":
            sid = f"cs_test_local{next(COUNTER)}"
            SESSIONS[sid] = {
                "paid": False,
                "amount": int(form["line_items[0][price_data][unit_amount]"]),
                "currency": form["line_items[0][price_data][currency]"],
                "metadata": {k[9:-1]: v for k, v in form.items() if k.startswith("metadata[")},
            }
            return self.reply(200, session_json(sid))
        if self.path == "/v1/refunds":
            REFUNDS.append(form.get("payment_intent"))
            return self.reply(200, {"id": f"re_{len(REFUNDS)}", "status": "succeeded"})
        self.reply(404, {})


http.server.ThreadingHTTPServer(("127.0.0.1", 3998), Handler).serve_forever()
