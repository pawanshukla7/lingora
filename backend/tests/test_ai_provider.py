"""Verifies the optional OpenAI-compatible LLM path of /ai/tutor without a real key.

Starts a tiny mock chat-completions server + a temporary uvicorn process
configured with OPENAI_API_KEY / OPENAI_BASE_URL pointing at the mock, then
checks that:
  * clean answers use the LLM reply (source="ai", mock content returned verbatim),
  * the request carries the bearer key, model, teacher style, level and module,
  * after-correction turns send the correction context and use the LLM,
  * closing turns / repeat requests never call the LLM (rule engine handles them),
  * an LLM HTTP 500 and an unreachable LLM both fall back silently to rules.

Run from the lingora/ project root:
    PYTHONPATH=build/pydeps:backend python3 backend/tests/test_ai_provider.py
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)

import httpx  # noqa: E402

from app.content import MODULES  # noqa: E402

PASSED, FAILED = 0, []


def check(name, cond, extra=""):
    global PASSED
    if cond:
        PASSED += 1
        print("PASS", name)
    else:
        FAILED.append(name)
        print("FAIL", name, "::", str(extra)[:500])


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


MOCK_REPLY = ("MOCK_AI_REPLY: Lovely answer — the word 'team' made your example clear and natural.\n"
              "**Tell me one more thing about your role.**")


class MockHandler(BaseHTTPRequestHandler):
    requests = []

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(n)
        try:
            body = json.loads(raw)
        except Exception:
            body = {}
        MockHandler.requests.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": body})
        joined = " ".join(str(m.get("content", "")) for m in body.get("messages", []))
        if "FAILMOCK" in joined:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"mock upstream error")
            return
        out = json.dumps({"choices": [{"message": {"role": "assistant", "content": MOCK_REPLY}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *args):
        pass


def main():
    mock_port = free_port()
    mock = ThreadingHTTPServer(("127.0.0.1", mock_port), MockHandler)
    threading.Thread(target=mock.serve_forever, daemon=True).start()

    api_port = free_port()
    tmp = tempfile.mkdtemp(prefix="lingora_ai_test_")
    env = dict(os.environ)
    env.update({
        "DATABASE_URL": "sqlite:///" + os.path.join(tmp, "ai.db"),
        "JWT_SECRET": "test-secret-0123456789abcdef-0123456789",
        "ADMIN_EMAIL": "admin@lingora.test",
        "ADMIN_PASSWORD": "AdminPass123!",
        "OPENAI_API_KEY": "test-openai-key",
        "OPENAI_BASE_URL": "http://127.0.0.1:%d/v1" % mock_port,
        "OPENAI_MODEL": "mock-model-x",
        "AI_TIMEOUT_SECONDS": "2",
        "PYTHONPATH": os.path.join(ROOT, "build", "pydeps") + os.pathsep + BACKEND,
        "PYTHONDONTWRITEBYTECODE": "1",
    })
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(api_port)],
        cwd=tmp, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    base = "http://127.0.0.1:%d" % api_port
    try:
        up = False
        for _ in range(80):
            try:
                if httpx.get(base + "/health", timeout=0.5).status_code == 200:
                    up = True
                    break
            except Exception:
                pass
            time.sleep(0.25)
        check("temporary API is up", up)
        if not up:
            return

        client = httpx.Client(base_url=base, timeout=10.0)

        # 1) clean answer -> LLM reply
        r = client.post("/ai/tutor", json={"text": "I am working on a new project with my team.", "level": 4,
                                            "teacher": "sophia", "module": "meetings", "last_prompt": "What is your role?"})
        d = r.json()
        check("clean answer uses AI source", r.status_code == 200 and d.get("source") == "ai", d)
        check("AI lines returned from mock reply (cleaned)",
              d.get("lines") == ["MOCK_AI_REPLY: Lovely answer — the word 'team' made your example clear and natural.",
                                 "Tell me one more thing about your role."], d.get("lines"))
        check("AI turn advances conversation", d.get("advance") is True and d.get("wrap_up") is False, d)
        check("AI request details", len(MockHandler.requests) == 1, MockHandler.requests)
        req = MockHandler.requests[0]
        check("request path + bearer auth", req["path"] == "/v1/chat/completions" and req["auth"] == "Bearer test-openai-key", req)
        check("request model + messages shape", req["body"].get("model") == "mock-model-x"
              and req["body"]["messages"][0]["role"] == "system" and req["body"]["messages"][1]["role"] == "user", req["body"])
        sys_msg = req["body"]["messages"][0]["content"]
        meetings_name = next(m["name"] for m in MODULES if m["id"] == "meetings")
        check("system prompt carries teacher, level, module, no-emoji rules",
              "Sophia" in sys_msg and "Advanced" in sys_msg and ("meetings" in sys_msg.lower()) and "no emojis" in sys_msg.lower(), sys_msg)
        user_msg = req["body"]["messages"][1]["content"]
        check("user prompt carries student answer", "I am working on a new project with my team." in user_msg
              and "No grammar issues were detected" in user_msg, user_msg)
        check("module name used in prompt", meetings_name.lower() in sys_msg.lower(), (meetings_name, sys_msg))

        # 2) after-correction turn (same payload shape the APK sends on repeat/skip) -> LLM gets correction context
        r = client.post("/ai/tutor", json={"text": "I am agree", "level": 4, "teacher": "alex", "module": "interview",
                                            "corrected": "I agree.", "after_correction": True})
        d = r.json()
        check("after-correction uses AI source", r.status_code == 200 and d.get("source") == "ai" and d["lines"][0].startswith("MOCK_AI_REPLY"), d)
        check("after-correction still returns parsed correction", d["correction"]["clean"] is False
              and d["correction"]["original"] == "I am agree" and d["correction"]["corrected"] == "I agree."
              and [i["rule"] for i in d["correction"]["issues"]] == ["agree_verb"], d.get("correction"))
        req2 = MockHandler.requests[1]
        user_msg2 = req2["body"]["messages"][1]["content"]
        sys_msg2 = req2["body"]["messages"][0]["content"]
        check("after-correction prompt has teacher + correction context",
              "Alex" in sys_msg2 and "Job Interview" in sys_msg2 and "The student said:" in user_msg2
              and '"I am agree"' in user_msg2 and "Correction applied: I agree." in user_msg2
              and "fixes: 'I am agree' -> 'I agree'" in user_msg2
              and "finished reviewing this correction" in user_msg2, (sys_msg2, user_msg2))

        # 2b) after-repeat (good repeat of a corrected sentence, as sent by the APK)
        r = client.post("/ai/tutor", json={"text": "I am agree", "level": 4, "teacher": "alex", "module": "interview",
                                            "corrected": "I agree.", "after_repeat": True, "repeated_well": True})
        d = r.json()
        req3 = MockHandler.requests[2]
        user_msg3 = req3["body"]["messages"][1]["content"]
        check("after-repeat uses AI source with repeat context", r.status_code == 200 and d.get("source") == "ai"
              and "practiced repeating the corrected sentence" in user_msg3, (d, user_msg3))

        # 3) closing + repeat intent never call the LLM
        before = len(MockHandler.requests)
        r = client.post("/ai/tutor", json={"text": "Yes", "level": 4, "teacher": "alex", "last_prompt": "Tell me about your role."})
        d = r.json()
        check("short-answer nudge handled by rules", d.get("source") == "rule" and d.get("advance") is False
              and "full sentence" in " ".join(d["lines"]).lower(), d)
        r = client.post("/ai/tutor", json={"text": "bye", "level": 4, "teacher": "alex"})
        d = r.json()
        check("closing handled by rules (wrap_up)", r.status_code == 200 and d.get("wrap_up") is True and d.get("source") == "rule", d)
        r = client.post("/ai/tutor", json={"text": "Please repeat that", "level": 4, "last_prompt": "Tell me about your role."})
        d = r.json()
        check("repeat intent handled by rules", d.get("advance") is False and "Tell me about your role." in d["lines"][-1], d)
        r = client.post("/ai/tutor", json={"text": "What does resume mean?", "level": 4})
        d = r.json()
        check("vocabulary meaning question handled by rules", d.get("source") == "rule" and "resume" in " ".join(d["lines"]).lower(), d)
        check("no LLM calls for rule-handled intents", len(MockHandler.requests) == before, len(MockHandler.requests))

        # 4) LLM HTTP 500 -> silent fallback to rules
        r = client.post("/ai/tutor", json={"text": "FAILMOCK I am working on a new project with my team.", "level": 3, "teacher": "alex"})
        d = r.json()
        check("LLM 500 falls back to rule engine", r.status_code == 200 and d.get("source") == "rule" and len(d.get("lines", [])) >= 1
              and d.get("advance") is True, d)
        check("fallback attempted the LLM once", len(MockHandler.requests) == before + 1, len(MockHandler.requests))

        # 5) LLM unreachable -> silent fallback, fast
        mock.shutdown()
        mock.server_close()
        t0 = time.time()
        r = client.post("/ai/tutor", json={"text": "I appreciate your feedback and I will act on it.", "level": 3, "teacher": "alex"})
        dt = time.time() - t0
        d = r.json()
        check("unreachable LLM falls back to rules", r.status_code == 200 and d.get("source") == "rule" and len(d.get("lines", [])) >= 1 and dt < 2.5, (dt, d))
        client.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except Exception:
            proc.kill()
        try:
            mock.shutdown()
        except Exception:
            pass
    print("\n=== AI PROVIDER PATH: %d passed, %d failed ===" % (PASSED, len(FAILED)))
    for f in FAILED:
        print(" -", f)


if __name__ == "__main__":
    main()
    sys.exit(1 if FAILED else 0)
