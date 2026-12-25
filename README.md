# LINGORA AI

**Speak confidently. Learn professionally.**

An AI-powered English speaking & learning app: pick a teacher (Alex or Sophia), practice real conversations by voice or text, get instant grammar corrections with simple explanations (and optional Hindi), build professional vocabulary, track daily practice and pronunciation estimates, and follow a 30-minute daily plan (customisable) across 5 levels and 11 career-focused modules.

This folder contains everything:

| # | Deliverable | Location |
|---|---|---|
| 1 | Installable, release-signed Android APK | `bin/LingoraAI-v1.0.1.apk` |
| 2 | Android source (Java WebView shell + native TTS/STT bridge) | `app/src/main/java/ai/lingora/app/MainActivity.java` |
| 3 | App UI/logic (HTML/CSS/JS single-page app) | `app/src/main/assets/{index.html,styles.css,app.js}` |
| 4 | Modular JS sources (edit here, then rebuild `app.js`) | `build/js_parts/p1.js … p7.js` |
| 5 | App manifest, icon, theme resources | `app/src/main/AndroidManifest.xml`, `app/src/main/res/` |
| 6 | Reproducible APK build pipeline (no Gradle/Studio needed) | `build/build_apk.sh`, `build/zipalign.py` |
| 7 | FastAPI backend source | `backend/app/*.py` |
| 8 | PostgreSQL schema + seed DDL | `backend/schema.sql` |
| 9 | App & backend tests (API, rule parity, LLM provider mock, UI E2E, voice-bridge simulation, Live Class E2E, live-app integration) | `backend/tests/`, `build/cdp_test.mjs`, `build/cdp_native_voice_test.mjs`, `build/cdp_live_test.mjs`, `build/cdp_backend_test.mjs`, `build/rule_test.cjs` |
| 10 | Backend packaging & deploy files | `backend/requirements.txt`, `.env.example`, `Dockerfile`, `docker-compose.yml` |
| 11 | Backend API & deployment documentation | `backend/README.md` |
| 12 | Release signing keystore (kept local, never committed) | `bin/lingora-release.keystore` (git-ignored) |
| 13 | UI screenshots from the automated visual QA run | `build/shots/*.png` |

---

## 1. Install the APK on a phone

1. Copy `bin/LingoraAI-v1.0.1.apk` to an Android phone (Android 7.0 / API 24 or newer).
2. Open it; allow "Install unknown apps" for the file manager/browser if asked.
3. Launch **LINGORA AI**. No account or internet is needed for the core app.
4. When you tap the microphone the first time, allow microphone permission.
5. Already installed an earlier build? Uninstall it first, then install this v1.0.1 APK: it is signed with the current local release key, so Android will not accept it as an in-place update over older builds.

### Troubleshooting: "Speech recognition is not available on this device" (fixed in v1.0.1)

v1.0.0 targeted Android 15 (API 35) but its manifest had no `<queries>` block. Starting with Android 11, apps must declare the speech-recognition service (`android.speech.RecognitionService` / `android.speech.action.RECOGNIZE_SPEECH`) to see it; otherwise `SpeechRecognizer.isRecognitionAvailable()` returns `false`, `createSpeechRecognizer()` returns `null`, and the app showed that message even on phones with working speech recognition. Two related app bugs were also fixed (TTS was wrongly skipped when speech recognition reported unavailable, and the mic was blocked from even trying the native fallback).

v1.0.1:
* declares `<queries>` for `android.speech.RecognitionService`, `android.speech.action.RECOGNIZE_SPEECH` and `android.intent.action.TTS_SERVICE` in `AndroidManifest.xml`;
* if the in-app `SpeechRecognizer` is still unavailable, falls back to the system speech-input activity (`ACTION_RECOGNIZE_SPEECH`) via `startActivityForResult` — works with the Google app or the phone's built-in voice service;
* shows clearer guidance if neither exists: *"Voice input is not available on this phone. Enable Google speech services in phone Settings, or type your answer below."*;
* always keeps TTS teacher voice working regardless of speech-recognition availability, and shows *"Voice input was cancelled."* when the system dialog is dismissed.

If v1.0.1 still reports voice input unavailable, the phone has no speech-recognition service enabled: install/enable the **Google** app (Google Speech Services) in Settings → Apps, or use the built-in voice input on your keyboard; typing in LINGORA always works.

### What works offline (inside the APK)

* **Onboarding & auth screen** — name + email (local profile; "Continue with Google / Mobile OTP" show clear "connect backend" guidance since real OAuth/SMS needs the backend). Returning users skip straight to Home.
* **Level Assessment** — 10 multiple-choice questions mapped to 5 levels: Beginner, Elementary, Intermediate, Advanced, Professional. Result sets your starting level. Retake from Progress/Settings.
* **Home Dashboard** — daily plan (default 30 min: 5 vocabulary, 10 conversation, 5 grammar, 5 pronunciation, 5 professional), progress ring, streak, quick actions, 11 professional module cards, and a "Free Conversation" option.
* **Select AI Teacher** — **Alex** (male, professional: business, interviews) and **Sophia** (female, conversational). Switchable anytime; choice persists. Voice speed, accent (British `en-GB` / American `en-US` / Indian `en-IN`), and TTS pitch differ per teacher. *Voice availability depends on the phone's installed Text-to-Speech engine.*
* **Live Conversation** — teacher greets and asks level-appropriate questions; you speak (native SpeechRecognizer) or type. After **you finish**, the app shows the **Correction Card**:
  **Original Sentence · Correct Sentence · What Was Wrong · Simple Explanation · Practice Sentence** (+ Hindi explanation if enabled).
  Listen to the corrected sentence, repeat it aloud/typed for a word-match score, skip, or ask meaning ("What does *deadline* mean?"), request repeat ("Please repeat"), or say "bye" to wrap up. Session context (module, last prompt, level, turn count) is kept; ending shows a **Session Complete** summary saved to history.
* **Live Class — Teacher on Camera** — a video-call style screen where your selected teacher appears on a camera stage with a speaking animation, live captions and a guided lesson board. Four lessons rotate daily (Introduce Yourself Confidently, Speak Clearly at Work, Keep a Conversation Going, Answer “Tell Me About Yourself”), each with 3 sentence patterns and step-by-step teaching → “your turn” → feedback. The teacher speaks with on-device TTS, listens to spoken answers via the mic or accepts typed answers, asks for a retry when an answer is too short, shows the full Correction Card for grammar mistakes (with an easy model sentence), awards practice minutes and ends with a class summary (answers, corrections, minutes, streak) plus **Back to Home / Next live topic / Review corrections**. Voice is muted/unmuted from the class controls, and the hardware Back button ends an active class safely instead of losing progress. Everything runs on-device; no video is streamed or uploaded.
* **Grammar Correction** — type or speak any sentence for instant analysis (40+ rule patterns incl. `I am agree → I agree.`, `He don't know → He doesn't know.`, `I didn't went → I didn't go.`, `Myself Pawan → My name is Pawan.`, `I am having a doubt → I have a question.`, `I reached to office → I reached the office.`, `Today I am going office → Today I am going to the office.`), with recent correction history.
* **Vocabulary** — 48 professional words with meaning, example, Hindi, status `new / learning / mastered`, search and status filters, pronunciation playback.
* **Pronunciation Practice** — select/record a target sentence and read it aloud; get **word accuracy, pronunciation score, speaking speed (WPM), fluency score** and per-word hit/miss. These are **honest estimates computed from speech-recogniser word matching**, clearly labelled as estimates — ordinary ASR cannot do true phonetic analysis.
* **Progress Report** — daily plan completion, weekly minutes, streak, coaching scores (grammar, vocabulary, pronunciation, fluency, overall), conversation history, 7-day chart.
* **Profile & Settings** — edit profile, teacher/level/accent/speed, daily target (10–180 min), reminder on/off + time (in-app reminder while open), Hindi explanations toggle, light/dark theme, optional **AI backend URL**, a privacy note, and two-step **Reset all data**. Nothing is uploaded unless you set a backend URL; audio is only passed to the device's speech recogniser (no recordings stored).
* **Cloud backup?** Not automatic — the offline app stores progress in `localStorage` on the device. See §4.

### Optional backend-powered AI replies (in-app switch)

In **Settings → AI backend URL**, enter your deployed backend base URL (recommended: `https://…`) and press **Save backend URL**. On clean answers and after-correction/after-repeat turns the app then calls `POST {backend}/ai/tutor` (4.5 s timeout). On success a small toast *"AI tutor reply via your backend"* appears and the teacher's lines come from the backend (LLM if `OPENAI_API_KEY` is set there, otherwise the server-side rule coach). On any network/HTTP/timeout error the app **silently falls back** to its built-in offline replies and remains fully usable.

> **HTTPS note:** the manifest targets API 35 without `usesCleartextTraffic`, so Android 9+ blocks plain `http://` from the WebView. Use an HTTPS backend URL (terminate TLS at nginx/Caddy/load balancer). For local LAN testing only, add `android:usesCleartextTraffic="true"` to `<application>` in `app/src/main/AndroidManifest.xml` and rebuild.

---

## 2. Project structure

```
lingora/
├── README.md                     ← this file
├── bin/
│   ├── LingoraAI-v1.0.1.apk      ← release-signed APK (v2+v3)
│   ├── lingora-release.keystore  ← local signing key (git-ignored, never commit!)
│   └── lingora_logo.png
├── app/
│   └── src/main/
│       ├── AndroidManifest.xml   package ai.lingora.app · minSdk 24 · targetSdk 35
│       ├── java/ai/lingora/app/MainActivity.java
│       ├── assets/{index.html, styles.css, app.js}
│       └── res/{mipmap-*/ic_launcher.png, values/strings.xml, values/styles.xml}
├── build/
│   ├── js_parts/p1.js … p7.js    ← app.js sources, concatenated in order by the build
│   ├── build_apk.sh              ← full build+sign+verify pipeline
│   ├── zipalign.py               ← pure-Python 4-byte alignment of STORED entries
│   ├── rule_test.cjs             ← 40 grammar-rule unit cases (Node)
│   ├── cdp_test.mjs              ← 78-check headless-Chromium E2E of the real assets
│   ├── cdp_backend_test.mjs      ← 19-check live app ↔ backend integration
│   ├── cdp_native_voice_test.mjs ← 17-check simulated Android bridge (speech/voice fix)
│   ├── cdp_live_test.mjs         ← 66-check Live Class E2E (join, teach, answer, correction, summary)
│   ├── cdp_live_shots.mjs        ← regenerates Live Class screenshots
│   ├── cdp_shots.mjs             ← regenerates screenshots
│   ├── shots/*.png               ← visual QA screenshots (light + dark)
│   ├── live_shots/*.png          ← Live Class screenshots (light + dark)
│   └── pydeps/                   ← backend runtime deps vendored on the build machine
└── backend/
    ├── README.md                 ← full API reference & deployment guide
    ├── app/{main,db,security,schemas,grammar,scoring,ai,config,content}.py
    ├── schema.sql                ← generated PostgreSQL DDL + seed inserts
    ├── tools/sync_content.cjs    ← regenerates app/content.py from build/js_parts/p3.js
    ├── tests/{test_api.py, test_ai_provider.py, rule_parity.py}
    ├── requirements.txt · .env.example · Dockerfile · docker-compose.yml
    └── .gitignore
```

### How the app is built

`MainActivity` is a single Android `Activity` that hosts a full-screen `WebView` loading `file:///android_asset/index.html`. A `@JavascriptInterface` bridge (`window.Android` / `window.LingoraNative` callbacks) exposes native **TextToSpeech** (`speak`, `stopSpeak`, teacher pitch/speed/accent, voice & `onDone` events back to JS for lip-sync/avatar animation) and **SpeechRecognizer** (`startListen`, `stopListen`, partial + final results, error/timeout/permission handling), plus vibration. Mic permission is requested only when the user taps the mic, with a clear denied-state message and type-instead fallback. No API keys or secrets exist in the APK.

Everything else (screens, grammar rules, conversation engine, Live Class, storage, progress) is in `assets/app.js`, assembled from `build/js_parts/p1.js … p7.js`.

### Rebuild the APK

Requirements on the machine: JDK (`javac`/`java`), Android SDK platform `android-35` (`android.jar`), `r8.jar` (D8), `aapt2`, `apksigner`, `keytool`, `zip`, `python3`, `node` (optional syntax check). Paths can be overridden with `ANDROID_SDK=…`; the SDK is expected at `$HOME/android-sdk` and `r8.jar` at `$SDK/cmdline-tools/latest/lib/r8.jar`.

```bash
cd lingora
LINGORA_KS_PASS='<your keystore password>' bash build/build_apk.sh
# 7 steps: concat JS → javac → D8 → aapt2 → align → keystore → sign+verify
```

Output: `bin/LingoraAI-v1.0.1.apk`. `LINGORA_KS_PASS` is required: it is used to create `bin/lingora-release.keystore` if missing and to sign the APK. To change the version edit `VERSION_NAME`/`VERSION_CODE` in `build/build_apk.sh` and `android:versionName`/`android:versionCode` in `AndroidManifest.xml`.

### Release signing

* Keystore: `bin/lingora-release.keystore` — **local only and git-ignored**; it is not part of the public repository. Alias `lingora`; the password is read from the `LINGORA_KS_PASS` environment variable.
* Certificate DN `CN=LINGORA AI, OU=Mobile, O=LINGORA, L=New Delhi, ST=Delhi, C=IN`, RSA 2048, SHA-256 `f3480ab644a3af84210a20630e16146dae02acb1d2beef37fd62b1840baa6e91`.
* **Back up this keystore and password outside the repo.** Android only accepts updates signed with the same key, and Play Console requires it. The APK in `bin/` is signed with the maintainer's local key.
* Builds from a fresh clone generate their own new keystore (with the password you pass in `LINGORA_KS_PASS`) and therefore produce a differently signed APK.
* Signatures verified on the delivered APK: APK Signature Scheme **v2** and **v3** (v1 JAR signing is not applied because minSdk ≥ 24; this is expected and valid).
* Current APK: **v1.0.1** (versionCode 2), 119,722 bytes, SHA-256 `19c2d98d1369dda818b844412cfdb4f2a875333b8f59186e8920685085c461eb`.
* **Live Class note:** the Live Class feature is included in `app/src/main/assets/{index.html,styles.css,app.js}` and `build/js_parts/p7.js`, and is packaged in the signed `bin/LingoraAI-v1.0.1.apk` (rebuilt 2026-12-25).
* v1.0.1 fixes on-device voice input on Android 11+ (see Troubleshooting below). Because this rebuild uses a new local signing key, install it as a fresh install (uninstall older versions first); it will not install as an in-place update over v1.0.0 or earlier builds.

---

## 3. Backend (FastAPI + PostgreSQL)

See **`backend/README.md`** for the full API reference, configuration table, curl examples, admin dashboard, and production checklist. Quick start:

```bash
cd backend
cp .env.example .env          # edit JWT_SECRET, ADMIN_EMAIL/ADMIN_PASSWORD (and others)
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 8000       # Swagger at http://127.0.0.1:8000/docs
```

PostgreSQL via Docker Compose (API + PostgreSQL 16):

```bash
cd backend && docker compose up --build    # API on :8000, DB on internal :5432
```

### Endpoint summary

| Area | Endpoints |
|---|---|
| Meta | `GET /`, `GET /health` |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/google`, `/auth/otp/request`, `/auth/otp/verify` |
| Profile | `GET /user/profile`, `PUT /user/profile`, `DELETE /user/account` |
| Assessment | `POST /assessment/start`, `POST /assessment/submit` |
| Conversation | `POST /conversation/start`, `POST /conversation/message`, `POST /conversation/end` |
| Learning | `POST /correction/analyze`, `POST /pronunciation/analyze`, `GET /learning/progress`, `POST /learning/progress`, `GET /learning/history`, `GET /vocabulary`, `POST /vocabulary/{vid}/status` |
| Subscriptions | `GET /subscription/plans`, `POST /subscription/verify` |
| AI tutor (public, used by APK) | `POST /ai/tutor` |
| Admin (role `admin`) | `GET /admin/stats`, `GET/PATCH /admin/users[/{id}]`, `GET /admin/subscriptions`, `POST /admin/subscriptions/{id}/revoke`, `GET /admin/corrections`, `GET /admin/ui` (HTML dashboard) |

Database tables: `users`, `user_profiles`, `ai_teachers`, `learning_levels`, `conversations`, `conversation_messages`, `grammar_corrections`, `pronunciation_results`, `vocabulary`, `user_vocabulary`, `learning_progress`, `daily_targets`, `subscriptions` (PostgreSQL DDL + seed data in `backend/schema.sql`; SQLite supported for zero-setup dev/tests).

Security highlights: no keys hardcoded in the APK; PBKDF2-SHA256 password hashing; JWT HS256 with role claims and RBAC on all admin routes; per-IP rate limits; account + data deletion cascade; demo-only subscription/OTP shortcuts are env-gated and must be disabled in production (`ALLOW_DEMO_SUBSCRIPTION_VERIFY=false`, `DEBUG_OTP=false`).

---

## 4. Offline app vs. backend

The APK is **offline-first**: the full learning experience (teacher voices, conversations, corrections, vocabulary, progress, assessment) runs on-device with the deterministic rule engine, so it works with no server and no keys.

The backend is a complete, independently testable service that adds accounts/JWT, cloud persistence, server-side rule coaching, **optional OpenAI-compatible LLM teacher replies** (`OPENAI_API_KEY`), Play Billing / subscription verification and the admin dashboard. The APK talks to it only through the optional **AI backend URL** setting (`POST /ai/tutor` for teacher reply lines). Wiring every backend feature into the app (cloud login, syncing local progress, in-app subscription purchase) would require an app↔API sync layer, OAuth/SMS accounts and Play Billing integration; those server pieces exist and are tested, while the offline app currently keeps its data locally.

---

## 5. Tests & verification (as run in this build environment)

Run from `lingora/`:

```bash
# 1) Grammar rules (JS, 40 cases)
node build/rule_test.cjs
# → ALL RULE TESTS PASSED (40)

# 2) Backend API suite (FastAPI TestClient + temp SQLite, 188 checks)
PYTHONPATH=build/pydeps:backend python3 -W ignore backend/tests/test_api.py
# → === API TEST SUMMARY: 188 passed, 0 failed ===

# 3) JS ↔ Python grammar parity (40 cases)
PYTHONPATH=build/pydeps:backend python3 backend/tests/rule_parity.py
# → === RULE PARITY: 40 cases, 0 mismatches ===

# 4) OpenAI-compatible LLM path via local mock server (22 checks)
PYTHONPATH=build/pydeps:backend python3 backend/tests/test_ai_provider.py
# → === AI PROVIDER PATH: 22 passed, 0 failed ===

# 5) Full UI E2E of the real app assets in headless Chromium (78 checks)
timeout 180 node build/cdp_test.mjs "file://$PWD/app/src/main/assets/index.html"
# → === SUMMARY: 78/78 passed ===

# 6) Simulated Android bridge (hasSpeech()="0"): verifies the v1.0.1 voice fix (17 checks)
timeout 120 node build/cdp_native_voice_test.mjs "file://$PWD/app/src/main/assets/index.html"
# → === NATIVE VOICE BRIDGE: 17/17 passed, 0 failed ===

# 7) Live Class teacher-on-camera E2E (66 checks)
timeout 120 node build/cdp_live_test.mjs "file://$PWD/app/src/main/assets/index.html"
# → === LIVE CLASS E2E: 66/66 passed ===

# 8) Live app ↔ backend integration (needs uvicorn running on :8765, see backend/README §1)
node build/cdp_backend_test.mjs "file://$PWD/app/src/main/assets/index.html" http://127.0.0.1:8765
# → === BACKEND INTEGRATION: 19/19 passed, 0 failed ===
```

(The `build/pydeps` folder is the build machine's vendored Python dependencies; on any normal machine run `pip install -r backend/requirements.txt` instead.)

Visual QA screenshots (phone frame 412×915, light + dark) are in `build/shots/`, with Live Class screenshots in `build/live_shots/`.

---

## 6. Honest limitations & deviations

* **No `.aab`** was produced: the build environment has no Android Studio/Gradle/`bundletool`. The deliverable is a release-signed universal **APK** (suitable for direct install/sideload; Play Console upload can generate an AAB from an Android Studio project or bundletool later).
* **No Kotlin/Jetpack Compose.** The Android layer is a native Java `WebView` shell with native Java TTS/SpeechRecognizer bridges; UI is HTML/CSS/JS. It is clean-room original code, not generated from Android Studio templates.
* **Not installed on a physical device/emulator here.** Verification was: APK structure (`aapt2 dump badging`), v2/v3 signature verification, 4-byte alignment check, embedded-asset byte comparison, and headless-Chromium E2E of the exact same assets with the `window.Android` bridge simulated. Real TTS voice availability/quality, SpeechRecognizer behaviour and microphone permission flows vary by phone and were not exercised on hardware.
* **Live Class teacher is an animated on-device avatar, not a live human video feed.** The screen is styled like a live camera call (teacher on stage, LIVE badge, timer, self tile, live captions, mic/end controls) and is driven by the same on-device TTS, SpeechRecognizer and rule-based grammar engine; no recorded video or person is streamed, and no camera/video permission is used.
* **Voice & pronunciation scoring** depend entirely on the device's TTS/SpeechRecognizer engines. Pronunciation/fluency values are clearly-labelled estimates from ASR word matching, not phonetic analysis. The v1.0.1 manifest `<queries>`/system-fallback fix is verified by compilation, APK manifest dump (`aapt2 dump xmltree`), and the simulated native-bridge test, but was not run on physical phone hardware here.
* **Google Sign-In, Mobile OTP, Play Billing, FCM reminders** are not connected to live external services: OTP is dev-returned (`DEBUG_OTP`), demo subscription verification is a gated demo path (real Play verification code is present but untested against Google), Google auth verifies via tokeninfo when `GOOGLE_CLIENT_ID` is configured (not exercised with a real Google token). In-app reminders work while the app is open; no push notifications are sent.
* **PostgreSQL path** shares the same SQL as SQLite and `schema.sql` / `docker-compose.yml` are provided, but all automated tests ran against SQLite on this machine (no live PostgreSQL server / `psycopg` driver here). Docker files were not executed here.
* **OpenAI path** was verified with a local mock chat-completions server (auth header, prompts, fallbacks), not against a live OpenAI account.
* **Backend state**: rate-limiter, OTP and assessment sessions are in-memory (single worker); no Alembic migrations or Play RTDN webhooks are included. See `backend/README.md` §11 for the production checklist.
* **App ↔ backend**: only `POST /ai/tutor` is used by the APK (optional, via Settings); local progress is not auto-synced to the backend.

---

## 7. Quick checklist to publish

1. Back up your local release keystore and its password outside the repository.
2. Deploy the backend over HTTPS (PostgreSQL, strong `JWT_SECRET`, new admin password, `DEBUG_OTP=false`, `ALLOW_DEMO_SUBSCRIPTION_VERIFY=false`, optional `OPENAI_API_KEY`, Play service-account token).
3. Install `bin/LingoraAI-v1.0.1.apk` on test phones; check TTS voices and speech recognition behaviour.
4. Optionally generate an `.aab` and set up Play Billing + a sync layer for cross-device accounts.
