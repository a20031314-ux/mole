"""
장면 캡처·로컬 확인용 **가짜 포트원 API** — 회원 결제(`pay`)의 "결제됨"을 실제 PG 없이 만들 때만. 배포에서는 쓰지 않는다.

  python3 scripts/fake-portone.py &          # 127.0.0.1:3999
  서버: PAY_PORTONE_API_BASE=http://127.0.0.1:3999 (가게 PG 비밀 키는 "local-secret")
  결제됨 만들기: POST /__pay {"id": <paymentId>, "amount": <원>}

GET /payments/<id> → PAID·금액·KRW, POST /payments/<id>/cancel → 취소. 메모리에만(끄면 사라짐).
"""
import json, http.server, re

PAID = {}
SECRET = "PortOne local-secret"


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

    def do_GET(self):
        m = re.match(r"/payments/([^/]+)$", self.path)
        if self.headers.get("Authorization") != SECRET:
            return self.reply(401, {})
        p = PAID.get(m.group(1)) if m else None
        if not p:
            return self.reply(404, {})
        return self.reply(200, {"status": p["status"], "amount": {"total": p["amount"]}, "currency": "KRW", "paidAt": p["at"], "method": {"card": {"name": "테스트카드"}}})

    def do_POST(self):
        size = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(size) or b"{}")
        if self.path == "/__pay":
            import datetime
            PAID[body["id"]] = {"status": "PAID", "amount": body["amount"], "at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
            return self.reply(200, {})
        m = re.match(r"/payments/([^/]+)/cancel$", self.path)
        if m and m.group(1) in PAID and self.headers.get("Authorization") == SECRET:
            PAID[m.group(1)]["status"] = "CANCELLED"
            return self.reply(200, {})
        return self.reply(404, {})


http.server.HTTPServer(("127.0.0.1", 3999), Handler).serve_forever()
