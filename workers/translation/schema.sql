CREATE TABLE IF NOT EXISTS translation_daily_usage (
  day TEXT PRIMARY KEY,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  input_chars INTEGER NOT NULL DEFAULT 0 CHECK (input_chars >= 0)
);
