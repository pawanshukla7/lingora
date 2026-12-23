"""LINGORA AI — FastAPI backend (v1.0.0).

Run locally:   uvicorn app.main:app --reload --port 8000
Docs:          http://127.0.0.1:8000/docs
"""
import json
import math
import re
import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse

from . import __version__, config
from .ai import ai_or_rule_lines
from .content import MODULES, PRON_SENTENCES
from .db import connect, create_user_defaults, init_db, now_iso, seed_insert, today_str
from .grammar import analyze_sentence
from .schemas import (
    AccountDeleteIn, AdminUserPatchIn, AssessmentSubmitIn, ConversationEndIn, ConversationMessageIn, ConversationStartIn,
    CorrectionAnalyzeIn, GoogleAuthIn, LoginIn, OtpRequestIn, OtpVerifyIn, ProfileUpdateIn,
    ProgressAddIn, PronunciationAnalyzeIn, RegisterIn, SubscriptionVerifyIn, TutorIn, VocabStatusIn,
)
from .scoring import clamp, evaluate_pronunciation
from .security import (
    bearer_token, create_access_token, get_current_user, get_db, hash_password, public_user, require_admin,
    verify_password,
)

app = FastAPI(
    title="LINGORA AI API",
    description="Backend for LINGORA AI — Speak confidently. Learn professionally.",
    version=__version__,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS or ["*"],
    allow_credentials="*" not in (config.CORS_ORIGINS or ["*"]),
    allow_methods=["*"],
    allow_headers=["*"],
)

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
PHONE_RE = re.compile(r"^\+?[0-9]{8,15}$")
MODULE_MAP = {m["id"]: m for m in MODULES}
BUCKETS = ["vocab", "conversation", "grammar", "pronunciation", "professional"]
BUCKET_ALIASES = {
    "vocabulary": "vocab", "words": "vocab", "speaking": "conversation", "talk": "conversation",
    "grammar_correction": "grammar", "pron": "pronunciation", "professional_module": "professional",
    "module": "professional", "modules": "professional",
}
MODULE_NAMES = {m["id"]: m["name"] for m in MODULES}

FREE_PROMPTS = [
    "Tell me about your day so far — what have you been doing?",
    "What do you do for work or study? Tell me a little about it.",
    "What is one thing you would like to improve in your English?",
    "Tell me about your favourite place in your city and why you like it.",
    "What did you do last weekend?",
    "Describe a person who has influenced you and explain why.",
    "What are your goals for the next two years?",
    "If you could learn any new skill, what would it be and why?",
]

ASSESS_QUESTIONS = [
    {"id": 1, "question": "Choose the correct sentence.", "options": ["I am agree with you.", "I agree with you.", "I am agreeing with you.", "I agree to you."], "answer": 1},
    {"id": 2, "question": "She ___ to the office every day.", "options": ["go", "going", "goes", "gone"], "answer": 2},
    {"id": 3, "question": "I didn't ___ to the meeting yesterday.", "options": ["went", "go", "gone", "going"], "answer": 1},
    {"id": 4, "question": "He ___ from Bengaluru, but he works in Mumbai.", "options": ["belong", "belongs", "is belong", "belonging"], "answer": 1},
    {"id": 5, "question": "If I ___ more time, I would learn another language.", "options": ["have", "has", "had", "having"], "answer": 2},
    {"id": 6, "question": "The report ___ by the team yesterday.", "options": ["completed", "has completed", "was completed", "was completing"], "answer": 2},
    {"id": 7, "question": "Which sentence is the most professional way to ask for something in an email?", "options": ["Send me the file fast.", "You must tell me deadline.", "Could you please share the file by Friday?", "Give me file na."], "answer": 2},
    {"id": 8, "question": "Someone asks: \"Would you mind sharing the file?\" Choose the best reply.", "options": ["Yes, I would mind.", "Not at all, I'll send it right away.", "No, I don't minding.", "Okay, you can take."], "answer": 1},
    {"id": 9, "question": "The meeting was ___ until Monday because the manager was ill.", "options": ["postponed", "promoted", "persuaded", "prevented"], "answer": 0},
    {"id": 10, "question": "Which is the most polite way to disagree in a meeting?", "options": ["You are wrong.", "This idea is not good.", "No, no, no.", "I see your point; however, I have a different view."], "answer": 3},
]

ASSESS_LEVELS = [(1, 0, 1), (2, 2, 3), (3, 4, 6), (4, 7, 8), (5, 9, 10)]

FREE_FEATURES = [
    "30-minute daily practice plan (adjustable 10–60 min)",
    "Up to 6 live conversations per day",
    "Alex & Sophia AI teachers with adjustable speed",
    "Grammar correction with Original / Correct / Why / Practice",
    "48 professional vocabulary words",
    "Level assessment and progress report",
]
PREMIUM_FEATURES = [
    "Unlimited daily conversations and tutor replies",
    "All 11 professional modules with advanced role-plays",
    "Hindi explanations alongside English feedback",
    "Pronunciation & fluency estimates with word-match feedback",
    "Personalized weekly progress insights",
    "Priority AI teacher replies (cloud AI when configured)",
]

_AUTH_RATE = defaultdict(deque)
_OTP_STORE = {}
_OTP_RATE = defaultdict(deque)
_ASSESS_SESSIONS = {}
_TUTOR_RATE = defaultdict(deque)
_LOCK = threading.Lock()


# ============================================================================
# Small helpers
# ============================================================================
def js_round(x):
    return int(math.floor(float(x) + 0.5))


def iso_of(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        v = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return v.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return str(value)


def parse_iso(value):
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    try:
        return datetime.strptime(str(value)[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def day_start_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT00:00:00Z")


def check_rate(store, key, limit, window_sec, detail):
    now = time.time()
    with _LOCK:
        q = store[key]
        while q and q[0] < now - window_sec:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(status_code=429, detail=detail)
        q.append(now)


def client_ip(request):
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def user_by_id(db, user_id):
    return db.query_one("SELECT * FROM users WHERE id = ?", (user_id,))


def effective_subscription(db, user_id):
    rows = db.query("SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC", (user_id,))
    now = now_iso()
    expired = None
    free_row = None
    for r in rows:
        if r["plan"] == "premium" and r["status"] == "active":
            exp = iso_of(r.get("expires_at"))
            if not exp or exp > now:
                return r
            expired = r
        elif r["plan"] == "free" and free_row is None and r["status"] == "active":
            free_row = r
    if free_row is not None and expired is None:
        return free_row
    return {
        "id": None, "user_id": user_id, "plan": "free",
        "status": "expired" if expired else "active", "provider": expired.get("provider") if expired else None,
        "product_id": expired.get("product_id") if expired else None,
        "verified": 0, "expires_at": iso_of(expired.get("expires_at")) if expired else None,
    }


def current_plan(db, user_id):
    return effective_subscription(db, user_id).get("plan", "free")


def subscription_payload(sub):
    return {
        "plan": sub.get("plan", "free"), "status": iso_of(sub.get("status")) if isinstance(sub.get("status"), datetime) else sub.get("status", "active"),
        "provider": sub.get("provider"), "product_id": sub.get("product_id"),
        "verified": bool(sub.get("verified")), "started_at": iso_of(sub.get("started_at")),
        "expires_at": iso_of(sub.get("expires_at")),
    }


def profile_payload(db, user_id):
    p = db.query_one("SELECT * FROM user_profiles WHERE user_id = ?", (user_id,))
    if not p:
        create_user_defaults(db, user_id)
        p = db.query_one("SELECT * FROM user_profiles WHERE user_id = ?", (user_id,))
    level = db.query_one("SELECT * FROM learning_levels WHERE id = ?", (p["level_id"],)) or {
        "id": 1, "name": "Beginner", "description": ""}
    sub = effective_subscription(db, user_id)
    return {
        "level": {"id": level["id"], "n": level["id"], "name": level["name"], "description": level["description"]},
        "teacher": p["teacher_slug"],
        "accent": p["accent"],
        "voice_speed": float(p["voice_speed"]),
        "hindi_explanations": bool(p["hindi_explanations"]),
        "daily_target_minutes": int(p["daily_target_minutes"]),
        "reminder_enabled": bool(p["reminder_enabled"]),
        "reminder_time": p["reminder_time"],
        "theme": p["theme"],
        "subscription": subscription_payload(sub),
    }


def auth_payload(db, user):
    return {
        "access_token": create_access_token(user),
        "token_type": "bearer",
        "expires_in_hours": config.JWT_TTL_HOURS,
        "user": public_user(user),
        "profile": profile_payload(db, user["id"]),
    }


def plan_split(target):
    t = int(clamp(int(target or 30), 10, 180))
    vocab = js_round(t * 5 / 30)
    conversation = js_round(t * 10 / 30)
    grammar = js_round(t * 5 / 30)
    pronunciation = js_round(t * 5 / 30)
    professional = max(0, t - vocab - conversation - grammar - pronunciation)
    return {"vocab": vocab, "conversation": conversation, "grammar": grammar,
            "pronunciation": pronunciation, "professional": professional}


def add_minutes(db, user_id, bucket, minutes, day=None):
    day = day or today_str()
    row = db.query_one("SELECT id, minutes FROM learning_progress WHERE user_id = ? AND day = ? AND bucket = ?",
                       (user_id, day, bucket))
    if row:
        db.execute("UPDATE learning_progress SET minutes = ?, updated_at = ? WHERE id = ?",
                   (float(row["minutes"]) + float(minutes), now_iso(), row["id"]))
    else:
        db.execute("INSERT INTO learning_progress (user_id, day, bucket, minutes, updated_at) VALUES (?,?,?,?,?)",
                   (user_id, day, bucket, float(minutes), now_iso()))


def compute_streak(db, user_id):
    rows = db.query("SELECT DISTINCT day FROM learning_progress WHERE user_id = ? AND minutes > 0", (user_id,))
    days = {r["day"] for r in rows}
    cur = datetime.strptime(today_str(), "%Y-%m-%d").date()
    if cur.isoformat() not in days:
        cur = cur - timedelta(days=1)
    streak = 0
    while cur.isoformat() in days:
        streak += 1
        cur = cur - timedelta(days=1)
    return streak


def fmt_pron_row(row):
    return {
        "id": row["id"], "target": row["target"], "spoken": row["spoken"], "accuracy": row["accuracy"],
        "pronunciation_score": row["pronunciation_score"], "wpm": row["wpm"], "fluency": row["fluency"],
        "words": json.loads(row["word_match_json"] or "[]"), "seconds": row["seconds"],
        "level": row["level"], "created_at": iso_of(row["created_at"]),
    }


def fmt_correction_row(row, include_hindi=False):
    issues = json.loads(row.get("issues_json") or "[]")
    if not include_hindi:
        issues = [{k: v for k, v in i.items() if k != "hindi"} for i in issues]
    return {
        "id": row.get("id"), "original": row.get("original"), "corrected": row.get("corrected"),
        "issues": issues, "module": row.get("module"), "source": row.get("source"),
        "created_at": iso_of(row.get("created_at")), "clean": len(issues) == 0,
    }


def fmt_conversation_row(row):
    return {
        "id": row["id"], "module_id": row.get("module_id"), "module": row["module_name"],
        "teacher": row["teacher_slug"], "started_at": iso_of(row.get("started_at")),
        "ended_at": iso_of(row.get("ended_at")), "turns": row["turns"], "corrections": row["corrections"],
        "seconds": row["seconds"], "ended_reason": row.get("ended_reason"),
    }


def normalize_bucket(bucket):
    b = str(bucket or "").strip().lower()
    b = BUCKET_ALIASES.get(b, b)
    if b not in BUCKETS:
        raise HTTPException(status_code=422, detail="bucket must be one of: " + ", ".join(BUCKETS))
    return b


def normalize_email(email):
    if email is None:
        return None
    e = str(email).strip().lower()
    return e or None


def normalize_phone(phone):
    if phone is None:
        return None
    p = re.sub(r"[\s\-()]", "", str(phone).strip())
    return p or None


def get_or_create_oauth_user(db, *, email, phone, name, provider):
    user = None
    if email:
        user = db.query_one("SELECT * FROM users WHERE email = ?", (email,))
    if not user and phone:
        user = db.query_one("SELECT * FROM users WHERE phone = ?", (phone,))
    if user:
        if not user["is_active"]:
            raise HTTPException(status_code=403, detail="This account has been deactivated.")
        return user
    uid = db.insert(
        "INSERT INTO users (email, phone, name, password_hash, role, auth_provider, is_active, created_at) VALUES (?,?,?,?,?,?,?,?)",
        (email, phone, name or "Learner", "", "user", provider, 1, now_iso()))
    create_user_defaults(db, uid)
    return user_by_id(db, uid)


# ============================================================================
# Startup / health
# ============================================================================
@app.on_event("startup")
def _startup():
    init_db()


@app.get("/", tags=["meta"])
def root():
    return {"service": "LINGORA AI API", "version": __version__, "docs": "/docs", "health": "/health"}


@app.get("/health", tags=["meta"])
def health(db=Depends(get_db)):
    db.query_one("SELECT 1 AS ok")
    return {"status": "ok", "version": __version__, "time": now_iso()}


# ============================================================================
# Auth
# ============================================================================
@app.post("/auth/register", tags=["auth"])
def register(body: RegisterIn, request: Request, db=Depends(get_db)):
    check_rate(_AUTH_RATE, "reg:" + client_ip(request), 20, 3600, "Too many registration attempts. Try again later.")
    email = normalize_email(body.email)
    phone = normalize_phone(body.phone)
    if not email and not phone:
        raise HTTPException(status_code=422, detail="Provide an email or a phone number.")
    if email and not EMAIL_RE.match(email):
        raise HTTPException(status_code=422, detail="Please enter a valid email address.")
    if phone and not PHONE_RE.match(phone):
        raise HTTPException(status_code=422, detail="Please enter a valid phone number (8-15 digits, optional +).")
    if email and db.query_one("SELECT id FROM users WHERE email = ?", (email,)):
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please log in.")
    if phone and db.query_one("SELECT id FROM users WHERE phone = ?", (phone,)):
        raise HTTPException(status_code=409, detail="An account with this phone number already exists. Please log in.")
    uid = db.insert(
        "INSERT INTO users (email, phone, name, password_hash, role, auth_provider, is_active, created_at) VALUES (?,?,?,?,?,?,?,?)",
        (email, phone, body.name.strip(), hash_password(body.password), "user", "email", 1, now_iso()))
    create_user_defaults(db, uid)
    user = user_by_id(db, uid)
    return auth_payload(db, user)


@app.post("/auth/login", tags=["auth"])
def login(body: LoginIn, request: Request, db=Depends(get_db)):
    check_rate(_AUTH_RATE, "login:" + client_ip(request), 30, 600, "Too many login attempts. Please wait and try again.")
    email = normalize_email(body.email)
    phone = normalize_phone(body.phone)
    if not email and not phone:
        raise HTTPException(status_code=422, detail="Provide your email or phone number.")
    user = None
    if email:
        user = db.query_one("SELECT * FROM users WHERE email = ?", (email,))
    if not user and phone:
        user = db.query_one("SELECT * FROM users WHERE phone = ?", (phone,))
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Incorrect email/phone or password.")
    if not user["is_active"]:
        raise HTTPException(status_code=403, detail="This account has been deactivated. Contact support.")
    return auth_payload(db, user)


@app.post("/auth/google", tags=["auth"])
def google_login(body: GoogleAuthIn, db=Depends(get_db)):
    if not config.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=503, detail="Google sign-in is not configured on this server (set GOOGLE_CLIENT_ID).")
    try:
        with httpx.Client(timeout=6.0) as client:
            r = client.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": body.id_token})
        if r.status_code != 200:
            raise HTTPException(status_code=401, detail="Invalid Google ID token.")
        info = r.json()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach Google to verify the token.")
    if info.get("aud") != config.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=401, detail="Google token was not issued for this app.")
    if str(info.get("email_verified", "")).lower() != "true":
        raise HTTPException(status_code=401, detail="Google account email is not verified.")
    email = normalize_email(info.get("email"))
    user = get_or_create_oauth_user(db, email=email, phone=None, name=info.get("name") or (email or "Learner").split("@")[0], provider="google")
    return auth_payload(db, user)


@app.post("/auth/otp/request", tags=["auth"])
def otp_request(body: OtpRequestIn, request: Request):
    phone = normalize_phone(body.phone)
    if not phone or not PHONE_RE.match(phone):
        raise HTTPException(status_code=422, detail="Please enter a valid phone number (8-15 digits, optional +).")
    check_rate(_OTP_RATE, phone + "|" + client_ip(request), 5, 600, "Too many OTP requests. Please wait 10 minutes.")
    code = "%06d" % (int.from_bytes(__import__("os").urandom(3), "big") % 1000000)
    with _LOCK:
        _OTP_STORE[phone] = {"code": code, "expires": time.time() + 300, "attempts": 0}
    # SMS delivery is intentionally not hard-wired: connect your provider (MSG91, Twilio, etc.) here.
    out = {"sent": True, "phone": phone, "expires_in_seconds": 300,
           "message": "OTP generated. Connect an SMS provider in app/main.py to deliver it."}
    if config.DEBUG_OTP:
        out["dev_code"] = code
    return out


@app.post("/auth/otp/verify", tags=["auth"])
def otp_verify(body: OtpVerifyIn, db=Depends(get_db)):
    phone = normalize_phone(body.phone)
    if not phone or not PHONE_RE.match(phone):
        raise HTTPException(status_code=422, detail="Please enter a valid phone number.")
    with _LOCK:
        rec = _OTP_STORE.get(phone)
        if not rec or rec["expires"] < time.time():
            raise HTTPException(status_code=401, detail="OTP expired or not requested. Request a new code.")
        rec["attempts"] += 1
        if rec["attempts"] > 5:
            _OTP_STORE.pop(phone, None)
            raise HTTPException(status_code=429, detail="Too many wrong attempts. Request a new code.")
        if rec["code"] != str(body.code).strip():
            raise HTTPException(status_code=401, detail="Incorrect OTP code.")
        _OTP_STORE.pop(phone, None)
    user = get_or_create_oauth_user(db, email=None, phone=phone, name=body.name or "Learner", provider="phone")
    return auth_payload(db, user)


# ============================================================================
# User profile
# ============================================================================
@app.get("/user/profile", tags=["profile"])
def get_profile(user=Depends(get_current_user), db=Depends(get_db)):
    return {"user": public_user(user), "profile": profile_payload(db, user["id"])}


@app.put("/user/profile", tags=["profile"])
def update_profile(body: ProfileUpdateIn, user=Depends(get_current_user), db=Depends(get_db)):
    uid = user["id"]
    if body.name is not None:
        name = body.name.strip()
        if not name:
            raise HTTPException(status_code=422, detail="Name cannot be empty.")
        db.execute("UPDATE users SET name = ? WHERE id = ?", (name, uid))
    if body.teacher is not None and body.teacher not in ("alex", "sophia"):
        raise HTTPException(status_code=422, detail="teacher must be 'alex' or 'sophia'.")
    if body.accent is not None and body.accent not in ("en-US", "en-GB", "en-IN"):
        raise HTTPException(status_code=422, detail="accent must be en-US, en-GB or en-IN.")
    if body.reminder_time is not None and not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", body.reminder_time):
        raise HTTPException(status_code=422, detail="reminder_time must be HH:MM (24-hour).")
    if body.theme is not None and body.theme not in ("light", "dark"):
        raise HTTPException(status_code=422, detail="theme must be 'light' or 'dark'.")
    p = db.query_one("SELECT * FROM user_profiles WHERE user_id = ?", (uid,))
    if not p:
        create_user_defaults(db, uid)
        p = db.query_one("SELECT * FROM user_profiles WHERE user_id = ?", (uid,))
    fields = {}
    if body.level is not None:
        fields["level_id"] = int(body.level)
    if body.teacher is not None:
        fields["teacher_slug"] = body.teacher
    if body.accent is not None:
        fields["accent"] = body.accent
    if body.voice_speed is not None:
        fields["voice_speed"] = float(clamp(body.voice_speed, 0.5, 2.0))
    if body.hindi_explanations is not None:
        fields["hindi_explanations"] = 1 if body.hindi_explanations else 0
    if body.daily_target_minutes is not None:
        fields["daily_target_minutes"] = int(body.daily_target_minutes)
    if body.reminder_enabled is not None:
        fields["reminder_enabled"] = 1 if body.reminder_enabled else 0
    if body.reminder_time is not None:
        fields["reminder_time"] = body.reminder_time
    if body.theme is not None:
        fields["theme"] = body.theme
    if fields:
        fields["updated_at"] = now_iso()
        sets = ", ".join("%s = ?" % k for k in fields)
        db.execute("UPDATE user_profiles SET %s WHERE user_id = ?" % sets, list(fields.values()) + [uid])
        if "daily_target_minutes" in fields or "reminder_enabled" in fields or "reminder_time" in fields:
            db.execute("UPDATE daily_targets SET target_minutes = ?, reminder_enabled = ?, reminder_time = ?, updated_at = ? WHERE user_id = ?",
                       (fields.get("daily_target_minutes", p["daily_target_minutes"]),
                        fields.get("reminder_enabled", p["reminder_enabled"]),
                        fields.get("reminder_time", p["reminder_time"]), now_iso(), uid))
    fresh = user_by_id(db, uid)
    return {"user": public_user(fresh), "profile": profile_payload(db, uid), "message": "Profile updated."}


@app.delete("/user/account", tags=["profile"])
def delete_account(body: AccountDeleteIn, user=Depends(get_current_user), db=Depends(get_db)):
    """Permanent self-service account + learning data deletion (privacy control)."""
    if body.confirm.strip().upper() != "DELETE":
        raise HTTPException(status_code=422, detail="Set confirm to 'DELETE' to permanently delete your account.")
    if user.get("password_hash") and not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=403, detail="Password is incorrect. Account was not deleted.")
    db.execute("DELETE FROM users WHERE id = ?", (user["id"],))
    return {"deleted": True, "message": "Your account and all learning data have been permanently deleted."}


# ============================================================================
# Level assessment
# ============================================================================
def _level_for_score(score):
    for lid, lo, hi in ASSESS_LEVELS:
        if lo <= score <= hi:
            return lid
    return 1


@app.post("/assessment/start", tags=["assessment"])
def assessment_start(user=Depends(get_current_user)):
    import uuid
    sid = uuid.uuid4().hex
    with _LOCK:
        now = time.time()
        for k in [k for k, v in _ASSESS_SESSIONS.items() if v["created"] < now - 3600]:
            _ASSESS_SESSIONS.pop(k, None)
        _ASSESS_SESSIONS[sid] = {"user_id": user["id"], "created": now}
    return {
        "session_id": sid, "total": len(ASSESS_QUESTIONS),
        "questions": [{"id": q["id"], "question": q["question"], "options": q["options"]} for q in ASSESS_QUESTIONS],
        "instructions": "Answer all 10 questions. Each question has exactly one correct option.",
    }


@app.post("/assessment/submit", tags=["assessment"])
def assessment_submit(body: AssessmentSubmitIn, user=Depends(get_current_user), db=Depends(get_db)):
    with _LOCK:
        sess = _ASSESS_SESSIONS.get(body.session_id) if body.session_id else None
        if sess and sess["user_id"] != user["id"]:
            raise HTTPException(status_code=403, detail="This assessment session belongs to another user.")
        if sess:
            _ASSESS_SESSIONS.pop(body.session_id, None)
    answers = list(body.answers) + [None] * max(0, len(ASSESS_QUESTIONS) - len(body.answers))
    correct_flags, review = [], []
    for q, ans in zip(ASSESS_QUESTIONS, answers[:len(ASSESS_QUESTIONS)]):
        ok = ans is not None and int(ans) == q["answer"]
        correct_flags.append(ok)
        review.append({"id": q["id"], "your_answer": ans, "correct_answer": q["answer"], "correct": ok})
    score = sum(1 for c in correct_flags if c)
    level_id = _level_for_score(score)
    level = db.query_one("SELECT * FROM learning_levels WHERE id = ?", (level_id,))
    p = db.query_one("SELECT * FROM user_profiles WHERE user_id = ?", (user["id"],))
    if not p:
        create_user_defaults(db, user["id"])
    db.execute("UPDATE user_profiles SET level_id = ?, updated_at = ? WHERE user_id = ?", (level_id, now_iso(), user["id"]))
    return {
        "score": score, "total": len(ASSESS_QUESTIONS),
        "level": {"id": level_id, "n": level_id, "name": level["name"], "description": level["description"]},
        "review": review, "profile": profile_payload(db, user["id"]),
    }


# ============================================================================
# Conversations
# ============================================================================
def _teacher_name(db, slug):
    row = db.query_one("SELECT name FROM ai_teachers WHERE slug = ?", (slug,))
    return row["name"] if row else "Alex"


def _build_greeting(teacher_name, module_name, level):
    lv = int(clamp(level, 1, 5))
    if lv <= 1:
        return ("Hi! I am %s, your English teacher. Today we will practice %s. I will ask simple questions. "
                "Answer in short sentences. I will help you after you finish. Ready?" % (teacher_name, module_name))
    if lv <= 2:
        return ("Hello! I am %s. Today we are going to practice %s. Answer naturally, and I will gently correct "
                "your English after each answer. Ready?" % (teacher_name, module_name))
    return ("Hi, I am %s. Today we are going to practice %s. Speak naturally and take your time — I will give you "
            "feedback and corrections after every answer. Let's begin." % (teacher_name, module_name))


def _prompts_for(module):
    if module:
        return list(module.get("prompts") or []) or FREE_PROMPTS
    return list(FREE_PROMPTS)


def _next_prompt(prompts, turn, last_prompt):
    n = len(prompts)
    p = prompts[turn % n]
    if p == last_prompt and n > 1:
        p = prompts[(turn + 1) % n]
    return p


def finish_conversation(db, uid, conv, reason):
    """End a conversation once: store duration, reason and award daily minutes."""
    started = parse_iso(conv["started_at"])
    secs = int(clamp((datetime.now(timezone.utc) - started).total_seconds(), 1, 7200))
    reason = (reason or "ended")[:40]
    db.execute("UPDATE conversations SET ended_at = ?, seconds = ?, ended_reason = ? WHERE id = ?",
               (now_iso(), secs, reason, conv["id"]))
    minutes = js_round(clamp(secs / 60.0, 0.1, 120.0) * 10) / 10.0
    add_minutes(db, uid, "conversation", minutes)
    if conv.get("module_id"):
        add_minutes(db, uid, "professional", minutes)
    return minutes


@app.post("/conversation/start", tags=["conversation"])
def conversation_start(body: ConversationStartIn, user=Depends(get_current_user), db=Depends(get_db)):
    module = None
    if body.module_id:
        module = MODULE_MAP.get(body.module_id)
        if not module:
            raise HTTPException(status_code=404, detail="Unknown module_id. Valid ids: " + ", ".join(MODULE_MAP.keys()))
    uid = user["id"]
    plan = current_plan(db, uid)
    if plan != "premium":
        used = db.query_one("SELECT COUNT(*) AS c FROM conversations WHERE user_id = ? AND started_at >= ?",
                            (uid, day_start_iso()))["c"]
        if used >= config.FREE_DAILY_CONVERSATION_STARTS:
            raise HTTPException(status_code=402, detail="Free plan daily conversation limit reached (%d/day). Upgrade to Premium or continue tomorrow." % config.FREE_DAILY_CONVERSATION_STARTS)
    prof = profile_payload(db, uid)
    level = prof["level"]["id"]
    teacher_slug = prof["teacher"]
    teacher_name = _teacher_name(db, teacher_slug)
    module_name = module["name"] if module else "Free Conversation"
    prompts = _prompts_for(module)
    greeting = _build_greeting(teacher_name, module_name, level)
    first_prompt = _next_prompt(prompts, 0, "")
    cid = db.insert(
        "INSERT INTO conversations (user_id, module_id, module_name, teacher_slug, started_at, turns, corrections, seconds) VALUES (?,?,?,?,?,?,?,?)",
        (uid, module["id"] if module else None, module_name, teacher_slug, now_iso(), 0, 0, 0))
    db.execute("INSERT INTO conversation_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)",
               (cid, "teacher", greeting, now_iso()))
    db.execute("INSERT INTO conversation_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)",
               (cid, "teacher", first_prompt, now_iso()))
    return {
        "conversation_id": cid, "module_id": module["id"] if module else None,
        "module": {"id": module["id"], "name": module_name, "emoji": module.get("emoji", "💬")} if module else {"id": None, "name": "Free Conversation", "emoji": "💬"},
        "teacher": {"slug": teacher_slug, "name": teacher_name},
        "greeting": greeting, "first_prompt": first_prompt, "level": level, "plan": plan,
        "prompts_remaining": len(prompts) - 1,
    }


@app.post("/conversation/message", tags=["conversation"])
def conversation_message(body: ConversationMessageIn, user=Depends(get_current_user), db=Depends(get_db)):
    uid = user["id"]
    if not body.conversation_id:
        raise HTTPException(status_code=422, detail="conversation_id is required. Call /conversation/start first.")
    conv = db.query_one("SELECT * FROM conversations WHERE id = ? AND user_id = ?", (body.conversation_id, uid))
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.get("ended_at"):
        raise HTTPException(status_code=409, detail="This conversation has already ended. Start a new conversation.")
    plan = current_plan(db, uid)
    if plan != "premium":
        used = db.query_one(
            "SELECT COUNT(*) AS c FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id "
            "WHERE c.user_id = ? AND m.role = 'user' AND m.created_at >= ?", (uid, day_start_iso()))["c"]
        if used >= config.FREE_DAILY_CONVERSATION_MESSAGES:
            raise HTTPException(status_code=402, detail="Free plan daily message limit reached (%d/day). Upgrade to Premium for unlimited practice." % config.FREE_DAILY_CONVERSATION_MESSAGES)

    text = re.sub(r"\s+", " ", body.text).strip()
    module = MODULE_MAP.get(conv["module_id"]) if conv.get("module_id") else None
    prompts = _prompts_for(module)
    prev_teacher = db.query_one(
        "SELECT content FROM conversation_messages WHERE conversation_id = ? AND role = 'teacher' ORDER BY id DESC LIMIT 1",
        (conv["id"],))
    last_prompt = prev_teacher["content"] if prev_teacher else ""
    prof = profile_payload(db, uid)
    level = prof["level"]["id"]
    teacher_name = _teacher_name(db, conv["teacher_slug"])

    rec = analyze_sentence(text)
    db.execute(
        "INSERT INTO conversation_messages (conversation_id, role, content, is_voice, confidence, created_at) VALUES (?,?,?,?,?,?)",
        (conv["id"], "user", text, 1 if body.is_voice else 0, body.confidence, now_iso()))
    new_turns = int(conv["turns"]) + 1
    new_corrections = int(conv["corrections"]) + (1 if rec["issues"] else 0)
    db.execute("UPDATE conversations SET turns = ?, corrections = ? WHERE id = ?", (new_turns, new_corrections, conv["id"]))

    correction_out = None
    wrap_up = False
    advance = True
    source = "rule"
    practice = None

    if rec["issues"]:
        db.execute(
            "INSERT INTO grammar_corrections (user_id, conversation_id, original, corrected, issues_json, module, source, created_at) VALUES (?,?,?,?,?,?,?,?)",
            (uid, conv["id"], rec["original"], rec["corrected"], json.dumps(rec["issues"], ensure_ascii=False),
             conv["module_name"], "conversation", now_iso()))
        practice = rec["issues"][0].get("practice") or rec["corrected"]
        lead = ("Good try! Let's fix one small thing. Listen and repeat after me:"
                if level <= 2 else "Good effort. Let's correct one point — listen and repeat after me:")
        lines = [lead, practice]
        advance = True
        source = "rule"
        correction_out = {"original": rec["original"], "corrected": rec["corrected"], "changed": rec["changed"],
                          "clean": False, "issues": rec["issues"]}
    else:
        lines, source, advance, wrap_up = ai_or_rule_lines(
            text, level, rec, {}, teacher=conv["teacher_slug"], module_name=conv["module_name"],
            last_prompt=last_prompt, seed=new_turns)
        if wrap_up:
            finish_conversation(db, uid, conv, "completed")
        elif advance:
            nxt = _next_prompt(prompts, new_turns, last_prompt)
            lines = list(lines) + [nxt]
        correction_out = {"original": rec["original"], "corrected": rec["corrected"], "changed": rec["changed"],
                          "clean": True, "issues": []}

    reply_text = "\n".join(lines)
    db.execute(
        "INSERT INTO conversation_messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)",
        (conv["id"], "teacher", reply_text, now_iso()))
    reply = {"lines": lines, "advance": advance, "wrap_up": wrap_up, "source": source, "teacher": teacher_name}
    if practice:
        reply["practice"] = practice
    return {
        "conversation_id": conv["id"], "turn": new_turns, "teacher": teacher_name,
        "correction": correction_out, "reply": reply, "module": conv["module_name"],
        "turns": new_turns, "corrections": new_corrections, "ended": bool(wrap_up),
    }


@app.post("/conversation/end", tags=["conversation"])
def conversation_end(body: ConversationEndIn, user=Depends(get_current_user), db=Depends(get_db)):
    conv = db.query_one("SELECT * FROM conversations WHERE id = ? AND user_id = ?", (body.conversation_id, user["id"]))
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    if conv.get("ended_at"):
        secs = int(conv["seconds"] or 0)
        minutes = js_round(clamp(secs / 60.0, 0.1, 120.0) * 10) / 10.0
        return {"summary": fmt_conversation_row(conv), "minutes_awarded": minutes, "already_ended": True}
    minutes = finish_conversation(db, user["id"], conv, body.reason or "ended")
    fresh = db.query_one("SELECT * FROM conversations WHERE id = ?", (conv["id"],))
    return {"summary": fmt_conversation_row(fresh), "minutes_awarded": minutes, "plan": current_plan(db, user["id"])}


# ============================================================================
# Grammar analysis & pronunciation
# ============================================================================
@app.post("/correction/analyze", tags=["learning"])
def correction_analyze(body: CorrectionAnalyzeIn, user=Depends(get_current_user), db=Depends(get_db)):
    rec = analyze_sentence(body.text)
    cid = db.insert(
        "INSERT INTO grammar_corrections (user_id, original, corrected, issues_json, module, source, created_at) VALUES (?,?,?,?,?,?,?)",
        (user["id"], rec["original"], rec["corrected"], json.dumps(rec["issues"], ensure_ascii=False),
         "Grammar Check", "analyzer", now_iso()))
    if rec["issues"]:
        add_minutes(db, user["id"], "grammar", 0.5)
    return {"id": cid, "original": rec["original"], "corrected": rec["corrected"], "changed": rec["changed"],
            "clean": rec["clean"], "issues": rec["issues"],
            "card": {"original_sentence": rec["original"], "correct_sentence": rec["corrected"],
                     "what_was_wrong": [i["wrong"] for i in rec["issues"]],
                     "simple_explanation": [i["why"] for i in rec["issues"]],
                     "practice_sentence": rec["issues"][0]["practice"] if rec["issues"] else rec["corrected"]}}


@app.post("/pronunciation/analyze", tags=["learning"])
def pronunciation_analyze(body: PronunciationAnalyzeIn, user=Depends(get_current_user), db=Depends(get_db)):
    prof = profile_payload(db, user["id"])
    level = prof["level"]["id"]
    result = evaluate_pronunciation(body.target, body.spoken, body.seconds, level)
    rid = db.insert(
        "INSERT INTO pronunciation_results (user_id, target, spoken, accuracy, pronunciation_score, wpm, fluency, word_match_json, seconds, level, created_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (user["id"], result["target"], result["spoken"], result["accuracy"], result["pronunciation_score"],
         result["wpm"], result["fluency"], json.dumps(result["words"]), body.seconds, level, now_iso()))
    mins = js_round(max(0.5, min(2.0, (float(body.seconds or 0) / 60.0) + 0.5)) * 10) / 10.0
    add_minutes(db, user["id"], "pronunciation", mins)
    result["id"] = rid
    result["level"] = level
    result["created_at"] = now_iso()
    result["minutes_added"] = mins
    result["estimate_note"] = "Estimated from speech-recognition word matching and pace — not a certified phonetic analysis."
    return result


# ============================================================================
# Vocabulary
# ============================================================================
@app.get("/vocabulary", tags=["learning"])
def vocabulary_list(status: Optional[str] = Query(default=None), search: Optional[str] = Query(default=None),
                    user=Depends(get_current_user), db=Depends(get_db)):
    rows = db.query(
        "SELECT v.*, COALESCE(uv.status, 'new') AS status FROM vocabulary v "
        "LEFT JOIN user_vocabulary uv ON uv.vocabulary_id = v.id AND uv.user_id = ? ORDER BY v.id", (user["id"],))
    st = (status or "").strip().lower()
    q = (search or "").strip().lower()
    items = []
    for r in rows:
        if st in ("new", "learning", "mastered") and r["status"] != st:
            continue
        if q and q not in r["word"].lower() and q not in (r["meaning"] or "").lower():
            continue
        items.append({"id": r["id"], "word": r["word"], "pos": r["pos"], "meaning": r["meaning"],
                      "hindi": r["hindi_hint"], "example": r["example"], "level": r["level"],
                      "category": r["category"], "status": r["status"]})
    counts = {"new": 0, "learning": 0, "mastered": 0}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return {"total": len(rows), "mastered": counts["mastered"], "learning": counts["learning"],
            "new": counts["new"], "count": len(items), "items": items}


@app.post("/vocabulary/{vid}/status", tags=["learning"])
def vocabulary_status(vid: int, body: VocabStatusIn, user=Depends(get_current_user), db=Depends(get_db)):
    status = (body.status or "").strip().lower()
    if status not in ("new", "learning", "mastered"):
        raise HTTPException(status_code=422, detail="status must be 'new', 'learning' or 'mastered'.")
    v = db.query_one("SELECT * FROM vocabulary WHERE id = ?", (vid,))
    if not v:
        raise HTTPException(status_code=404, detail="Vocabulary word not found.")
    existing = db.query_one("SELECT id FROM user_vocabulary WHERE user_id = ? AND vocabulary_id = ?", (user["id"], vid))
    if status == "new":
        if existing:
            db.execute("DELETE FROM user_vocabulary WHERE id = ?", (existing["id"],))
    elif existing:
        db.execute("UPDATE user_vocabulary SET status = ?, updated_at = ? WHERE id = ?", (status, now_iso(), existing["id"]))
    else:
        db.execute("INSERT INTO user_vocabulary (user_id, vocabulary_id, status, updated_at) VALUES (?,?,?,?)",
                   (user["id"], vid, status, now_iso()))
    if status in ("learning", "mastered"):
        add_minutes(db, user["id"], "vocab", 0.5)
    return {"id": v["id"], "word": v["word"], "pos": v["pos"], "meaning": v["meaning"], "hindi": v["hindi_hint"],
            "example": v["example"], "level": v["level"], "category": v["category"], "status": status}


# ============================================================================
# Learning progress & history
# ============================================================================
def _vocab_counts(db, user_id):
    rows = db.query("SELECT status, COUNT(*) AS c FROM user_vocabulary WHERE user_id = ? GROUP BY status", (user_id,))
    mastered = sum(r["c"] for r in rows if r["status"] == "mastered")
    learning = sum(r["c"] for r in rows if r["status"] == "learning")
    total = db.query_one("SELECT COUNT(*) AS c FROM vocabulary")["c"]
    return {"mastered": mastered, "learning": learning, "total": total}


def _scores(db, user_id):
    conv = db.query_one("SELECT COALESCE(SUM(turns),0) AS turns, COALESCE(SUM(corrections),0) AS corr FROM conversations WHERE user_id = ?", (user_id,))
    turns = int(conv["turns"] or 0)
    corr_in_conv = int(conv["corr"] or 0)
    clean = max(0, turns - corr_in_conv)
    grammar = js_round(clamp(35 + 60 * (clean / turns), 0, 100)) if turns > 0 else None

    vc = _vocab_counts(db, user_id)
    touched = vc["mastered"] + vc["learning"]
    vocabulary = js_round(clamp(100 * (vc["mastered"] + 0.4 * vc["learning"]) / max(5, touched), 0, 100)) if touched > 0 else None

    pron_rows = db.query("SELECT accuracy, wpm FROM pronunciation_results WHERE user_id = ?", (user_id,))
    pronunciation = js_round(sum(r["accuracy"] for r in pron_rows) / len(pron_rows)) if pron_rows else None

    msgs = db.query("SELECT content FROM conversation_messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.user_id = ? AND m.role = 'user'", (user_id,))
    fluency = None
    avg_words = 0.0
    avg_wpm = None
    if msgs:
        total_words = sum(len(re.findall(r"[A-Za-z0-9']+", m["content"])) for m in msgs)
        avg_words = round(total_words / len(msgs), 1)
        wpms = [r["wpm"] for r in pron_rows if r["wpm"]]
        if wpms:
            avg_wpm = js_round(sum(wpms) / len(wpms))
        f = 45 + clamp(avg_words, 0, 18) * 2.4
        if avg_wpm:
            f += clamp(10 - abs(avg_wpm - 120) / 12, -6, 10)
        fluency = js_round(clamp(f, 20, 98))

    parts = []
    if grammar is not None:
        parts.append((grammar, 0.35))
    if vocabulary is not None:
        parts.append((vocabulary, 0.15))
    if pronunciation is not None:
        parts.append((pronunciation, 0.25))
    if fluency is not None:
        parts.append((fluency, 0.25))
    overall = None
    if parts:
        wsum = sum(p[1] for p in parts)
        overall = js_round(sum(p[0] * p[1] for p in parts) / wsum)
    return {"grammar": grammar, "vocabulary": vocabulary, "pronunciation": pronunciation, "fluency": fluency,
            "overall": overall, "avg_words_per_answer": avg_words, "avg_wpm": avg_wpm, "turns": turns, "clean_turns": clean}


def _progress_payload(db, user_id):
    prof = profile_payload(db, user_id)
    target = prof["daily_target_minutes"]
    today = today_str()
    rows = db.query("SELECT day, bucket, minutes FROM learning_progress WHERE user_id = ?", (user_id,))
    by_day = defaultdict(float)
    by_bucket_total = defaultdict(float)
    today_by_bucket = defaultdict(float)
    for r in rows:
        by_day[r["day"]] += float(r["minutes"])
        by_bucket_total[r["bucket"]] += float(r["minutes"])
        if r["day"] == today:
            today_by_bucket[r["bucket"]] += float(r["minutes"])

    week = []
    base = datetime.strptime(today, "%Y-%m-%d").date()
    for i in range(6, -1, -1):
        d = (base - timedelta(days=i)).isoformat()
        week.append({"day": d, "minutes": round(by_day.get(d, 0.0), 1)})
    split = plan_split(target)
    done = {b: round(today_by_bucket.get(b, 0.0), 1) for b in BUCKETS}
    minutes_today = round(sum(today_by_bucket.values()), 1)
    week_minutes = round(sum(w["minutes"] for w in week), 1)
    total_minutes = round(sum(by_day.values()), 1)

    return {
        "date": today,
        "level": prof["level"],
        "plan": prof["subscription"]["plan"],
        "target_minutes": target,
        "plan_split": split,
        "done": done,
        "plan_remaining": {b: max(0, js_round((split[b] - done[b]) * 10) / 10.0) for b in BUCKETS},
        "minutes_today": minutes_today,
        "minutes_week": week_minutes,
        "minutes_total": total_minutes,
        "remaining_today": max(0, js_round((target - minutes_today) * 10) / 10.0),
        "streak_days": compute_streak(db, user_id),
        "week": week,
        "by_bucket_total": {b: round(by_bucket_total.get(b, 0.0), 1) for b in BUCKETS},
        "scores": _scores(db, user_id),
        "vocabulary": _vocab_counts(db, user_id),
        "note": "Scores are coaching estimates derived from corrections, vocabulary mastery and speech-recognizer word matching — not exam certificates.",
    }


@app.get("/learning/progress", tags=["learning"])
def learning_progress(user=Depends(get_current_user), db=Depends(get_db)):
    return _progress_payload(db, user["id"])


@app.post("/learning/progress", tags=["learning"])
def learning_progress_add(body: ProgressAddIn, user=Depends(get_current_user), db=Depends(get_db)):
    bucket = normalize_bucket(body.bucket)
    day = body.day or today_str()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", day):
        raise HTTPException(status_code=422, detail="day must be YYYY-MM-DD.")
    add_minutes(db, user["id"], bucket, round(float(body.minutes), 2), day)
    return _progress_payload(db, user["id"])


@app.get("/learning/history", tags=["learning"])
def learning_history(limit: int = Query(default=20, ge=1, le=100), user=Depends(get_current_user), db=Depends(get_db)):
    uid = user["id"]
    convs = [fmt_conversation_row(r) for r in db.query(
        "SELECT * FROM conversations WHERE user_id = ? ORDER BY id DESC LIMIT ?", (uid, limit))]
    corr_rows = db.query(
        "SELECT * FROM grammar_corrections WHERE user_id = ? ORDER BY id DESC LIMIT ?", (uid, limit))
    pron_rows = db.query(
        "SELECT * FROM pronunciation_results WHERE user_id = ? ORDER BY id DESC LIMIT ?", (uid, limit))
    return {
        "conversations": convs,
        "corrections": [fmt_correction_row(r) for r in corr_rows],
        "pronunciation": [fmt_pron_row(r) for r in pron_rows],
        "counts": {
            "conversations": db.query_one("SELECT COUNT(*) AS c FROM conversations WHERE user_id = ?", (uid,))["c"],
            "corrections": db.query_one("SELECT COUNT(*) AS c FROM grammar_corrections WHERE user_id = ?", (uid,))["c"],
            "pronunciation": db.query_one("SELECT COUNT(*) AS c FROM pronunciation_results WHERE user_id = ?", (uid,))["c"],
        },
    }


# ============================================================================
# Subscriptions
# ============================================================================
def _plans_payload():
    return {
        "plans": [
            {"id": "free", "name": "Free", "price_inr": 0, "period": "forever",
             "limits": {"daily_conversation_starts": config.FREE_DAILY_CONVERSATION_STARTS,
                        "daily_conversation_messages": config.FREE_DAILY_CONVERSATION_MESSAGES},
             "features": FREE_FEATURES},
            {"id": "premium", "name": "Premium", "price_inr": config.PREMIUM_MONTHLY_PRICE_INR, "period": "month",
             "yearly_price_inr": config.PREMIUM_YEARLY_PRICE_INR,
             "product_ids": list(config.PREMIUM_PRODUCT_IDS.keys()),
             "limits": {"daily_conversation_starts": "unlimited", "daily_conversation_messages": "unlimited"},
             "features": PREMIUM_FEATURES},
        ],
        "currency": "INR",
        "note": "Prices are sample values configured through environment variables; connect Google Play Billing products with matching ids.",
    }


@app.get("/subscription/plans", tags=["subscription"])
def subscription_plans():
    return _plans_payload()


def _verify_play_purchase(product_id, purchase_token):
    if not config.GOOGLE_PLAY_ACCESS_TOKEN:
        return None
    url = ("https://androidpublisher.googleapis.com/androidpublisher/v3/applications/%s/purchases/subscriptions/%s/tokens/%s"
           % (config.PLAY_PACKAGE_NAME, product_id, purchase_token))
    try:
        with httpx.Client(timeout=10.0) as client:
            r = client.get(url, headers={"Authorization": "Bearer " + config.GOOGLE_PLAY_ACCESS_TOKEN})
    except Exception:
        raise HTTPException(status_code=502, detail="Could not reach Google Play to verify the purchase. Try again.")
    if r.status_code in (400, 404):
        return {"valid": False, "detail": "Google Play did not recognise this purchase token."}
    if r.status_code in (401, 403):
        raise HTTPException(status_code=503, detail="Google Play credentials are invalid or lack Play Console API access.")
    if r.status_code != 200:
        raise HTTPException(status_code=502, detail="Google Play verification failed (HTTP %d)." % r.status_code)
    data = r.json()
    expiry_ms = data.get("expiryTimeMillis")
    if not expiry_ms:
        return {"valid": False, "detail": "Purchase has no expiry information."}
    expires = datetime.fromtimestamp(int(expiry_ms) / 1000.0, tz=timezone.utc)
    if expires <= datetime.now(timezone.utc):
        return {"valid": False, "detail": "This subscription has expired."}
    return {"valid": True, "expires_at": expires, "verified": True}


@app.post("/subscription/verify", tags=["subscription"])
def subscription_verify(body: SubscriptionVerifyIn, user=Depends(get_current_user), db=Depends(get_db)):
    product_id = body.product_id.strip()
    if product_id not in config.PREMIUM_PRODUCT_IDS:
        raise HTTPException(status_code=422, detail="Unknown product_id. Expected one of: " + ", ".join(config.PREMIUM_PRODUCT_IDS))
    provider = body.provider.strip().lower()
    if provider not in ("play", "demo"):
        raise HTTPException(status_code=422, detail="provider must be 'play' or 'demo'.")
    token = body.purchase_token.strip()
    other = db.query_one("SELECT id, user_id FROM subscriptions WHERE purchase_token = ? AND plan = 'premium' AND status = 'active' AND user_id <> ?",
                         (token, user["id"]))
    if other:
        raise HTTPException(status_code=409, detail="This purchase token is already linked to another account.")

    verified = False
    expires_at = None
    now = datetime.now(timezone.utc)
    if provider == "play":
        result = _verify_play_purchase(product_id, token)
        if result is None:
            # No Play API credentials on this server: only explicit demo tokens are accepted, and only when enabled.
            if config.ALLOW_DEMO_SUBSCRIPTION_VERIFY and token.startswith("demo-") and len(token) >= 10:
                provider = "demo"
                expires_at = now + timedelta(days=config.PREMIUM_PRODUCT_IDS[product_id])
            else:
                raise HTTPException(status_code=503, detail="Google Play verification is not configured on this server (set GOOGLE_PLAY_ACCESS_TOKEN).")
        elif not result.get("valid"):
            raise HTTPException(status_code=400, detail=result.get("detail", "Invalid purchase."))
        else:
            verified = True
            expires_at = result["expires_at"]
    if provider == "demo":
        if not config.ALLOW_DEMO_SUBSCRIPTION_VERIFY:
            raise HTTPException(status_code=403, detail="Demo subscription verification is disabled on this server.")
        if not (token.startswith("demo-") and len(token) >= 10):
            raise HTTPException(status_code=400, detail="Demo purchase tokens must start with 'demo-' and be at least 10 characters.")
        expires_at = now + timedelta(days=config.PREMIUM_PRODUCT_IDS[product_id])

    ts = now_iso()
    db.execute("UPDATE subscriptions SET status = 'replaced', updated_at = ? WHERE user_id = ? AND plan = 'premium' AND status = 'active'",
               (ts, user["id"]))
    sid = db.insert(
        "INSERT INTO subscriptions (user_id, plan, status, provider, purchase_token, product_id, verified, started_at, expires_at, created_at, updated_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (user["id"], "premium", "active", provider, token, product_id, 1 if verified else 0, ts,
         iso_of(expires_at), ts, ts))
    row = db.query_one("SELECT * FROM subscriptions WHERE id = ?", (sid,))
    return {
        "verified": bool(verified), "demo_verification": provider == "demo",
        "subscription": subscription_payload(row),
        "plan": next(p for p in _plans_payload()["plans"] if p["id"] == "premium"),
        "message": "Premium is active." if verified else "Premium activated in demo mode (no store charge was verified).",
    }


# ============================================================================
# Public tutor endpoint for the APK's optional "AI backend URL" setting
# ============================================================================
@app.post("/ai/tutor", tags=["ai"])
def ai_tutor(body: TutorIn, request: Request):
    check_rate(_TUTOR_RATE, client_ip(request), config.FREE_DAILY_TUTOR_CALLS, 600,
               "Too many tutor requests. Please wait a few minutes.")
    if body.teacher not in ("alex", "sophia"):
        raise HTTPException(status_code=422, detail="teacher must be 'alex' or 'sophia'.")
    if body.module and body.module not in MODULE_MAP:
        raise HTTPException(status_code=422, detail="Unknown module id.")
    module_name = MODULE_NAMES.get(body.module, "") if body.module else ""
    rec = analyze_sentence(body.text)
    opts = {"after_correction": body.after_correction, "after_repeat": body.after_repeat,
            "repeated_well": body.repeated_well}
    lines, source, advance, wrap_up = ai_or_rule_lines(
        body.text, body.level, rec, opts, teacher=body.teacher, module_name=module_name,
        last_prompt=body.last_prompt or "", seed=int(time.time()))
    return {
        "lines": lines, "advance": bool(advance and not wrap_up), "wrap_up": wrap_up, "source": source,
        "correction": {"original": rec["original"], "corrected": rec["corrected"], "clean": rec["clean"],
                       "issues": rec["issues"]},
    }


# ============================================================================
# Admin (RBAC: role == 'admin')
# ============================================================================
@app.get("/admin/stats", tags=["admin"])
def admin_stats(admin=Depends(require_admin), db=Depends(get_db)):
    def count(sql, params=()):
        return int(db.query_one(sql, params)["c"])
    now = datetime.now(timezone.utc)
    week_ago = (now - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    week_day = (now - timedelta(days=6)).date().isoformat()
    top_modules = db.query(
        "SELECT COALESCE(module_name, 'Free Conversation') AS module, COUNT(*) AS sessions FROM conversations GROUP BY module_name ORDER BY sessions DESC LIMIT 5")
    return {
        "users_total": count("SELECT COUNT(*) AS c FROM users"),
        "users_active": count("SELECT COUNT(*) AS c FROM users WHERE is_active = 1"),
        "users_new_7d": count("SELECT COUNT(*) AS c FROM users WHERE created_at >= ?", (week_ago,)),
        "admins": count("SELECT COUNT(*) AS c FROM users WHERE role = 'admin'"),
        "premium_active": count("SELECT COUNT(DISTINCT user_id) AS c FROM subscriptions WHERE plan = 'premium' AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)", (now_iso(),)),
        "conversations_total": count("SELECT COUNT(*) AS c FROM conversations"),
        "conversations_7d": count("SELECT COUNT(*) AS c FROM conversations WHERE started_at >= ?", (week_ago,)),
        "messages_total": count("SELECT COUNT(*) AS c FROM conversation_messages"),
        "corrections_total": count("SELECT COUNT(*) AS c FROM grammar_corrections"),
        "pronunciation_total": count("SELECT COUNT(*) AS c FROM pronunciation_results"),
        "subscriptions_active": count("SELECT COUNT(*) AS c FROM subscriptions WHERE plan = 'premium' AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)", (now_iso(),)),
        "minutes_week": round(float(db.query_one("SELECT COALESCE(SUM(minutes),0) AS m FROM learning_progress WHERE day >= ?", (week_day,))["m"]), 1),
        "top_modules": [{"module": r["module"], "sessions": r["sessions"]} for r in top_modules],
        "generated_at": now_iso(),
    }


@app.get("/admin/users", tags=["admin"])
def admin_users(search: Optional[str] = Query(default=None), limit: int = Query(default=50, ge=1, le=200),
                offset: int = Query(default=0, ge=0), admin=Depends(require_admin), db=Depends(get_db)):
    where, params = "", []
    if search:
        where = "WHERE u.email LIKE ? OR u.name LIKE ? OR u.phone LIKE ?"
        like = "%" + search.strip().lower() + "%"
        params = [like, like, like]
    rows = db.query(
        "SELECT u.id, u.name, u.email, u.phone, u.role, u.auth_provider, u.is_active, u.created_at, "
        "p.level_id, p.teacher_slug, p.daily_target_minutes "
        "FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id " + where + " ORDER BY u.id DESC LIMIT ? OFFSET ?",
        params + [limit, offset])
    total = db.query_one("SELECT COUNT(*) AS c FROM users u " + where, params)["c"]
    out = []
    for r in rows:
        uid = r["id"]
        out.append({
            "id": uid, "name": r["name"], "email": r["email"], "phone": r["phone"], "role": r["role"],
            "auth_provider": r["auth_provider"], "is_active": bool(r["is_active"]), "created_at": iso_of(r["created_at"]),
            "level": r["level_id"], "teacher": r["teacher_slug"], "plan": current_plan(db, uid),
            "conversations": int(db.query_one("SELECT COUNT(*) AS c FROM conversations WHERE user_id = ?", (uid,))["c"]),
            "corrections": int(db.query_one("SELECT COUNT(*) AS c FROM grammar_corrections WHERE user_id = ?", (uid,))["c"]),
        })
    return {"total": int(total), "limit": limit, "offset": offset, "users": out}


@app.patch("/admin/users/{user_id}", tags=["admin"])
def admin_update_user(user_id: int, body: AdminUserPatchIn, admin=Depends(require_admin), db=Depends(get_db)):
    target = user_by_id(db, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found.")
    if body.role is not None and body.role not in ("user", "admin"):
        raise HTTPException(status_code=422, detail="role must be 'user' or 'admin'.")
    if user_id == admin["id"]:
        if body.role == "user":
            raise HTTPException(status_code=400, detail="You cannot remove your own admin role.")
        if body.is_active is False:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own account.")
    changes = {}
    if body.role is not None and body.role != target["role"]:
        if target["role"] == "admin" and body.role == "user":
            admins = int(db.query_one("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = 1")["c"])
            if admins <= 1:
                raise HTTPException(status_code=400, detail="At least one active admin must remain.")
        db.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        changes["role"] = body.role
    if body.is_active is not None and bool(target["is_active"]) != body.is_active:
        db.execute("UPDATE users SET is_active = ? WHERE id = ?", (1 if body.is_active else 0, user_id))
        changes["is_active"] = body.is_active
    fresh = user_by_id(db, user_id)
    return {"user": public_user(fresh) | {"is_active": bool(fresh["is_active"])}, "changes": changes}


@app.get("/admin/subscriptions", tags=["admin"])
def admin_subscriptions(status: Optional[str] = Query(default=None), limit: int = Query(default=100, ge=1, le=500),
                        admin=Depends(require_admin), db=Depends(get_db)):
    if status:
        rows = db.query("SELECT s.*, u.name AS user_name, u.email AS user_email FROM subscriptions s JOIN users u ON u.id = s.user_id WHERE s.status = ? ORDER BY s.id DESC LIMIT ?", (status, limit))
    else:
        rows = db.query("SELECT s.*, u.name AS user_name, u.email AS user_email FROM subscriptions s JOIN users u ON u.id = s.user_id ORDER BY s.id DESC LIMIT ?", (limit,))
    items = []
    for r in rows:
        item = subscription_payload(r)
        item.update({"id": r["id"], "user_id": r["user_id"], "user_name": r.get("user_name"),
                     "user_email": r.get("user_email"), "created_at": iso_of(r.get("created_at"))})
        items.append(item)
    return {"count": len(items), "subscriptions": items}


@app.post("/admin/subscriptions/{sub_id}/revoke", tags=["admin"])
def admin_revoke_subscription(sub_id: int, admin=Depends(require_admin), db=Depends(get_db)):
    row = db.query_one("SELECT * FROM subscriptions WHERE id = ?", (sub_id,))
    if not row:
        raise HTTPException(status_code=404, detail="Subscription not found.")
    ts = now_iso()
    db.execute("UPDATE subscriptions SET status = 'cancelled', expires_at = ?, updated_at = ? WHERE id = ?", (ts, ts, sub_id))
    fresh = db.query_one("SELECT * FROM subscriptions WHERE id = ?", (sub_id,))
    return {"subscription": subscription_payload(fresh), "message": "Subscription revoked."}


@app.get("/admin/corrections", tags=["admin"])
def admin_corrections(limit: int = Query(default=50, ge=1, le=500), admin=Depends(require_admin), db=Depends(get_db)):
    rows = db.query("SELECT c.*, u.name AS user_name FROM grammar_corrections c JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT ?", (limit,))
    items = []
    for r in rows:
        item = fmt_correction_row(r)
        item["user_id"] = r["user_id"]
        item["user_name"] = r.get("user_name")
        items.append(item)
    return {"count": len(items), "corrections": items}


ADMIN_UI_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>LINGORA AI — Admin</title><style>
:root{--navy:#14213D;--sky:#3A86FF;--purple:#8B5CF6;--ink:#252A34;--line:#e4e9f2}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:#f5f7fb}
header{background:var(--navy);color:#fff;padding:14px 20px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}
header b{letter-spacing:.5px}header input{padding:9px 12px;border-radius:10px;border:0;min-width:260px;flex:1;max-width:460px}
header button{background:var(--sky);color:#fff;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer}
main{max-width:1100px;margin:20px auto;padding:0 16px;display:grid;gap:16px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px}.card b{font-size:24px;display:block}.card span{font-size:12px;color:#64748b}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px;overflow:auto}
h2{margin:0 0 10px;font-size:16px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);white-space:nowrap}
button.small{background:#eef3ff;color:var(--navy);border:1px solid #d5e2ff;border-radius:8px;padding:5px 10px;font-weight:700;cursor:pointer}
.msg{font-size:13px;color:#64748b}.err{color:#b91c1c;font-weight:700}
</style></head><body>
<header><div><b>LINGORA AI</b> · Admin Dashboard</div><input id="tok" type="password" placeholder="Admin JWT (paste token from /auth/login)"><button onclick="load()">Load dashboard</button></header>
<main><div id="msg" class="msg">Paste an admin access token and press Load dashboard. Get one from POST /auth/login with an admin account.</div>
<div id="cards" class="cards"></div><section><h2>Recent users</h2><div id="users"></div></section><section><h2>Subscriptions</h2><div id="subs"></div></section></main>
<script>
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
async function api(path,opts){opts=opts||{};opts.headers=Object.assign({'Authorization':'Bearer '+document.getElementById('tok').value.trim()},opts.headers||{});var r=await fetch(path,opts);var j=await r.json().catch(function(){return {};});if(!r.ok)throw new Error(j.detail||('HTTP '+r.status));return j;}
async function load(){var m=document.getElementById('msg');m.className='msg';m.textContent='Loading...';try{
var s=await api('/admin/stats');var c=document.getElementById('cards');c.innerHTML=[['Users',s.users_total],['Active users',s.users_active],['New (7d)',s.users_new_7d],['Premium',s.premium_active],['Conversations',s.conversations_total],['Corrections',s.corrections_total],['Minutes (7d)',s.minutes_week]].map(function(x){return '<div class="card"><b>'+esc(x[1])+'</b><span>'+esc(x[0])+'</span></div>';}).join('');
var u=await api('/admin/users?limit=25');document.getElementById('users').innerHTML='<table><tr><th>ID</th><th>Name</th><th>Email / Phone</th><th>Role</th><th>Plan</th><th>Active</th><th>Actions</th></tr>'+u.users.map(function(x){return '<tr><td>'+x.id+'</td><td>'+esc(x.name)+'</td><td>'+esc(x.email||x.phone||'')+'</td><td>'+esc(x.role)+'</td><td>'+esc(x.plan)+'</td><td>'+(x.is_active?'yes':'no')+'</td><td><button class="small" onclick="patchUser('+x.id+',{role:\''+(x.role==='admin'?'user':'admin')+'\'})">'+(x.role==='admin'?'Make user':'Make admin')+'</button> <button class="small" onclick="patchUser('+x.id+',{is_active:'+(!x.is_active)+'})">'+(x.is_active?'Deactivate':'Activate')+'</button></td></tr>';}).join('')+'</table>';
var sb=await api('/admin/subscriptions?limit=25');document.getElementById('subs').innerHTML='<table><tr><th>ID</th><th>User</th><th>Plan</th><th>Status</th><th>Provider</th><th>Product</th><th>Expires</th><th>Actions</th></tr>'+sb.subscriptions.map(function(x){return '<tr><td>'+x.id+'</td><td>'+esc(x.user_name||x.user_email||x.user_id)+'</td><td>'+esc(x.plan)+'</td><td>'+esc(x.status)+'</td><td>'+esc(x.provider||'')+'</td><td>'+esc(x.product_id||'')+'</td><td>'+esc(x.expires_at||'')+'</td><td>'+(x.plan==='premium'&&x.status==='active'?'<button class="small" onclick="revoke('+x.id+')">Revoke</button>':'')+'</td></tr>';}).join('')+'</table>';
m.textContent='Signed in as admin. Data refreshed at '+s.generated_at;}catch(e){m.className='msg err';m.textContent=e.message;}}
async function patchUser(id,body){try{await api('/admin/users/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});load();}catch(e){alert(e.message);}}
async function revoke(id){if(!confirm('Revoke this subscription?'))return;try{await api('/admin/subscriptions/'+id+'/revoke',{method:'POST'});load();}catch(e){alert(e.message);}}
</script></body></html>"""


@app.get("/admin/ui", response_class=HTMLResponse, tags=["admin"], include_in_schema=False)
def admin_ui():
    return HTMLResponse(ADMIN_UI_HTML)


# Friendly JSON for validation errors
from fastapi.exceptions import RequestValidationError  # noqa: E402


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    loc = ".".join(str(x) for x in first.get("loc", []) if x != "body")
    msg = first.get("msg", "Invalid request")
    return JSONResponse(status_code=422, content={"detail": "Invalid input" + ((" for '" + loc + "'") if loc else "") + ": " + msg})
