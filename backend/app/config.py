"""Runtime configuration (environment variables / backend/.env)."""
import os

_BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _load_dotenv():
    path = os.path.join(_BASE_DIR, ".env")
    if not os.path.exists(path):
        return
    try:
        with open(path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, val = line.split("=", 1)
                os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))
    except OSError:
        pass


_load_dotenv()


def env(key, default=""):
    return os.environ.get(key, default)


def env_bool(key, default=False):
    raw = os.environ.get(key)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def env_int(key, default):
    try:
        return int(os.environ.get(key, default))
    except (TypeError, ValueError):
        return default


DATABASE_URL = env("DATABASE_URL", "sqlite:///./lingora.db")
JWT_SECRET = env("JWT_SECRET", "dev-secret-change-me-in-production")
JWT_ALGORITHM = "HS256"
JWT_TTL_HOURS = env_int("JWT_TTL_HOURS", 24 * 30)

CORS_ORIGINS = [o.strip() for o in env("CORS_ORIGINS", "*").split(",") if o.strip()]

# ---- AI provider (OpenAI-compatible chat completions; optional) ----
OPENAI_API_KEY = env("OPENAI_API_KEY")
OPENAI_MODEL = env("OPENAI_MODEL", "gpt-4o-mini")
OPENAI_BASE_URL = env("OPENAI_BASE_URL", "https://api.openai.com/v1")
AI_TIMEOUT_SECONDS = float(env("AI_TIMEOUT_SECONDS", "8"))

# ---- Subscriptions / billing verification ----
ALLOW_DEMO_SUBSCRIPTION_VERIFY = env_bool("ALLOW_DEMO_SUBSCRIPTION_VERIFY", True)
PLAY_PACKAGE_NAME = env("PLAY_PACKAGE_NAME", "ai.lingora.app")
GOOGLE_PLAY_ACCESS_TOKEN = env("GOOGLE_PLAY_ACCESS_TOKEN")
PREMIUM_MONTHLY_PRICE_INR = env_int("PREMIUM_MONTHLY_PRICE_INR", 499)
PREMIUM_YEARLY_PRICE_INR = env_int("PREMIUM_YEARLY_PRICE_INR", 3999)
PREMIUM_PRODUCT_IDS = {
    "lingora_premium_monthly": 30,
    "lingora_premium_yearly": 365,
}

# ---- Google sign-in ----
GOOGLE_CLIENT_ID = env("GOOGLE_CLIENT_ID")

# ---- Admin bootstrap ----
ADMIN_EMAIL = env("ADMIN_EMAIL")
ADMIN_PASSWORD = env("ADMIN_PASSWORD")
ADMIN_NAME = env("ADMIN_NAME", "LINGORA Admin")

# ---- Free plan limits (daily, UTC) ----
FREE_DAILY_CONVERSATION_STARTS = env_int("FREE_DAILY_CONVERSATION_STARTS", 6)
FREE_DAILY_CONVERSATION_MESSAGES = env_int("FREE_DAILY_CONVERSATION_MESSAGES", 60)
FREE_DAILY_TUTOR_CALLS = env_int("FREE_DAILY_TUTOR_CALLS", 40)
DEBUG_OTP = env_bool("DEBUG_OTP", True)
