"""End-to-end API test for the LINGORA AI backend (no external services needed).

Run from the lingora/ project root:
    PYTHONPATH=build/pydeps:backend python3 backend/tests/test_api.py

Uses a throw-away SQLite database and the built-in rule-based tutor engine.
"""
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "backend"))

TMP_DB = os.path.join(tempfile.mkdtemp(prefix="lingora_test_"), "lingora_test.db")
os.environ.update({
    "DATABASE_URL": "sqlite:///" + TMP_DB,
    "JWT_SECRET": "test-secret-not-for-production",
    "ADMIN_EMAIL": "admin@lingora.test",
    "ADMIN_PASSWORD": "AdminPass123!",
    "ADMIN_NAME": "LINGORA Admin",
    "DEBUG_OTP": "1",
    "ALLOW_DEMO_SUBSCRIPTION_VERIFY": "1",
    "FREE_DAILY_CONVERSATION_STARTS": "3",
    "FREE_DAILY_CONVERSATION_MESSAGES": "6",
    "OPENAI_API_KEY": "",
    "GOOGLE_PLAY_ACCESS_TOKEN": "",
    "GOOGLE_CLIENT_ID": "",
})

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASSED, FAILED = 0, []


def check(name, cond, extra=""):
    global PASSED
    if cond:
        PASSED += 1
    else:
        FAILED.append(name + ((" :: " + str(extra)[:400]) if extra else ""))
        print("FAIL:", name, extra)


def body_of(resp):
    try:
        return resp.json()
    except Exception:
        return {"_raw": resp.text[:300]}


def auth(token):
    return {"Authorization": "Bearer " + token}


with TestClient(app) as c:
    # ------------------------------------------------------------------ meta
    r = c.get("/")
    check("root service name", r.status_code == 200 and body_of(r).get("service") == "LINGORA AI API", r.text)
    r = c.get("/health")
    check("health ok", r.status_code == 200 and body_of(r).get("status") == "ok", r.text)

    # ------------------------------------------------------------------ auth validation
    r = c.get("/user/profile")
    check("profile requires auth", r.status_code == 401, r.text)
    r = c.post("/auth/register", json={"name": "NoContact", "password": "password1"})
    check("register needs email or phone", r.status_code == 422, r.text)
    r = c.post("/auth/register", json={"name": "BadEmail", "email": "not-an-email", "password": "password1"})
    check("register rejects bad email", r.status_code == 422, r.text)
    r = c.post("/auth/register", json={"name": "ShortPw", "email": "short@example.com", "password": "123"})
    check("register rejects short password", r.status_code == 422 and str(body_of(r).get("detail", "")).startswith("Invalid input"), r.text)
    r = c.post("/auth/register", json={"name": "BadPhone", "phone": "12ab", "password": "password1"})
    check("register rejects bad phone", r.status_code == 422, r.text)
    r = c.post("/auth/login", json={})
    check("login validation error is friendly", r.status_code == 422 and str(body_of(r).get("detail", "")).startswith("Invalid input"), r.text)

    # ------------------------------------------------------------------ register / login
    r = c.post("/auth/register", json={"name": "Alice Sharma", "email": "Alice@Example.com", "password": "Secret123!"})
    check("register alice", r.status_code == 200, r.text)
    d = body_of(r)
    alice_token, alice_id = d.get("access_token"), (d.get("user") or {}).get("id")
    check("register returns token + normalized email", bool(alice_token) and d["user"]["email"] == "alice@example.com" and d["user"]["role"] == "user", d)
    check("default profile", d["profile"]["level"]["id"] == 1 and d["profile"]["level"]["name"] == "Beginner"
          and d["profile"]["teacher"] == "alex" and d["profile"]["daily_target_minutes"] == 30
          and d["profile"]["subscription"]["plan"] == "free" and d["profile"]["hindi_explanations"] is False, d.get("profile"))

    r = c.post("/auth/register", json={"name": "Alice Dup", "email": "alice@example.com", "password": "Secret123!"})
    check("duplicate email 409", r.status_code == 409, r.text)

    r = c.post("/auth/login", json={"email": "alice@example.com", "password": "wrong-pass"})
    check("login wrong password 401", r.status_code == 401, r.text)
    r = c.post("/auth/login", json={"email": "  ALICE@example.com ", "password": "Secret123!"})
    check("login by email (case/space tolerant)", r.status_code == 200 and "access_token" in body_of(r), r.text)
    r = c.post("/auth/login", json={"phone": "+919876543210", "password": "x"})
    check("login unknown phone 401", r.status_code == 401, r.text)

    r = c.get("/user/profile", headers=auth(alice_token))
    d = body_of(r)
    check("get profile", r.status_code == 200 and d["user"]["name"] == "Alice Sharma" and d["user"]["id"] == alice_id, d)
    r = c.get("/user/profile", headers=auth("not.a.jwt"))
    check("bad token 401", r.status_code == 401, r.text)

    # phone register + phone login
    r = c.post("/auth/register", json={"name": "Phone User", "phone": "+91 98765-43210", "password": "PhonePass1!"})
    d = body_of(r)
    check("register by phone (normalized)", r.status_code == 200 and d["user"]["phone"] == "+919876543210" and d["user"]["auth_provider"] == "email", d)
    r = c.post("/auth/login", json={"phone": "+919876543210", "password": "PhonePass1!"})
    check("login by phone", r.status_code == 200 and "access_token" in body_of(r), r.text)
    r = c.post("/auth/register", json={"name": "Phone Dup", "phone": "+919876543210", "password": "PhonePass1!"})
    check("duplicate phone 409", r.status_code == 409, r.text)

    # OTP login (dev mode)
    r = c.post("/auth/otp/request", json={"phone": "9876543211"})
    d = body_of(r)
    check("otp request returns dev code", r.status_code == 200 and d.get("sent") is True and len(str(d.get("dev_code", ""))) == 6, d)
    code = d.get("dev_code")
    r = c.post("/auth/otp/verify", json={"phone": "9876543211", "code": "000000" if code != "000000" else "111111", "name": "Otp User"})
    check("otp wrong code 401", r.status_code == 401, r.text)
    r = c.post("/auth/otp/verify", json={"phone": "9876543211", "code": code, "name": "Otp User"})
    d = body_of(r)
    check("otp verify creates phone user", r.status_code == 200 and d["user"]["auth_provider"] == "phone" and d["user"]["phone"] == "9876543211", d)
    otp_token = d.get("access_token")
    r = c.post("/auth/otp/verify", json={"phone": "9876543211", "code": code})
    check("otp is single-use", r.status_code == 401, r.text)
    r = c.post("/auth/otp/request", json={"phone": "123"})
    check("otp bad phone 422", r.status_code == 422, r.text)

    r = c.post("/auth/google", json={"id_token": "x" * 20})
    check("google login needs server GOOGLE_CLIENT_ID", r.status_code in (422, 503), r.text)

    # ------------------------------------------------------------------ profile updates
    upd = {"name": "Alice S.", "teacher": "sophia", "level": 3, "accent": "en-GB", "voice_speed": 1.25,
           "hindi_explanations": True, "daily_target_minutes": 45, "reminder_enabled": False,
           "reminder_time": "08:30", "theme": "dark"}
    r = c.put("/user/profile", json=upd, headers=auth(alice_token))
    d = body_of(r)
    p = d.get("profile") or {}
    check("update profile all fields", r.status_code == 200 and d["user"]["name"] == "Alice S."
          and p.get("teacher") == "sophia" and p.get("level", {}).get("id") == 3 and p.get("accent") == "en-GB"
          and abs(p.get("voice_speed", 0) - 1.25) < 1e-9 and p.get("hindi_explanations") is True
          and p.get("daily_target_minutes") == 45 and p.get("reminder_enabled") is False
          and p.get("reminder_time") == "08:30" and p.get("theme") == "dark", d)
    for bad in ({"teacher": "robot"}, {"accent": "fr-FR"}, {"reminder_time": "25:99"}, {"theme": "neon"},
                {"level": 9}, {"voice_speed": 9}, {"daily_target_minutes": 2}, {"name": "   "}):
        r = c.put("/user/profile", json=bad, headers=auth(alice_token))
        check("profile rejects " + str(bad), r.status_code == 422, r.text)
    r = c.put("/user/profile", json={"teacher": "alex", "level": 3, "accent": "en-US", "hindi_explanations": False, "theme": "light"}, headers=auth(alice_token))
    d = body_of(r)
    check("profile revert some fields", r.status_code == 200 and d["profile"]["teacher"] == "alex" and d["profile"]["daily_target_minutes"] == 45
          and d["profile"]["reminder_time"] == "08:30" and d["profile"]["theme"] == "light", d)

    # ------------------------------------------------------------------ assessment
    r = c.post("/assessment/start")
    check("assessment start needs auth", r.status_code == 401, r.text)
    r = c.post("/assessment/start", headers=auth(alice_token))
    d = body_of(r)
    sid = d.get("session_id")
    check("assessment start gives 10 questions", r.status_code == 200 and len(d.get("questions", [])) == 10 and d.get("total") == 10
          and all("answer" not in q for q in d["questions"]) and bool(sid), d)

    # Bob tries to submit Alice's session
    r = c.post("/auth/register", json={"name": "Bob Verma", "email": "bob@example.com", "password": "BobPass123!"})
    d = body_of(r)
    bob_token, bob_id = d.get("access_token"), d.get("user", {}).get("id")
    check("register bob", r.status_code == 200 and bool(bob_token), d)
    r = c.post("/assessment/submit", json={"session_id": sid, "answers": [1, 2, 1, 1, 2, 2, 2, 1, 0, 3]}, headers=auth(bob_token))
    check("assessment session owned by another user 403", r.status_code == 403, r.text)

    r = c.post("/assessment/submit", json={"session_id": sid, "answers": [1, 2, 1, 1, 2, 2, 2, 1, 0, 3]}, headers=auth(alice_token))
    d = body_of(r)
    check("assessment all correct -> Professional (5)", r.status_code == 200 and d.get("score") == 10 and d["level"]["name"] == "Professional"
          and d["level"]["id"] == 5 and d["profile"]["level"]["id"] == 5 and len(d["review"]) == 10, d)

    r = c.post("/assessment/start", headers=auth(alice_token))
    sid = body_of(r).get("session_id")
    r = c.post("/assessment/submit", json={"session_id": sid, "answers": [0, 0, 0, 0, 0, 0, 0, 0, 1, 0]}, headers=auth(alice_token))
    d = body_of(r)
    check("assessment score 0 -> Beginner (1)", r.status_code == 200 and d["score"] == 0 and d["level"]["id"] == 1 and d["profile"]["level"]["id"] == 1, d)

    r = c.post("/assessment/start", headers=auth(alice_token))
    sid = body_of(r).get("session_id")
    # 5 correct answers (questions 1-5), 5 wrong (0 for 6-10): score 5 -> Intermediate (3)
    r = c.post("/assessment/submit", json={"session_id": sid, "answers": [1, 2, 1, 1, 2, 0, 0, 0, 1, 0]}, headers=auth(alice_token))
    d = body_of(r)
    check("assessment score 5 -> Intermediate (3)", r.status_code == 200 and d["score"] == 5 and d["level"]["name"] == "Intermediate"
          and d["profile"]["level"]["id"] == 3, d)
    check("assessment review flags", d["review"][0]["correct"] is True and d["review"][5]["correct"] is False and d["review"][5]["correct_answer"] == 2, d.get("review"))

    # ------------------------------------------------------------------ conversation
    r = c.post("/conversation/start")
    check("conversation start needs auth", r.status_code == 401, r.text)
    r = c.post("/conversation/start", json={"module_id": "does-not-exist"}, headers=auth(alice_token))
    check("conversation unknown module 404", r.status_code == 404, r.text)
    r = c.post("/conversation/start", json={"module_id": "interview"}, headers=auth(alice_token))
    d = body_of(r)
    cid = d.get("conversation_id")
    check("conversation start (interview)", r.status_code == 200 and bool(cid) and d["module"]["id"] == "interview" and d["teacher"]["slug"] == "alex"
          and d["level"] == 3 and bool(d["greeting"]) and bool(d["first_prompt"]) and d["plan"] == "free", d)
    first_prompt = d.get("first_prompt")

    r = c.post("/conversation/message", json={"text": "hi"}, headers=auth(alice_token))
    check("conversation message needs conversation_id", r.status_code == 422, r.text)
    r = c.post("/conversation/message", json={"conversation_id": 999999, "text": "hello"}, headers=auth(alice_token))
    check("conversation message unknown conversation 404", r.status_code == 404, r.text)
    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "hello"}, headers=auth(bob_token))
    check("conversation message other user's conversation 404", r.status_code == 404, r.text)

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "I am agree", "is_voice": True, "confidence": 0.92}, headers=auth(alice_token))
    d = body_of(r)
    corr = d.get("correction") or {}
    issue = (corr.get("issues") or [{}])[0]
    check("talk msg1 'I am agree' corrected", r.status_code == 200 and corr.get("corrected") == "I agree." and corr.get("changed") is True
          and corr.get("clean") is False and issue.get("rule") == "agree_verb" and issue.get("wrong") == "I am agree"
          and issue.get("right") == "I agree" and bool(issue.get("why")) and bool(issue.get("hindi")) and bool(issue.get("practice")), d)
    check("talk msg1 reply has practice + lines", bool((d.get("reply") or {}).get("practice")) and len((d.get("reply") or {}).get("lines", [])) >= 2
          and d.get("turn") == 1 and d.get("corrections") == 1, d.get("reply"))

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "Today I am going office"}, headers=auth(alice_token))
    d = body_of(r)
    corr = d.get("correction") or {}
    check("talk msg2 'Today I am going office' corrected", r.status_code == 200 and corr.get("corrected") == "Today I am going to the office."
          and any(i["rule"] == "going_to_place" for i in corr.get("issues", [])) and d.get("turns") == 2 and d.get("corrections") == 2, d)

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "Yes"}, headers=auth(alice_token))
    d = body_of(r)
    check("talk msg3 short answer nudged (no advance)", r.status_code == 200 and d["correction"]["clean"] is True
          and d["reply"]["advance"] is False and "full sentence" in " ".join(d["reply"]["lines"]).lower(), d)

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "Please repeat that"}, headers=auth(alice_token))
    d = body_of(r)
    check("talk msg4 repeat intent asks again", r.status_code == 200 and d["reply"]["advance"] is False
          and "question again" in " ".join(d["reply"]["lines"]).lower(), d)

    clean_text = "I am working on a new project with my team and I enjoy it."
    r = c.post("/conversation/message", json={"conversation_id": cid, "text": clean_text}, headers=auth(alice_token))
    d = body_of(r)
    lines = d["reply"]["lines"]
    check("talk msg5 clean answer advances with next prompt", r.status_code == 200 and d["correction"]["clean"] is True
          and d["correction"]["issues"] == [] and d["reply"]["advance"] is True and d["reply"]["source"] == "rule"
          and len(lines) >= 2 and lines[-1] != first_prompt and any("team" in l.lower() for l in lines), d)
    check("talk msg5 no correction increments", d.get("corrections") == 2 and d.get("turns") == 5, d)

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "bye"}, headers=auth(alice_token))
    d = body_of(r)
    check("talk msg6 'bye' wraps up and ends conversation", r.status_code == 200 and d["reply"]["wrap_up"] is True
          and d["reply"]["advance"] is False and d["ended"] is True and d["correction"]["clean"] is True, d)

    r = c.post("/conversation/message", json={"conversation_id": cid, "text": "hello again"}, headers=auth(alice_token))
    check("message after auto-end 409", r.status_code == 409, r.text)

    r = c.post("/conversation/end", json={"conversation_id": cid}, headers=auth(alice_token))
    d = body_of(r)
    check("conversation end (already ended) returns summary", r.status_code == 200 and d.get("already_ended") is True
          and d["summary"]["id"] == cid and d["summary"]["turns"] == 6 and d["summary"]["corrections"] == 2
          and d["summary"]["ended_at"] and d["summary"]["seconds"] >= 1 and d["minutes_awarded"] >= 0.1, d)
    r = c.post("/conversation/end", json={"conversation_id": cid}, headers=auth(alice_token))
    check("conversation end idempotent", r.status_code == 200 and body_of(r).get("already_ended") is True, r.text)
    r = c.post("/conversation/end", json={"conversation_id": cid}, headers=auth(bob_token))
    check("conversation end other user 404", r.status_code == 404, r.text)

    # progress after conversation
    r = c.get("/learning/progress", headers=auth(alice_token))
    d = body_of(r)
    check("progress after conversation", r.status_code == 200 and d["minutes_today"] > 0 and d["plan_split"]["conversation"] > 0
          and d["done"]["conversation"] > 0 and d["done"]["professional"] > 0 and d["streak_days"] == 1
          and sum(d["plan_split"].values()) == d["target_minutes"] == 45 and len(d["week"]) == 7, d)
    check("progress scores grammar computed", d["scores"]["grammar"] is not None and d["scores"]["fluency"] is not None
          and d["scores"]["turns"] == 6 and d["scores"]["clean_turns"] == 4, d.get("scores"))

    # free message limit (6/day): 6 used today already
    r = c.post("/conversation/start", json={}, headers=auth(alice_token))
    d = body_of(r)
    cid_b = d.get("conversation_id")
    check("conversation start free 2nd (free conversation)", r.status_code == 200 and d["module"]["name"] == "Free Conversation"
          and d["module_id"] is None and d["prompts_remaining"] == 7, d)
    r = c.post("/conversation/message", json={"conversation_id": cid_b, "text": "I like learning English every day."}, headers=auth(alice_token))
    check("free daily message limit 402", r.status_code == 402, r.text)
    check("free limit message mentions Premium", "Premium" in str(body_of(r).get("detail", "")), r.text)

    r = c.post("/conversation/start", json={}, headers=auth(alice_token))
    d = body_of(r)
    cid_c = d.get("conversation_id")
    check("conversation start free 3rd ok", r.status_code == 200 and bool(cid_c), d)
    r = c.post("/conversation/start", json={}, headers=auth(alice_token))
    check("free daily conversation start limit 402", r.status_code == 402, r.text)

    # ------------------------------------------------------------------ subscription
    r = c.get("/subscription/plans")
    d = body_of(r)
    plans = {p["id"]: p for p in d.get("plans", [])}
    check("subscription plans", r.status_code == 200 and set(plans) == {"free", "premium"} and plans["free"]["price_inr"] == 0
          and plans["premium"]["price_inr"] > 0 and plans["premium"]["product_ids"], d)

    r = c.get("/user/profile", headers=auth(alice_token))
    alice_level3 = body_of(r)["profile"]["level"]["id"]
    check("alice still level 3 before talk", alice_level3 == 3, alice_level3)

    verify_url = "/subscription/verify"
    r = c.post(verify_url, json={"provider": "demo", "purchase_token": "demo-lingora-premium-0001", "product_id": "lingora_premium_monthly"})
    check("subscription verify needs auth", r.status_code == 401, r.text)
    r = c.post(verify_url, json={"provider": "demo", "purchase_token": "demo-lingora-premium-0001", "product_id": "unknown_product"}, headers=auth(alice_token))
    check("subscription unknown product 422", r.status_code == 422, r.text)
    r = c.post(verify_url, json={"provider": "demo", "purchase_token": "short", "product_id": "lingora_premium_monthly"}, headers=auth(alice_token))
    check("subscription demo token format 400", r.status_code == 400, r.text)
    r = c.post(verify_url, json={"provider": "play", "purchase_token": "real-play-token-0001", "product_id": "lingora_premium_monthly"}, headers=auth(alice_token))
    check("play verification without credentials 503", r.status_code == 503, r.text)
    r = c.post(verify_url, json={"provider": "stripe", "purchase_token": "demo-lingora-premium-0001", "product_id": "lingora_premium_monthly"}, headers=auth(alice_token))
    check("subscription unknown provider 422", r.status_code == 422, r.text)

    r = c.post(verify_url, json={"provider": "demo", "purchase_token": "demo-lingora-premium-0001", "product_id": "lingora_premium_monthly"}, headers=auth(alice_token))
    d = body_of(r)
    check("subscription demo verify -> premium active", r.status_code == 200 and d["subscription"]["plan"] == "premium"
          and d["subscription"]["status"] == "active" and d["demo_verification"] is True and d["verified"] is False
          and bool(d["subscription"]["expires_at"]) and d["plan"]["id"] == "premium", d)
    r = c.get("/user/profile", headers=auth(alice_token))
    check("profile shows premium", body_of(r)["profile"]["subscription"]["plan"] == "premium", body_of(r))
    sub_id = d["subscription"].get("id") or d.get("subscription_id") or d.get("id")
    if not sub_id:
        r = c.get("/learning/history", headers=auth(alice_token))
        # fall back: find active premium subscription id via admin later

    r = c.post(verify_url, json={"provider": "demo", "purchase_token": "demo-lingora-premium-0001", "product_id": "lingora_premium_monthly"}, headers=auth(bob_token))
    check("same purchase token on another account 409", r.status_code == 409, r.text)

    # premium lifts limits: existing conversation B accepts a message now
    r = c.post("/conversation/message", json={"conversation_id": cid_b, "text": "I like learning English every day.", "is_voice": False}, headers=auth(alice_token))
    d = body_of(r)
    check("premium lifts message limit", r.status_code == 200 and d["correction"]["clean"] is True and d["reply"]["advance"] is True, d)
    r = c.post("/conversation/start", json={}, headers=auth(alice_token))
    d = body_of(r)
    cid_d = d.get("conversation_id")
    check("premium lifts conversation start limit", r.status_code == 200 and bool(cid_d) and d.get("plan") == "premium", d)
    # short-answer at premium/level 3 still nudges; then make answer clean & end
    r = c.post("/conversation/message", json={"conversation_id": cid_d, "text": "I would like to improve my presentation skills because I lead weekly client calls."}, headers=auth(alice_token))
    d = body_of(r)
    check("premium conversation clean answer", r.status_code == 200 and d["correction"]["clean"] is True and d["reply"]["advance"] is True, d)
    r = c.post("/conversation/end", json={"conversation_id": cid_d, "reason": "user_left"}, headers=auth(alice_token))
    d = body_of(r)
    check("conversation end live session awards minutes", r.status_code == 200 and d["summary"]["ended_reason"] == "user_left"
          and d["summary"]["ended_at"] and d["minutes_awarded"] >= 0.1 and "already_ended" not in d, d)

    # ------------------------------------------------------------------ correction analyzer
    cases = [
        ("I am agree", "I agree."),
        ("He don't know", "He doesn't know."),
        ("I didn't went", "I didn't go."),
        ("Myself Pawan", "My name is Pawan."),
        ("I am having a doubt", "I have a question."),
        ("I reached to office", "I reached the office."),
        ("Today I am going office", "Today I am going to the office."),
        ("She don't likes coffee", "She doesn't like coffee."),
        ("I have went there", "I have gone there."),
        ("One of my friend is here", "One of my friends is here."),
        ("Please give me informations", "Please give me information."),
        ("He is having a car", "He has a car."),
        ("I am knowing the answer", "I know the answer."),
        ("I can able to speak English", "I can speak English."),
        ("Let's discuss about the project", "Let's discuss the project."),
        ("What is your good name", "What is your name?"),
        ("i dont know", "I don't know."),
    ]
    for src, want in cases:
        r = c.post("/correction/analyze", json={"text": src}, headers=auth(alice_token))
        d = body_of(r)
        issues = d.get("issues") or []
        card = d.get("card") or {}
        ok = (r.status_code == 200 and d.get("original") == src and d.get("corrected") == want and d.get("clean") is False
              and d.get("changed") is True and len(issues) >= 1
              and card.get("original_sentence") == src and card.get("correct_sentence") == want
              and bool(card.get("what_was_wrong")) and bool(card.get("simple_explanation")) and bool(card.get("practice_sentence"))
              and all(i.get("wrong") and i.get("right") and i.get("why") and i.get("hindi") and i.get("practice") for i in issues))
        check("correction '%s' -> '%s'" % (src, want), ok, d)
    r = c.post("/correction/analyze", json={"text": "I work in an office in Bengaluru."}, headers=auth(alice_token))
    d = body_of(r)
    check("correction clean sentence untouched", r.status_code == 200 and d["clean"] is True and d["issues"] == [] and d["changed"] is False
          and d["corrected"] == "I work in an office in Bengaluru.", d)
    r = c.post("/correction/analyze", json={"text": ""}, headers=auth(alice_token))
    check("correction empty text 422", r.status_code == 422, r.text)
    r = c.post("/correction/analyze", json={"text": "I am agree"}, headers=auth(bob_token))
    check("correction works for bob", r.status_code == 200 and body_of(r)["corrected"] == "I agree.", r.text)

    # ------------------------------------------------------------------ pronunciation
    target = "I reached the office early to prepare for the meeting."
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": "I reached the office early to prepare for the meeting", "seconds": 6.5}, headers=auth(alice_token))
    d = body_of(r)
    check("pronunciation perfect match score 100", r.status_code == 200 and d["accuracy"] == 100 and d["pronunciation_score"] == 100
          and d["matched_words"] == 10 and d["target_word_count"] == 10 and d["score"] == round(0.65 * 100 + 0.35 * d["fluency"]) and d["score"] < 100
          and d["wpm"] == round(10 / 6.5 * 60) and 0 <= d["fluency"] <= 100
          and "not a certified phonetic analysis" in d["note"].lower() and "estimate" in d["estimate_note"].lower()
          and isinstance(d.get("id"), int) and d.get("level") == 3 and len(d.get("words", [])) == 10
          and all(w["hit"] for w in d["words"]), d)
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": "I reach office early prepare meeting", "seconds": 4}, headers=auth(alice_token))
    d = body_of(r)
    hit_count = sum(1 for w in d.get("words", []) if w["hit"])
    check("pronunciation partial match lowers accuracy", r.status_code == 200 and 0 < d["accuracy"] < 100 and d["matched_words"] == hit_count
          and d["wpm"] == round(len(d["spoken"].split()) / 4 * 60) and d["score"] < 100, d)
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": "uh I reached the office early to prepare for the meeting", "seconds": 9}, headers=auth(alice_token))
    d = body_of(r)
    check("pronunciation filler counted + speed differs", r.status_code == 200 and d["accuracy"] == 100 and d["filler_count"] == 1
          and d["wpm"] == round(11 / 9 * 60) and d["fluency"] < 100, d)
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": "I reached the office"}, headers=auth(alice_token))
    d = body_of(r)
    check("pronunciation without seconds has no wpm", r.status_code == 200 and d["wpm"] is None and d["accuracy"] == 40, d)
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": ""}, headers=auth(alice_token))
    d = body_of(r)
    check("pronunciation empty spoken scores 0", r.status_code == 200 and d["accuracy"] == 0 and d["matched_words"] == 0, d)
    r = c.post("/pronunciation/analyze", json={"target": target, "spoken": "x"}, headers=auth(bob_token))
    check("pronunciation bob works", r.status_code == 200 and body_of(r)["accuracy"] == 0, r.text)
    r = c.post("/pronunciation/analyze", json={"target": ""}, headers=auth(alice_token))
    check("pronunciation needs target", r.status_code == 422, r.text)

    # progress minutes buckets updated
    r = c.get("/learning/progress", headers=auth(alice_token))
    d = body_of(r)
    check("progress granular buckets after pron/grammar", d["done"]["pronunciation"] > 0 and d["done"]["grammar"] > 0
          and d["scores"]["pronunciation"] is not None and d["week"][-1]["day"] == d["date"] and d["week"][-1]["minutes"] == d["minutes_today"], d)
    check("progress note is honest", "coaching estimates" in d["note"].lower(), d.get("note"))

    r = c.post("/learning/progress", json={"bucket": "speaking", "minutes": 5}, headers=auth(alice_token))
    d = body_of(r)
    check("progress POST alias 'speaking' -> conversation", r.status_code == 200 and d["done"]["conversation"] >= 5, d)
    before = d["done"]["pronunciation"]
    r = c.post("/learning/progress", json={"bucket": "pronunciation", "minutes": 2.5}, headers=auth(alice_token))
    d = body_of(r)
    check("progress POST custom minutes", r.status_code == 200 and abs(d["done"]["pronunciation"] - (before + 2.5)) < 1e-6, d)
    r = c.post("/learning/progress", json={"bucket": "bogus", "minutes": 5}, headers=auth(alice_token))
    check("progress POST bad bucket 422", r.status_code == 422, r.text)
    r = c.post("/learning/progress", json={"bucket": "vocab", "minutes": -1}, headers=auth(alice_token))
    check("progress POST negative minutes 422", r.status_code == 422, r.text)
    r = c.post("/learning/progress", json={"bucket": "vocab", "minutes": 5, "day": "20-12-2026"}, headers=auth(alice_token))
    check("progress POST bad day 422", r.status_code == 422, r.text)

    # ------------------------------------------------------------------ vocabulary
    r = c.get("/vocabulary", headers=auth(alice_token))
    d = body_of(r)
    check("vocabulary catalog 48", r.status_code == 200 and d["total"] == 48 and len(d["items"]) == 48
          and d["mastered"] == 0 and d["new"] == 48 and d["items"][0]["word"] == "resume" and d["items"][0]["status"] == "new"
          and d["items"][0]["hindi"] and d["items"][0]["example"], d)
    r = c.post("/vocabulary/1/status", json={"status": "mastered"}, headers=auth(alice_token))
    d = body_of(r)
    check("vocab mark mastered", r.status_code == 200 and d["status"] == "mastered" and d["word"] == "resume", d)
    r = c.post("/vocabulary/2/status", json={"status": "learning"}, headers=auth(alice_token))
    check("vocab mark learning", r.status_code == 200 and body_of(r)["status"] == "learning", r.text)
    r = c.get("/vocabulary?status=mastered", headers=auth(alice_token))
    d = body_of(r)
    check("vocab filter mastered", r.status_code == 200 and d["count"] == 1 and d["items"][0]["word"] == "resume" and d["mastered"] == 1, d)
    r = c.get("/vocabulary?status=learning", headers=auth(alice_token))
    check("vocab filter learning", body_of(r)["count"] == 1 and body_of(r)["learning"] == 1, r.text)
    r = c.get("/vocabulary?search=RESUME", headers=auth(alice_token))
    check("vocab search word", body_of(r)["count"] == 1 and body_of(r)["count"] == 1, r.text)
    r = c.get("/vocabulary?search=summary", headers=auth(alice_token))
    check("vocab search meaning", body_of(r)["count"] >= 1 and any(i["word"] == "resume" for i in body_of(r)["items"]), r.text)
    r = c.post("/vocabulary/3/status", json={"status": "new"}, headers=auth(alice_token))
    check("vocab set new", r.status_code == 200 and body_of(r)["status"] == "new", r.text)
    r = c.post("/vocabulary/1/status", json={"status": "new"}, headers=auth(alice_token))
    d = body_of(r)
    check("vocab unset mastered", r.status_code == 200 and d["status"] == "new", d)
    r = c.get("/vocabulary?status=mastered", headers=auth(alice_token))
    check("vocab mastered count back to 0", body_of(r)["count"] == 0, r.text)
    r = c.post("/vocabulary/1/status", json={"status": "mastered"}, headers=auth(alice_token))
    r = c.post("/vocabulary/2/status", json={"status": "learning"}, headers=auth(alice_token))
    r = c.post("/vocabulary/1/status", json={"status": "mastered"}, headers=auth(alice_token))
    check("vocab re-mark mastered idempotent", r.status_code == 200, r.text)
    r = c.post("/vocabulary/999/status", json={"status": "mastered"}, headers=auth(alice_token))
    check("vocab unknown word 404", r.status_code == 404, r.text)
    r = c.post("/vocabulary/1/status", json={"status": "done"}, headers=auth(alice_token))
    check("vocab invalid status 422", r.status_code == 422, r.text)
    r = c.get("/vocabulary", headers=auth(bob_token))
    check("vocab status is per-user", body_of(r)["mastered"] == 0 and body_of(r)["new"] == 48, r.text)

    # progress reflects vocab
    r = c.get("/learning/progress", headers=auth(alice_token))
    d = body_of(r)
    check("progress vocabulary counts/scores", d["vocabulary"] == {"mastered": 1, "learning": 1, "total": 48}
          and d["scores"]["vocabulary"] is not None, d.get("vocabulary"))

    # ------------------------------------------------------------------ history
    r = c.get("/learning/history", headers=auth(alice_token))
    d = body_of(r)
    check("history payload", r.status_code == 200 and len(d.get("conversations", [])) >= 4 and len(d.get("corrections", [])) >= 20
          and len(d.get("pronunciation", [])) >= 5 and d["counts"]["conversations"] >= 4
          and d["counts"]["corrections"] == len(d["corrections"]) and all("hindi" not in i for row in d["corrections"] for i in row["issues"]), d if r.status_code != 200 else {k: (len(v) if isinstance(v, list) else v) for k, v in d.items()})
    conv_hist = d.get("conversations", [])
    check("history conversation summary fields", conv_hist and {"id", "module", "teacher", "started_at", "turns", "corrections", "seconds", "ended_at"} <= set(conv_hist[0]), conv_hist[:1])
    r = c.get("/learning/history?limit=2", headers=auth(alice_token))
    d = body_of(r)
    check("history limit respected", len(d["conversations"]) == 2 and len(d["corrections"]) == 2, {k: len(v) for k, v in d.items() if isinstance(v, list)})
    r = c.get("/learning/history?limit=0", headers=auth(alice_token))
    check("history bad limit 422", r.status_code == 422, r.text)

    # ------------------------------------------------------------------ /ai/tutor (public, used by APK)
    r = c.post("/ai/tutor", json={"text": "I am working on a new project with my team and I enjoy it.", "level": 3, "teacher": "sophia", "module": "interview"})
    d = body_of(r)
    check("ai/tutor clean reply", r.status_code == 200 and isinstance(d.get("lines"), list) and len(d["lines"]) >= 1
          and d.get("advance") is True and d.get("wrap_up") is False and d.get("source") == "rule"
          and d["correction"]["clean"] is True and d["correction"]["corrected"] == "I am working on a new project with my team and I enjoy it.", d)
    r = c.post("/ai/tutor", json={"text": "I am agree", "level": 3, "teacher": "alex"})
    d = body_of(r)
    check("ai/tutor returns correction issues", r.status_code == 200 and d["correction"]["corrected"] == "I agree." and len(d["correction"]["issues"]) == 1
          and d["correction"]["issues"][0]["rule"] == "agree_verb", d)
    r = c.post("/ai/tutor", json={"text": "I agree.", "level": 3, "teacher": "alex", "after_correction": True})
    d = body_of(r)
    check("ai/tutor after_correction ack", r.status_code == 200 and len(d["lines"]) >= 1 and d["advance"] is True and d["correction"]["clean"] is True, d)
    r = c.post("/ai/tutor", json={"text": "I agree.", "level": 3, "after_repeat": True, "repeated_well": False})
    d = body_of(r)
    check("ai/tutor after_repeat bad ack", r.status_code == 200 and len(d["lines"]) >= 1 and any(k in d["lines"][0].lower() for k in ("no problem", "keep that sentence in mind")), d)
    r = c.post("/ai/tutor", json={"text": "Please repeat that", "level": 2, "last_prompt": "What do you do for work?"})
    d = body_of(r)
    check("ai/tutor repeat asks again with last prompt", r.status_code == 200 and "What do you do for work?" in d["lines"][-1] and d["advance"] is False, d)
    r = c.post("/ai/tutor", json={"text": "bye", "level": 2})
    d = body_of(r)
    check("ai/tutor closing wraps up", r.status_code == 200 and d["wrap_up"] is True and d["advance"] is False, d)
    r = c.post("/ai/tutor", json={"text": "What does resume mean?", "level": 2})
    d = body_of(r)
    check("ai/tutor meaning question", r.status_code == 200 and "resume" in " ".join(d["lines"]).lower() and d["advance"] is False, d)
    r = c.post("/ai/tutor", json={"text": "Yes", "level": 2})
    d = body_of(r)
    check("ai/tutor short answer nudge", r.status_code == 200 and d["advance"] is False and "full sentence" in " ".join(d["lines"]).lower(), d)
    r = c.post("/ai/tutor", json={"text": "Hello there", "teacher": "robot"})
    check("ai/tutor invalid teacher 422", r.status_code == 422, r.text)
    r = c.post("/ai/tutor", json={"text": "Hello there", "module": "nope"})
    check("ai/tutor invalid module 422", r.status_code == 422, r.text)
    r = c.post("/ai/tutor", json={"text": "Hello there", "level": 9})
    check("ai/tutor invalid level 422", r.status_code == 422, r.text)

    # ------------------------------------------------------------------ admin RBAC + dashboard
    r = c.post("/auth/login", json={"email": "admin@lingora.test", "password": "AdminPass123!"})
    d = body_of(r)
    admin_token = d.get("access_token")
    check("bootstrap admin login", r.status_code == 200 and d["user"]["role"] == "admin" and bool(admin_token), d)

    r = c.get("/admin/stats")
    check("admin stats requires auth", r.status_code == 401, r.text)
    r = c.get("/admin/stats", headers=auth(alice_token))
    check("admin stats forbids normal user (403)", r.status_code == 403, r.text)
    r = c.get("/admin/stats", headers=auth(bob_token))
    check("admin stats forbids bob (403)", r.status_code == 403, r.text)
    r = c.get("/admin/users", headers=auth(alice_token))
    check("admin users forbids normal user", r.status_code == 403, r.text)

    r = c.get("/admin/stats", headers=auth(admin_token))
    d = body_of(r)
    check("admin stats content", r.status_code == 200 and d["users_total"] >= 5 and d["admins"] == 1 and d["users_active"] >= 5
          and d["conversations_total"] >= 4 and d["messages_total"] > 20 and d["corrections_total"] >= 20
          and d["pronunciation_total"] >= 5 and d["subscriptions_active"] >= 1 and d["premium_active"] >= 1
          and d["minutes_week"] > 0 and isinstance(d.get("top_modules"), list) and len(d["top_modules"]) >= 2, d)
    check("admin stats top modules include interview", any("interview" in (m.get("module") or "").lower() for m in d.get("top_modules", [])), d.get("top_modules"))

    r = c.get("/admin/users?search=bob", headers=auth(admin_token))
    d = body_of(r)
    check("admin users search", r.status_code == 200 and d["total"] == 1 and d["users"][0]["email"] == "bob@example.com"
          and d["users"][0]["plan"] == "free" and d["users"][0]["conversations"] == 0 and d["users"][0]["corrections"] == 1, d)
    r = c.get("/admin/users?limit=2&offset=0", headers=auth(admin_token))
    d = body_of(r)
    check("admin users paging", r.status_code == 200 and len(d["users"]) == 2 and d["total"] >= 5, d)
    r = c.get("/admin/users?search=alice", headers=auth(admin_token))
    d = body_of(r)
    check("admin users shows alice premium", d["total"] == 1 and d["users"][0]["plan"] == "premium" and d["users"][0]["conversations"] >= 4, d)

    r = c.patch("/admin/users/%d" % alice_id, json={"role": "admin"}, headers=auth(admin_token))
    d = body_of(r)
    check("admin can promote user", r.status_code == 200 and d["user"]["role"] == "admin" and d["changes"].get("role") == "admin", d)
    r = c.get("/admin/stats", headers=auth(alice_token))
    check("promoted alice's existing token can use admin endpoints", r.status_code == 200, r.text[:200])
    r = c.patch("/admin/users/%d" % alice_id, json={"role": "user"}, headers=auth(admin_token))
    d = body_of(r)
    check("admin (original) demotes alice back to user", r.status_code == 200 and d["user"]["role"] == "user", d)
    r = c.get("/admin/stats", headers=auth(alice_token))
    check("demoted alice's token is forbidden again", r.status_code == 403, r.text[:200])
    r = c.post("/auth/login", json={"email": "admin@lingora.test", "password": "AdminPass123!"})
    admin_id = body_of(r)["user"]["id"]
    admin_token = body_of(r)["access_token"]

    r = c.patch("/admin/users/%d" % admin_id, json={"role": "user"}, headers=auth(admin_token))
    check("admin cannot demote self", r.status_code == 400, r.text)
    r = c.patch("/admin/users/%d" % admin_id, json={"is_active": False}, headers=auth(admin_token))
    check("admin cannot deactivate self", r.status_code == 400, r.text)
    r = c.patch("/admin/users/%d" % bob_id, json={"is_active": False}, headers=auth(admin_token))
    d = body_of(r)
    check("admin deactivates bob", r.status_code == 200 and d["user"]["is_active"] is False, d)
    r = c.get("/user/profile", headers=auth(bob_token))
    check("deactivated bob token rejected 403", r.status_code == 403, r.text)
    r = c.post("/auth/login", json={"email": "bob@example.com", "password": "BobPass123!"})
    check("deactivated bob cannot login 403", r.status_code == 403, r.text)
    r = c.patch("/admin/users/%d" % bob_id, json={"is_active": True}, headers=auth(admin_token))
    check("admin reactivates bob", r.status_code == 200 and body_of(r)["user"]["is_active"] is True, r.text)
    r = c.post("/auth/login", json={"email": "bob@example.com", "password": "BobPass123!"})
    d = body_of(r)
    check("reactivated bob can login", r.status_code == 200 and "access_token" in d, d)
    bob_token = d.get("access_token")
    r = c.patch("/admin/users/%d" % bob_id, json={"role": "superadmin"}, headers=auth(admin_token))
    check("admin patch invalid role 422", r.status_code == 422, r.text)
    r = c.patch("/admin/users/999999", json={"role": "admin"}, headers=auth(admin_token))
    check("admin patch unknown user 404", r.status_code == 404, r.text)

    r = c.get("/admin/subscriptions", headers=auth(admin_token))
    d = body_of(r)
    active_prem = [s for s in d.get("subscriptions", []) if s["plan"] == "premium" and s["status"] == "active"]
    check("admin subscriptions list", r.status_code == 200 and d["count"] >= 2 and len(active_prem) == 1
          and active_prem[0]["user_id"] == alice_id and active_prem[0]["user_email"] == "alice@example.com"
          and bool(active_prem[0]["expires_at"]), d)
    r = c.get("/admin/subscriptions?status=active", headers=auth(admin_token))
    check("admin subscriptions status filter", r.status_code == 200 and all(s["status"] == "active" for s in body_of(r)["subscriptions"]), r.text)
    sub_pk = active_prem[0]["id"]

    r = c.post("/admin/subscriptions/%d/revoke" % sub_pk, headers=auth(bob_token))
    check("revoke subscription forbids non-admin", r.status_code == 403, r.text)
    r = c.post("/admin/subscriptions/%d/revoke" % sub_pk, headers=auth(admin_token))
    d = body_of(r)
    check("admin revokes subscription", r.status_code == 200 and d["subscription"]["status"] == "cancelled", d)
    r = c.post("/admin/subscriptions/999999/revoke", headers=auth(admin_token))
    check("revoke unknown subscription 404", r.status_code == 404, r.text)
    r = c.get("/user/profile", headers=auth(alice_token))
    check("revoked premium drops alice back to free", body_of(r)["profile"]["subscription"]["plan"] == "free", body_of(r))
    r = c.post("/conversation/start", json={}, headers=auth(alice_token))
    check("free limits apply again after revoke", r.status_code == 402 and "Premium" in str(body_of(r).get("detail", "")), r.text)

    r = c.get("/admin/corrections?limit=5", headers=auth(admin_token))
    d = body_of(r)
    check("admin corrections list", r.status_code == 200 and d["count"] == 5 and len(d["corrections"]) == 5
          and d["corrections"][0]["user_name"] and d["corrections"][0]["original"], d)
    r = c.get("/admin/corrections", headers=auth(alice_token))
    check("admin corrections forbids normal user", r.status_code == 403, r.text[:120])

    r = c.get("/admin/ui")
    check("admin ui html", r.status_code == 200 and "Admin Dashboard" in r.text and "Bearer " in r.text, r.text[:200])

    # ------------------------------------------------------------------ account deletion (privacy control)
    r = c.request("DELETE", "/user/account", json={"password": "BobPass123!", "confirm": "nope"}, headers=auth(bob_token))
    check("delete account needs DELETE confirm", r.status_code == 422, r.text)
    r = c.request("DELETE", "/user/account", json={"password": "wrong", "confirm": "DELETE"}, headers=auth(bob_token))
    check("delete account wrong password 403", r.status_code == 403, r.text)
    r = c.request("DELETE", "/user/account", json={"password": "BobPass123!", "confirm": "DELETE"}, headers=auth(bob_token))
    d = body_of(r)
    check("delete account success", r.status_code == 200 and d.get("deleted") is True, d)
    r = c.post("/auth/login", json={"email": "bob@example.com", "password": "BobPass123!"})
    check("deleted account cannot login", r.status_code == 401, r.text)
    r = c.get("/user/profile", headers=auth(bob_token))
    check("deleted account token rejected", r.status_code == 401, r.text)
    r = c.get("/admin/users?search=bob", headers=auth(admin_token))
    check("deleted account gone from admin", body_of(r)["total"] == 0, r.text)
    r = c.request("DELETE", "/user/account", json={"password": "x", "confirm": "DELETE"}, headers=auth(otp_token))
    check("otp user (no password) can delete account with empty password", r.status_code == 200 and body_of(r).get("deleted") is True, r.text)

    # openapi sanity
    r = c.get("/openapi.json")
    paths = set(body_of(r).get("paths", {}).keys())
    required = {"/auth/register", "/auth/login", "/user/profile", "/assessment/start", "/assessment/submit",
                "/conversation/start", "/conversation/message", "/conversation/end", "/correction/analyze",
                "/pronunciation/analyze", "/learning/progress", "/vocabulary", "/learning/history",
                "/subscription/verify", "/ai/tutor", "/admin/stats", "/admin/users"}
    check("openapi lists all required endpoints", required <= paths, sorted(required - paths))

print("\n=== API TEST SUMMARY: %d passed, %d failed ===" % (PASSED, len(FAILED)))
for f in FAILED:
    print(" -", f)
sys.exit(1 if FAILED else 0)
