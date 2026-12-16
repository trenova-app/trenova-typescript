"""Run each SDK against the same loopback fixture. No credentials or services needed."""
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import subprocess
import sys
from threading import Thread
from urllib.parse import urlsplit, parse_qs

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent


class Fixture(BaseHTTPRequestHandler):
    def reply(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Retry-After", "0")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def do_GET(self):
        self.server.calls.append((self.path, self.headers, None))
        url = urlsplit(self.path)
        if url.path == "/api/v1/tms/customers":
            more = "after" not in parse_qs(url.query)
            self.reply(200, dict(results=[], next="https://example.invalid" if more else "",
                                 previous="", offset=0 if more else 1,
                                 endCursor="next +/?" if more else "", previousCursor="", hasNextPage=more))
        elif url.path == "/api/v1/search/records":
            self.reply(200, dict(results=[], order="recent"))
        else:
            self.reply(404, {"title": "Missing", "type": "not-found"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.server.calls.append((self.path, self.headers, body))
        code = 503 if len(self.server.calls) == 5 else 422
        self.reply(code, {"title": "Invalid draft", "type": "validation-error"})


def verify(calls):
    assert len(calls) == 6, len(calls)
    for _, headers, _ in calls:
        assert headers.get("Authorization") == "Bearer fixture"
        assert "Cookie" not in headers
    for index in (0, 1):
        url = urlsplit(calls[index][0])
        assert url.path == "/api/v1/tms/customers"
        expected = dict(limit=["1"], count=["false"])
        if index:
            expected["after"] = ["next +/?"]
        assert parse_qs(url.query) == expected, url
    assert parse_qs(urlsplit(calls[2][0]).query) == {"resource": ["shipment", "customer"]}
    assert calls[3][0] == "/api/v1/tms/customers/a%2Fb"
    key = calls[4][1].get("Idempotency-Key")
    assert key and calls[5][1].get("Idempotency-Key") == key
    for path, _, body in calls[4:]:
        assert path == "/api/v1/tms/shipments"
        assert body == {"customerId": None, "reference": "demo"}, body


if __name__ == "__main__":
    with HTTPServer(("127.0.0.1", 0), Fixture) as server:
        server.calls = []
        thread = Thread(target=server.serve_forever)
        thread.start()
        try:
            command = ["node", "--experimental-strip-types", "tests/consumer.ts"]
            command.append(f"http://127.0.0.1:{server.server_port}")
            env = dict(os.environ, GOWORK="off", PYTHONPATH=str(ROOT))
            subprocess.run(command, cwd=ROOT, env=env, check=True, timeout=120)
            verify(server.calls)
        finally:
            server.shutdown()
            thread.join()
