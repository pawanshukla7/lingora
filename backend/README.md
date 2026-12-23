# LINGORA AI — Backend API

FastAPI backend for **LINGORA AI** (*Speak confidently. Learn professionally.*).
It provides JWT authentication, profiles, level assessment, live-conversation
storage, grammar correction, pronunciation estimates, vocabulary, progress,
subscriptions and an admin dashboard — plus a public `/ai/tutor` endpoint that
the Android app can optionally use for AI teacher replies.

The app is **offline-first** (full rule engine inside the APK). Running this
backend is optional; it adds accounts, cloud history, real LLM replies and
subscription/Play verification.

---

## 1. Quick start (local, SQLite)

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # edit JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
uvicorn app.main:app --reload --port 8000
```

* API: <http://127.0.0.1:8000> · Swagger docs: <http://127.0.0.1:8000/docs>
* Health check: `curl http://127.0.0.1:8000/health`
* Tables + seed data (2 teachers, 5 levels, 48 vocabulary words) are created
  automatically on startup in `lingora.db` (SQLite by default).
* Set `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env` before starting to bootstrap an
  admin account (created if missing, promoted to `role=admin` if it exists).

## 2. PostgreSQL + Docker Compose

```bash
cd backend
cp .env.example .env          # edit secrets
docker compose up --build     # FastAPI on :8000 + PostgreSQL 16
```

* The compose file overrides `DATABASE_URL` to
  `postgresql://lingora:<POSTGRES_PASSWORD>@db:5432/lingora`.
* `psycopg[binary]` is installed in the Docker image. For a bare-metal
  PostgreSQL deployment install it with `pip install "psycopg[binary]>=3.1"`.
* `schema.sql` contains the full PostgreSQL DDL + seed inserts. It is generated
  from `app/db.py` (`python -m app.db --dump-schema`) and can be applied manually:

  ```bash
  psql "$DATABASE_URL" -f schema.sql
  ```

  The API also runs the same idempotent `CREATE TABLE IF NOT EXISTS` DDL on
  startup, so `schema.sql` is optional.

### Database tables

| Table | Purpose |
|---|---|
| `users` | accounts (email and/or phone, PBKDF2-SHA256 password hash, role `user`/`admin`, provider, active flag) |
| `user_profiles` | level, selected teacher, accent, voice speed, Hindi explanations, daily target, reminder, theme |
| `ai_teachers` | seeded teachers: `alex` (male, professional) and `sophia` (female, conversational) |
| `learning_levels` | seeded 5 levels: Beginner, Elementary, Intermediate, Advanced, Professional |
| `conversations` | conversation sessions (module, teacher, turns, corrections, seconds, end reason) |
| `conversation_messages` | user/teacher messages with optional voice flag + ASR confidence |
| `grammar_corrections` | every original/corrected sentence + issues JSON (wrong, right, why, hindi, practice) |
| `pronunciation_results` | word-match accuracy, WPM, fluency, overall estimate + per-word hits |
| `vocabulary` | seeded 48-word professional vocabulary catalog |
| `user_vocabulary` | per-user status: `learning` / `mastered` (absence = `new`) |
| `learning_progress` | minutes per user per day per bucket (`vocab`, `conversation`, `grammar`, `pronunciation`, `professional`) |
| `daily_targets` | per-user daily target minutes, reminder flag/time |
| `subscriptions` | plan history (`free`/`premium`), provider, purchase token, verified flag, expiry |

`DATABASE_URL=sqlite:///relative/or/absolute/path.db` (default) or
`postgresql://user:pass@host:5432/dbname`. The same SQL runs on both engines
placeholders are translated automatically; flags are stored as `0/1` integers.

---

## 3. Configuration (environment / `backend/.env`)

See `.env.example` for the full annotated list. Key variables:

| Variable | Default | Notes |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./lingora.db` | or `postgresql://…` |
| `JWT_SECRET` | dev placeholder | **must** be a long random string in production (32+ chars) |
| `JWT_TTL_HOURS` | `720` | access-token lifetime (HS256) |
| `CORS_ORIGINS` | `*` | comma-separated allowed origins |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | empty | bootstrap admin account on startup |
| `OPENAI_API_KEY` | empty | empty ⇒ rule engine only; set ⇒ LLM replies with rule fallback |
| `OPENAI_MODEL`, `OPENAI_BASE_URL`, `AI_TIMEOUT_SECONDS` | `gpt-4o-mini`, `https://api.openai.com/v1`, `8` | any OpenAI-compatible chat-completions API |
| `FREE_DAILY_CONVERSATION_STARTS` | `6` | free-plan daily limit (UTC) |
| `FREE_DAILY_CONVERSATION_MESSAGES` | `60` | free-plan daily user messages |
| `FREE_DAILY_TUTOR_CALLS` | `40` | `/ai/tutor` requests per IP per 10 minutes |
| `PREMIUM_MONTHLY_PRICE_INR`, `PREMIUM_YEARLY_PRICE_INR` | `499`, `3999` | sample prices shown by `/subscription/plans` |
| `PLAY_PACKAGE_NAME` | `ai.lingora.app` | Play Console package for verification |
| `GOOGLE_PLAY_ACCESS_TOKEN` | empty | OAuth token with Play Developer API access |
| `ALLOW_DEMO_SUBSCRIPTION_VERIFY` | `true` | accepts `demo-…` tokens without payment — **set `false` in production** |
| `GOOGLE_CLIENT_ID` | empty | audience for `POST /auth/google` token verification |
| `DEBUG_OTP` | `true` | returns `dev_code` from `/auth/otp/request` — **set `false` in production** |

---

## 4. Authentication & authorization

* `POST /auth/register` → `{access_token, token_type:"bearer", user, profile}`
* Send `Authorization: Bearer <access_token>` on protected routes.
* Passwords are hashed with PBKDF2-HMAC-SHA256 (200 000 iterations, random salt).
  JWTs are HS256 with `sub`, `role`, `iat`, `exp`.
* Roles: `user` and `admin`. Admin routes depend on `require_admin` and return
  **403** for normal users (verified by tests). Admins cannot demote or
  deactivate themselves, and the last active admin is protected.
* Users can permanently delete their account and all learning data with
  `DELETE /user/account` (`{"password": "...", "confirm": "DELETE"}`); all
  related rows are removed through `ON DELETE CASCADE`.
* Phone accounts created through OTP have an empty password hash; they can only
  log in via OTP and can delete their account with an empty `password`.

Rate limiting (in-memory, per process): registration 20/h per IP, login 30/10 min
per IP, OTP requests 5/10 min per phone+IP, `/ai/tutor` 40/10 min per IP.
For multi-worker production use a shared store (e.g. Redis) for these counters
and for OTP/assessment sessions (currently in-memory).

---

## 5. API reference

Protected routes require `Authorization: Bearer <token>` (marked **JWT** below).
Interactive docs: `/docs`.

### Meta

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/` | – | service name/version |
| GET | `/health` | – | `{status:"ok", version, time}` (checks DB) |

### Auth

| Method | Path | Body | Description |
|---|---|---|---|
| POST | `/auth/register` | `{name, email? , phone?, password}` | email or phone required; 409 if taken |
| POST | `/auth/login` | `{email? \| phone?, password}` | returns token + user + profile |
| POST | `/auth/google` | `{id_token}` | verifies via Google tokeninfo; 503 if `GOOGLE_CLIENT_ID` unset |
| POST | `/auth/otp/request` | `{phone}` | generates 6-digit OTP (5 min); connect an SMS provider in `main.py`; `dev_code` only when `DEBUG_OTP=true` |
| POST | `/auth/otp/verify` | `{phone, code, name?}` | single-use, max 5 attempts; creates/logs in phone user |

### Profile

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/user/profile` | JWT | user + profile (level, teacher, accent, speed, Hindi flag, target, reminder, theme, subscription) |
| PUT | `/user/profile` | JWT | update any of `name, level (1-5), teacher (alex\|sophia), accent (en-US\|en-GB\|en-IN), voice_speed (0.5-2), hindi_explanations, daily_target_minutes (10-180), reminder_enabled, reminder_time (HH:MM), theme (light\|dark)` |
| DELETE | `/user/account` | JWT | permanent account + data deletion (`confirm:"DELETE"`, password required if set) |

### Level assessment

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/assessment/start` | JWT | returns `session_id`, 10 multiple-choice questions (answers not exposed) |
| POST | `/assessment/submit` | JWT | `{session_id, answers:[...]}`; answers are option indices. Score 0–1→Beginner(1), 2–3→Elementary(2), 4–6→Intermediate(3), 7–8→Advanced(4), 9–10→Professional(5). Updates `user_profiles.level_id`, returns `score, level, review, profile`. Sessions are one-time and owner-only (403 for another user) |

### Conversations

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/conversation/start` | JWT | `{module_id?}` (or `{}` for Free Conversation). Returns `conversation_id, module, teacher, greeting, first_prompt, level, plan`. Free plan: max `FREE_DAILY_CONVERSATION_STARTS` sessions per UTC day → **402** |
| POST | `/conversation/message` | JWT | `{conversation_id, text, is_voice?, confidence?}`. Runs the grammar engine on `text`; returns `{turn, correction, reply:{lines, advance, wrap_up, source, practice?}, ended}`. If issues exist ⇒ correction card data + repeat practice sentence. Clean answers get teaching feedback + the next prompt (or a wrap-up on "bye"; the conversation auto-ends and minutes are awarded). Free plan message limit → **402**; ended conversation → **409** |
| POST | `/conversation/end` | JWT | `{conversation_id, reason?}`; stores seconds/end reason, awards `conversation` minutes (and `professional` for modules), idempotent (`already_ended:true`) |

### Learning

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/correction/analyze` | JWT | `{text}` → `{original, corrected, changed, clean, issues:[{rule, wrong, right, why, hindi, practice}], card:{original_sentence, correct_sentence, what_was_wrong, simple_explanation, practice_sentence}}`. Saved to history; +0.5 `grammar` minutes when issues were fixed |
| POST | `/pronunciation/analyze` | JWT | `{target, spoken, seconds?}` → **estimate** from ASR word matching: `accuracy, pronunciation_score, wpm, fluency, score, matched_words, target_word_count, filler_count, words:[{w,hit}], note, estimate_note`. Awards `pronunciation` minutes |
| GET | `/vocabulary` | JWT | full catalog + per-user status; optional `?status=new\|learning\|mastered`, `?search=` |
| POST | `/vocabulary/{vid}/status` | JWT | `{status: new\|learning\|mastered}` (`new` removes the user entry) |
| GET | `/learning/progress` | JWT | today's target split & minutes per bucket, 7-day week, streak, totals, coaching scores (`grammar, vocabulary, pronunciation, fluency, overall, avg_words_per_answer, avg_wpm, turns, clean_turns`), vocab counts |
| POST | `/learning/progress` | JWT | `{bucket, minutes, day?}`; aliases accepted (`speaking`→`conversation`, `vocabulary`→`vocab`, etc.) |
| GET | `/learning/history` | JWT | `?limit=20` recent conversations, corrections (without Hindi text) and pronunciation results + total counts |

### Subscriptions

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/subscription/plans` | – | Free + Premium plans, prices, features, limits |
| POST | `/subscription/verify` | JWT | `{provider:"play"\|"demo", purchase_token, product_id}`. `lingora_premium_monthly` = 30 days, `lingora_premium_yearly` = 365 days. With Play credentials the purchase is verified against the Google Play Developer API and expiry is taken from Google. A token already linked to another active premium account → **409**. Without credentials, `provider:"play"` + non-demo token → **503**; `demo-…` tokens (≥10 chars) activate Premium without payment only while `ALLOW_DEMO_SUBSCRIPTION_VERIFY=true` |

### Public AI tutor (used by the APK's optional backend URL)

`POST /ai/tutor` — no JWT required, rate-limited per IP. Request:

```json
{
  "text": "I am agree",
  "level": 3,
  "teacher": "alex",
  "module": "interview",
  "last_prompt": "Why do you want this role?",
  "corrected": "I agree.",
  "after_correction": false,
  "after_repeat": false,
  "repeated_well": true
}
```

Response:

```json
{
  "lines": ["Good effort. Let's correct one point — listen and repeat after me:", "I agree with your point."],
  "advance": true,
  "wrap_up": false,
  "source": "rule",
  "correction": {"original": "I am agree", "corrected": "I agree.", "clean": false, "issues": [ ... ]}
}
```

* The correction object is always computed by the deterministic rule engine.
* For **clean** answers, after-correction/after-repeat turns, `lines` come from
  the LLM when `OPENAI_API_KEY` is set (`source:"ai"`), otherwise from the
  built-in rule coach (`source:"rule"`). Any LLM error/timeout falls back
  silently to rules.
* Closing turns ("bye"), repeat requests ("Please repeat that"), vocabulary
  meaning questions and short-answer nudges are always handled by rules — the
  LLM is never asked to invent the next question; the APK appends its own next
  prompt when `advance` is true.
* LLM system prompt: selected teacher persona (Alex/Sophia), level name, module
  name, 1–2 short warm sentences, plain text only, no emojis/markdown, no
  follow-up questions, never invent errors. Markdown bold/bullets are stripped
  from the response and it is capped at 4 lines / 75 words.

### Admin (RBAC `role=admin`)

| Method | Path | Description |
|---|---|---|
| GET | `/admin/stats` | users, active users, new in 7 days, admins, active premium, conversations/messages/corrections/pronunciation counts, minutes this week, top 5 modules |
| GET | `/admin/users` | `?search=&limit=&offset=` with plan, level, teacher, conversation/correction counts |
| PATCH | `/admin/users/{id}` | `{role?:"user"\|"admin", is_active?:bool}` — guards against self-demotion/deactivation |
| GET | `/admin/subscriptions` | `?status=&limit=` with user info |
| POST | `/admin/subscriptions/{id}/revoke` | sets status `cancelled`, expiry now |
| GET | `/admin/corrections` | `?limit=` recent corrections with user names (no Hindi text) |
| GET | `/admin/ui` | single-file HTML dashboard — paste an admin JWT (get it from `POST /auth/login`) and load stats/users/subscriptions; promote/deactivate users and revoke subscriptions |

---

## 6. Grammar engine

`app/grammar.py` is a Python port of the APK's JavaScript rule engine
(`build/js_parts/p2.js`): 40+ rules with `wrong`, `right`, `why` (simple
English), `hindi` (Hindi explanation) and `practice` sentence, followed by
`polish_sentence` (capitalisation, `I`, spacing, punctuation).

Spec examples verified by tests:

| Input | Corrected | Rule |
|---|---|---|
| `I am agree` | `I agree.` | `agree_verb` |
| `He don't know` | `He doesn't know.` | `he_dont` |
| `I didn't went` | `I didn't go.` | `aux_past_base` |
| `Myself Pawan` | `My name is Pawan.` | `myself_intro` |
| `I am having a doubt` | `I have a question.` | `having_doubt` |
| `I reached to office` | `I reached the office.` | `reached_to` |
| `Today I am going office` | `Today I am going to the office.` | `going_to_place` |

`backend/tests/rule_parity.py` confirms the Python and JavaScript engines
produce identical corrections and rule lists on all 40 reference cases.

## 7. Honest scoring notes

* `/pronunciation/analyze` is an **estimate** derived from the speech
  recognizer's transcript (word-level match against the target, pace in WPM,
  completeness, filler words). Ordinary ASR cannot perform true phonetic
  analysis; responses include `note` and `estimate_note` stating this, and the
  APK labels the numbers as estimates.
* Progress scores are coaching estimates derived from corrections, vocabulary
  mastery, pronunciation estimates and answer length/pace — not exam results.

---

## 8. Example calls

```bash
BASE=http://127.0.0.1:8000

# Register and keep the token
TOKEN=$(curl -s -X POST $BASE/auth/register -H 'Content-Type: application/json' \
  -d '{"name":"Pawan","email":"pawan@example.com","password":"Secret123!"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
AUTH="Authorization: Bearer $TOKEN"

# Update preferences (Sophia, Intermediate, Hindi explanations, 45 min target)
curl -s -X PUT $BASE/user/profile -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"teacher":"sophia","level":3,"hindi_explanations":true,"daily_target_minutes":45}'

# Check a sentence
curl -s -X POST $BASE/correction/analyze -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"text":"I am having a doubt"}'

# Start an interview conversation and answer
CID=$(curl -s -X POST $BASE/conversation/start -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"module_id":"interview"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["conversation_id"])')
curl -s -X POST $BASE/conversation/message -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"conversation_id\":$CID,\"text\":\"I didn't went to office yesterday\"}"
curl -s -X POST $BASE/conversation/end -H "$AUTH" -H 'Content-Type: application/json' \
  -d "{\"conversation_id\":$CID}"

# Pronunciation estimate
curl -s -X POST $BASE/pronunciation/analyze -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"target":"I reached the office early.","spoken":"I reached the office early","seconds":4.2}'

# Progress + history
curl -s $BASE/learning/progress -H "$AUTH"
curl -s "$BASE/learning/history?limit=5" -H "$AUTH"

# Demo Premium upgrade (requires ALLOW_DEMO_SUBSCRIPTION_VERIFY=true)
curl -s -X POST $BASE/subscription/verify -H "$AUTH" -H 'Content-Type: application/json' \
  -d '{"provider":"demo","purchase_token":"demo-lingora-premium-0001","product_id":"lingora_premium_monthly"}'

# Public tutor (no auth)
curl -s -X POST $BASE/ai/tutor -H 'Content-Type: application/json' \
  -d '{"text":"I am working on a new project with my team.","level":3,"teacher":"sophia","module":"interview"}'

# Admin
ADMIN_TOKEN=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"ChangeThisAdminPassword!"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["access_token"])')
curl -s $BASE/admin/stats -H "Authorization: Bearer $ADMIN_TOKEN"
# Then open $BASE/admin/ui in a browser, paste the admin token, press "Load dashboard".
```

---

## 9. Connecting the Android app

In the APK: **Profile & Settings → AI backend URL** → paste your API base URL
(e.g. `https://api.yourdomain.com`) → **Save backend URL**.

* When set, the app calls `POST {backend}/ai/tutor` (4.5 s timeout) on clean
  answers and after-correction/after-repeat turns, shows a small toast
  *"AI tutor reply via your backend"* and uses the returned `lines`. On any
  network/HTTP error or timeout it silently falls back to the offline reply.
* **Use HTTPS in production** — Android 9+ blocks cleartext HTTP in WebView by
  default, so `http://` URLs on a real phone will fail (and silently fall back
  to offline mode). Terminate TLS at your reverse proxy (nginx, Caddy, Traefik,
  a cloud load balancer…). For local LAN testing only, you may add
  `android:usesCleartextTraffic="true"` to `<application>` in
  `app/src/main/AndroidManifest.xml` and rebuild.
* The APK never contains API keys; `OPENAI_API_KEY`, Play credentials and
  `JWT_SECRET` live only in the server environment.

### Deploying to a server (outline)

```bash
# 1) Copy backend/ to the server; create .env from .env.example with strong secrets,
#    DATABASE_URL=postgresql://..., DEBUG_OTP=false, ALLOW_DEMO_SUBSCRIPTION_VERIFY=false,
#    ADMIN_EMAIL/ADMIN_PASSWORD, optional OPENAI_API_KEY, GOOGLE_PLAY_ACCESS_TOKEN.
# 2) Start it
docker compose up -d --build          # or: uvicorn app.main:app --host 127.0.0.1 --port 8000
# 3) Put nginx/Caddy in front for HTTPS, e.g. proxy_pass http://127.0.0.1:8000;
# 4) Verify: curl https://api.yourdomain.com/health
```

Run a single uvicorn worker (or add a shared store) because the rate limiter,
OTP store and assessment sessions are in-memory; database state is durable.

---

## 10. Tests

All tests run without external services (SQLite + in-process mocks).
From the `lingora/` project root:

```bash
# 188 checks: every endpoint incl. auth, assessment mapping, conversations,
# corrections, pronunciation, vocab, progress, subscription, admin RBAC,
# account deletion, OpenAPI paths, /ai/tutor
PYTHONPATH=build/pydeps:backend python3 backend/tests/test_api.py

# 40 cases: Python grammar engine == JavaScript engine (rule ids + corrected text)
PYTHONPATH=build/pydeps:backend python3 backend/tests/rule_parity.py

# 22 checks: OpenAI-compatible LLM path via a local mock (auth header, model,
# prompts, after-correction/after-repeat context, rule-only intents, 500 and
# unreachable fallbacks)
PYTHONPATH=build/pydeps:backend python3 backend/tests/test_ai_provider.py

# 19 checks: the real APK web assets in headless Chromium talking to a live
# uvicorn server (backend URL saved in Settings, /ai/tutor used, toast shown,
# repeat cycle, offline fallback, Session Complete summary)
#   (start the API on :8765 first — see section 1)
node build/cdp_backend_test.mjs "file://$PWD/app/src/main/assets/index.html" http://127.0.0.1:8765
```

Expected last lines: `188 passed, 0 failed`, `RULE PARITY: 40 cases, 0 mismatches`,
`AI PROVIDER PATH: 22 passed, 0 failed`, `BACKEND INTEGRATION: 19/19 passed`.

The committed `build/pydeps/` directory is only used on the build machine; on a
normal machine install dependencies with `pip install -r requirements.txt`.

## 11. Known limitations / production checklist

* [ ] Change `JWT_SECRET`, admin password, PostgreSQL password; never ship `.env`.
* [ ] `DEBUG_OTP=false` and connect a real SMS provider in `otp_request()`.
* [ ] `ALLOW_DEMO_SUBSCRIPTION_VERIFY=false`; configure `GOOGLE_PLAY_ACCESS_TOKEN`
      and Play Billing products matching `PREMIUM_PRODUCT_IDS`.
* [ ] Restrict `CORS_ORIGINS` if you expose browser clients.
* [ ] Run behind HTTPS; keep a single worker or move rate-limit/OTP/assessment
      state to Redis for multiple workers.
* [ ] `POST /auth/google` relies on Google's tokeninfo endpoint; configure
      `GOOGLE_CLIENT_ID` (add `GOOGLE_CLIENT_SECRET` + code exchange if you need
      server-side auth-code flow).
* [ ] The Google Play verification branch (`_verify_play_purchase`) and the
      PostgreSQL driver path are implemented but were **not** exercised against
      live Google Play / a live PostgreSQL server in the build environment;
      SQLite + mocked OpenAI paths are covered by automated tests.
* [ ] No Alembic migration tooling is included; schema changes are applied via
      the idempotent DDL in `app/db.py` / `schema.sql`. Add Alembic before
      evolving production schemas.
* [ ] Webhooks/refund handling for subscriptions (Play RTDN) are not included;
      `POST /admin/subscriptions/{id}/revoke` and expiry checks are provided.
