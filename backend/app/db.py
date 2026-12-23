"""Database layer. SQLite for local development (default) and PostgreSQL for production.

Set DATABASE_URL=postgresql://user:pass@host:5432/lingora and install `psycopg[binary]`.
The database schema is created automatically on startup (idempotent).
"""
import os
import sqlite3
from datetime import datetime, timezone

from . import config
from .content import VOCAB

IS_PG = config.DATABASE_URL.startswith(("postgresql://", "postgres://"))


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def today_str():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


# --------------------------------------------------------------------------
# Schema (SQLite and PostgreSQL variants kept in sync; schema.sql is generated
# from PG_SCHEMA by `python -m app.db --dump-schema`).
# --------------------------------------------------------------------------
SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  auth_provider TEXT NOT NULL DEFAULT 'email',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level_id INTEGER NOT NULL DEFAULT 1,
  teacher_slug TEXT NOT NULL DEFAULT 'alex',
  accent TEXT NOT NULL DEFAULT 'en-US',
  voice_speed REAL NOT NULL DEFAULT 1.0,
  hindi_explanations INTEGER NOT NULL DEFAULT 0,
  daily_target_minutes INTEGER NOT NULL DEFAULT 30,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_time TEXT NOT NULL DEFAULT '19:00',
  theme TEXT NOT NULL DEFAULT 'light',
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS ai_teachers (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,
  style TEXT NOT NULL,
  accent_default TEXT NOT NULL DEFAULT 'en-US',
  pitch REAL NOT NULL DEFAULT 1.0,
  rate REAL NOT NULL DEFAULT 1.0,
  description TEXT,
  avatar_key TEXT
);
CREATE TABLE IF NOT EXISTS learning_levels (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  min_score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id TEXT,
  module_name TEXT NOT NULL DEFAULT 'Free Conversation',
  teacher_slug TEXT NOT NULL DEFAULT 'alex',
  started_at TEXT NOT NULL,
  ended_at TEXT,
  turns INTEGER NOT NULL DEFAULT 0,
  corrections INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER NOT NULL DEFAULT 0,
  ended_reason TEXT
);
CREATE TABLE IF NOT EXISTS conversation_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  is_voice INTEGER NOT NULL DEFAULT 0,
  confidence REAL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS grammar_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  original TEXT NOT NULL,
  corrected TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  module TEXT,
  source TEXT NOT NULL DEFAULT 'analyzer',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pronunciation_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  spoken TEXT NOT NULL,
  accuracy INTEGER NOT NULL,
  pronunciation_score INTEGER NOT NULL,
  wpm INTEGER,
  fluency INTEGER NOT NULL,
  word_match_json TEXT NOT NULL,
  seconds REAL,
  level INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vocabulary (
  id INTEGER PRIMARY KEY,
  word TEXT UNIQUE NOT NULL,
  pos TEXT,
  meaning TEXT NOT NULL,
  hindi_hint TEXT,
  example TEXT,
  level INTEGER NOT NULL DEFAULT 3,
  category TEXT
);
CREATE TABLE IF NOT EXISTS user_vocabulary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vocabulary_id INTEGER NOT NULL REFERENCES vocabulary(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'learning',
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, vocabulary_id)
);
CREATE TABLE IF NOT EXISTS learning_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  bucket TEXT NOT NULL,
  minutes REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, day, bucket)
);
CREATE TABLE IF NOT EXISTS daily_targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  target_minutes INTEGER NOT NULL DEFAULT 30,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_time TEXT NOT NULL DEFAULT '19:00',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT,
  purchase_token TEXT,
  product_id TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON conversation_messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_corrections_user ON grammar_corrections(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pron_user ON pronunciation_results(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_progress_user_day ON learning_progress(user_id, day);
CREATE INDEX IF NOT EXISTS idx_user_vocab_user ON user_vocabulary(user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id);
"""

_TABLES_PG = [
    """CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  auth_provider TEXT NOT NULL DEFAULT 'email',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    """CREATE TABLE IF NOT EXISTS user_profiles (
  user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level_id INTEGER NOT NULL DEFAULT 1,
  teacher_slug TEXT NOT NULL DEFAULT 'alex',
  accent TEXT NOT NULL DEFAULT 'en-US',
  voice_speed DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  hindi_explanations INTEGER NOT NULL DEFAULT 0,
  daily_target_minutes INTEGER NOT NULL DEFAULT 30,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_time TEXT NOT NULL DEFAULT '19:00',
  theme TEXT NOT NULL DEFAULT 'light',
  updated_at TIMESTAMPTZ
)""",
    """CREATE TABLE IF NOT EXISTS ai_teachers (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  gender TEXT NOT NULL,
  style TEXT NOT NULL,
  accent_default TEXT NOT NULL DEFAULT 'en-US',
  pitch DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  rate DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  description TEXT,
  avatar_key TEXT
)""",
    """CREATE TABLE IF NOT EXISTS learning_levels (
  id INTEGER PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  min_score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0
)""",
    """CREATE TABLE IF NOT EXISTS conversations (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_id TEXT,
  module_name TEXT NOT NULL DEFAULT 'Free Conversation',
  teacher_slug TEXT NOT NULL DEFAULT 'alex',
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  turns INTEGER NOT NULL DEFAULT 0,
  corrections INTEGER NOT NULL DEFAULT 0,
  seconds INTEGER NOT NULL DEFAULT 0,
  ended_reason TEXT
)""",
    """CREATE TABLE IF NOT EXISTS conversation_messages (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  is_voice INTEGER NOT NULL DEFAULT 0,
  confidence DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    """CREATE TABLE IF NOT EXISTS grammar_corrections (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id BIGINT REFERENCES conversations(id) ON DELETE SET NULL,
  original TEXT NOT NULL,
  corrected TEXT NOT NULL,
  issues_json TEXT NOT NULL,
  module TEXT,
  source TEXT NOT NULL DEFAULT 'analyzer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    """CREATE TABLE IF NOT EXISTS pronunciation_results (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  spoken TEXT NOT NULL,
  accuracy INTEGER NOT NULL,
  pronunciation_score INTEGER NOT NULL,
  wpm INTEGER,
  fluency INTEGER NOT NULL,
  word_match_json TEXT NOT NULL,
  seconds DOUBLE PRECISION,
  level INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    """CREATE TABLE IF NOT EXISTS vocabulary (
  id INTEGER PRIMARY KEY,
  word TEXT UNIQUE NOT NULL,
  pos TEXT,
  meaning TEXT NOT NULL,
  hindi_hint TEXT,
  example TEXT,
  level INTEGER NOT NULL DEFAULT 3,
  category TEXT
)""",
    """CREATE TABLE IF NOT EXISTS user_vocabulary (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vocabulary_id INTEGER NOT NULL REFERENCES vocabulary(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'learning',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, vocabulary_id)
)""",
    """CREATE TABLE IF NOT EXISTS learning_progress (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  bucket TEXT NOT NULL,
  minutes DOUBLE PRECISION NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, day, bucket)
)""",
    """CREATE TABLE IF NOT EXISTS daily_targets (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  target_minutes INTEGER NOT NULL DEFAULT 30,
  reminder_enabled INTEGER NOT NULL DEFAULT 1,
  reminder_time TEXT NOT NULL DEFAULT '19:00',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    """CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT,
  purchase_token TEXT,
  product_id TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)""",
    "CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id, started_at)",
    "CREATE INDEX IF NOT EXISTS idx_messages_conv ON conversation_messages(conversation_id)",
    "CREATE INDEX IF NOT EXISTS idx_corrections_user ON grammar_corrections(user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_pron_user ON pronunciation_results(user_id, created_at)",
    "CREATE INDEX IF NOT EXISTS idx_progress_user_day ON learning_progress(user_id, day)",
    "CREATE INDEX IF NOT EXISTS idx_user_vocab_user ON user_vocabulary(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id)",
]


# --------------------------------------------------------------------------
# Connection wrapper
# --------------------------------------------------------------------------
class Database:
    def __init__(self, raw, is_pg):
        self.raw = raw
        self.is_pg = is_pg

    def _sql(self, sql):
        return sql.replace("?", "%s") if self.is_pg else sql

    def execute(self, sql, params=()):
        cur = self.raw.cursor()
        cur.execute(self._sql(sql), tuple(params))
        return cur

    def query(self, sql, params=()):
        cur = self.execute(sql, params)
        return [dict(r) for r in cur.fetchall()]

    def query_one(self, sql, params=()):
        rows = self.query(sql, params)
        return rows[0] if rows else None

    def insert(self, sql, params=()):
        if self.is_pg:
            row = self.query_one(sql.rstrip().rstrip(";") + " RETURNING id", params)
            return row["id"] if row else None
        cur = self.execute(sql, params)
        return cur.lastrowid

    def commit(self):
        self.raw.commit()

    def rollback(self):
        try:
            self.raw.rollback()
        except Exception:
            pass

    def close(self):
        try:
            self.raw.close()
        except Exception:
            pass


def _sqlite_path():
    url = config.DATABASE_URL
    if url.startswith("sqlite:////"):
        return "/" + url[len("sqlite:////"):]
    if url.startswith("sqlite:///"):
        return url[len("sqlite:///"):]
    if url in ("sqlite://", "sqlite:///:memory:"):
        return ":memory:"
    return "lingora.db"


def connect():
    if IS_PG:
        try:
            import psycopg
            from psycopg.rows import dict_row
        except Exception as exc:  # pragma: no cover
            raise RuntimeError("PostgreSQL selected but psycopg is not installed. Run: pip install 'psycopg[binary]'") from exc
        raw = psycopg.connect(config.DATABASE_URL, row_factory=dict_row)
        return Database(raw, True)
    path = _sqlite_path()
    if path != ":memory:":
        parent = os.path.dirname(os.path.abspath(path))
        os.makedirs(parent, exist_ok=True)
    raw = sqlite3.connect(path, timeout=20)
    raw.row_factory = sqlite3.Row
    raw.execute("PRAGMA foreign_keys = ON")
    return Database(raw, False)


# --------------------------------------------------------------------------
# Seeding
# --------------------------------------------------------------------------
TEACHERS_SEED = [
    (1, "alex", "Alex", "male", "professional", "en-US", 0.86, 1.0,
     "Professional English coach for business, interviews and workplace communication.", "alex"),
    (2, "sophia", "Sophia", "female", "conversational", "en-US", 1.2, 1.0,
     "Friendly conversation coach for everyday fluency, confidence and natural expressions.", "sophia"),
]

LEVELS_SEED = [
    (1, "beginner", "Beginner", "Simple words, short sentences and slow, clear guidance.", 0, 1),
    (2, "elementary", "Elementary", "Everyday topics with gentle corrections and basic professional phrases.", 2, 3),
    (3, "intermediate", "Intermediate", "Longer conversations, workplace situations and structured feedback.", 4, 6),
    (4, "advanced", "Advanced", "Fluent, confident communication for meetings, clients and interviews.", 7, 8),
    (5, "professional", "Professional", "Polished, high-impact business English for leadership and negotiation.", 9, 10),
]


def seed_insert(db, table, columns, values):
    placeholders = ",".join("?" for _ in columns)
    sql = "INSERT INTO %s (%s) VALUES (%s)" % (table, ",".join(columns), placeholders)
    if db.is_pg:
        sql += " ON CONFLICT DO NOTHING"
    else:
        sql = sql.replace("INSERT INTO", "INSERT OR IGNORE INTO", 1)
    try:
        db.execute(sql, values)
    except Exception:
        # Fallback for unique-constraint differences between engines
        pass


def create_user_defaults(db, user_id, name=None):
    ts = now_iso()
    seed_insert(db, "user_profiles", ["user_id", "level_id", "teacher_slug", "accent", "voice_speed",
                                      "hindi_explanations", "daily_target_minutes", "reminder_enabled",
                                      "reminder_time", "theme", "updated_at"],
                [user_id, 1, "alex", "en-US", 1.0, 0, 30, 1, "19:00", "light", ts])
    seed_insert(db, "daily_targets", ["user_id", "target_minutes", "reminder_enabled", "reminder_time",
                                      "created_at", "updated_at"],
                [user_id, 30, 1, "19:00", ts, ts])
    seed_insert(db, "subscriptions", ["user_id", "plan", "status", "verified", "created_at", "updated_at"],
                [user_id, "free", "active", 0, ts, ts])


def init_db():
    db = connect()
    try:
        if db.is_pg:
            for stmt in _TABLES_PG:
                db.execute(stmt)
        else:
            db.raw.executescript(SQLITE_SCHEMA)
        db.commit()

        for t in TEACHERS_SEED:
            seed_insert(db, "ai_teachers", ["id", "slug", "name", "gender", "style", "accent_default",
                                            "pitch", "rate", "description", "avatar_key"], t)
        for lv in LEVELS_SEED:
            seed_insert(db, "learning_levels", ["id", "slug", "name", "description", "min_score", "max_score"], lv)
        for idx, v in enumerate(VOCAB, start=1):
            seed_insert(db, "vocabulary", ["id", "word", "pos", "meaning", "hindi_hint", "example", "level", "category"],
                        [idx, v.get("w"), v.get("pos"), v.get("m"), v.get("hi"), v.get("ex"),
                         int(v.get("level", 3)), v.get("cat", "general")])

        # Bootstrap admin account (optional, via env ADMIN_EMAIL / ADMIN_PASSWORD)
        if config.ADMIN_EMAIL and config.ADMIN_PASSWORD:
            from .security import hash_password
            email = config.ADMIN_EMAIL.strip().lower()
            row = db.query_one("SELECT id, role FROM users WHERE email = ?", (email,))
            if not row:
                uid = db.insert(
                    "INSERT INTO users (email, phone, name, password_hash, role, auth_provider, is_active, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (email, None, config.ADMIN_NAME, hash_password(config.ADMIN_PASSWORD), "admin", "email", 1, now_iso()))
                create_user_defaults(db, uid, config.ADMIN_NAME)
            elif row["role"] != "admin":
                db.execute("UPDATE users SET role = 'admin' WHERE id = ?", (row["id"],))
        db.commit()
    finally:
        db.close()


def _sql_lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def dump_pg_schema():
    """Returns the full PostgreSQL schema.sql text (DDL + seed data)."""
    out = ["-- LINGORA AI — PostgreSQL schema (v1.0.0)",
           "-- Generated from backend/app/db.py. Apply with: psql \"$DATABASE_URL\" -f schema.sql",
           "-- (The FastAPI backend also creates these tables automatically on startup.)",
           "-- Admin account: set ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env, then restart the API.",
           ""]
    for stmt in _TABLES_PG:
        out.append(stmt.rstrip() + ";")
        out.append("")
    out.append("-- Seed data ---------------------------------------------------------")
    out.append("")
    for t in TEACHERS_SEED:
        cols = "id, slug, name, gender, style, accent_default, pitch, rate, description, avatar_key"
        out.append("INSERT INTO ai_teachers (%s) VALUES (%s) ON CONFLICT DO NOTHING;" % (cols, ", ".join(_sql_lit(x) for x in t)))
    out.append("")
    for lv in LEVELS_SEED:
        cols = "id, slug, name, description, min_score, max_score"
        out.append("INSERT INTO learning_levels (%s) VALUES (%s) ON CONFLICT DO NOTHING;" % (cols, ", ".join(_sql_lit(x) for x in lv)))
    out.append("")
    for idx, v in enumerate(VOCAB, start=1):
        vals = [idx, v.get("w"), v.get("pos"), v.get("m"), v.get("hi"), v.get("ex"), int(v.get("level", 3)), v.get("cat", "general")]
        cols = "id, word, pos, meaning, hindi_hint, example, level, category"
        out.append("INSERT INTO vocabulary (%s) VALUES (%s) ON CONFLICT DO NOTHING;" % (cols, ", ".join(_sql_lit(x) for x in vals)))
    out.append("")
    return "\n".join(out)


if __name__ == "__main__":
    import sys
    if "--dump-schema" in sys.argv:
        print(dump_pg_schema())
    else:
        init_db()
        print("Database initialized:", config.DATABASE_URL)
