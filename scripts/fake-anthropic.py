"""
장면 캡처·로컬 확인용 **가짜 Anthropic API** — 📷 사진 질문을 실제 AI·키 없이 만들 때만. 배포에서는 쓰지 않는다.

  python3 scripts/fake-anthropic.py &        # 127.0.0.1:3998
  서버: ANTHROPIC_API_KEY=fake ANTHROPIC_API_BASE=http://127.0.0.1:3998
  다음 답 정하기: POST /__next {"reply": {...읽은 문제 JSON...}}  (여러 번 넣으면 차례대로, 비면 readable:false, 글이면 글 그대로)

POST /v1/messages → { content: [{ type: "text", text: <정해 둔 JSON> }] }. 메모리에만(끄면 사라짐).
"""
import json, http.server

QUEUE = []


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        size = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(size) or b"{}")
        if self.path == "/__next":
            QUEUE.append(body["reply"])
            return self.reply(200, {"ok": True, "queued": len(QUEUE)})
        if self.path == "/v1/messages":
            if self.headers.get("x-api-key") != "fake":
                return self.reply(401, {"error": "key"})
            read = QUEUE.pop(0) if QUEUE else {"readable": False}
            text = read if isinstance(read, str) else json.dumps(read, ensure_ascii=False)  # 글 그대로(손그림 → 그래프 글)
            return self.reply(200, {"content": [{"type": "text", "text": text}]})
        return self.reply(404, {})


if __name__ == "__main__":
    http.server.ThreadingHTTPServer(("127.0.0.1", 3998), Handler).serve_forever()
