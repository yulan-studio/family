CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL,
  memory_date TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  shared INTEGER NOT NULL CHECK(shared IN (0, 1)),
  photo_key TEXT,
  photo_type TEXT,
  photo_caption TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS memories_updated ON memories(updated_at DESC);
CREATE INDEX IF NOT EXISTS memories_shared ON memories(shared, updated_at DESC);

CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK(role IN ('author', 'family')),
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);

CREATE TABLE IF NOT EXISTS login_limits (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_limits_expires ON login_limits(expires);
