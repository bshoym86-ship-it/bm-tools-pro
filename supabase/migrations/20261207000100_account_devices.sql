-- Per-account mobile fingerprint bindings
CREATE TABLE IF NOT EXISTS bm_account_devices (
  user_id        UUID NOT NULL REFERENCES bm_users(id) ON DELETE CASCADE,
  account_id     TEXT NOT NULL,
  device_model   TEXT NOT NULL,
  device_seed    TEXT NOT NULL,
  device_country TEXT,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, account_id)
);

ALTER TABLE bm_account_devices DISABLE ROW LEVEL SECURITY;
