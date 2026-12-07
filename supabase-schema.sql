-- BM Tools Pro — Supabase Schema
-- Run this once in your Supabase SQL Editor

-- Users table (registered by admin)
CREATE TABLE IF NOT EXISTS bm_users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email            TEXT UNIQUE NOT NULL,
  password_hash    TEXT NOT NULL,
  name             TEXT NOT NULL DEFAULT '',
  active           BOOLEAN NOT NULL DEFAULT true,
  frozen           BOOLEAN NOT NULL DEFAULT false,
  freeze_reason    TEXT,
  expiry           TIMESTAMPTZ,
  device_fingerprint TEXT,
  last_active      TIMESTAMPTZ,
  last_ip          TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sessions table
CREATE TABLE IF NOT EXISTS bm_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES bm_users(id) ON DELETE CASCADE,
  token        TEXT UNIQUE NOT NULL,
  fingerprint  TEXT NOT NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- User proxy profiles
CREATE TABLE IF NOT EXISTS bm_user_profiles (
  user_id      UUID PRIMARY KEY REFERENCES bm_users(id) ON DELETE CASCADE,
  proxy        JSONB,
  profile_name TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Per-account mobile fingerprint bindings
CREATE TABLE IF NOT EXISTS bm_account_devices (
  user_id       UUID NOT NULL REFERENCES bm_users(id) ON DELETE CASCADE,
  account_id    TEXT NOT NULL,
  device_model  TEXT NOT NULL,
  device_seed   TEXT NOT NULL,
  device_country TEXT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, account_id)
);

-- Global settings (key-value)
CREATE TABLE IF NOT EXISTS bm_settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT 'null'
);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION bm_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS bm_users_updated_at ON bm_users;
CREATE TRIGGER bm_users_updated_at
  BEFORE UPDATE ON bm_users
  FOR EACH ROW EXECUTE FUNCTION bm_set_updated_at();

DROP TRIGGER IF EXISTS bm_profiles_updated_at ON bm_user_profiles;
CREATE TRIGGER bm_profiles_updated_at
  BEFORE UPDATE ON bm_user_profiles
  FOR EACH ROW EXECUTE FUNCTION bm_set_updated_at();

-- Indexes
CREATE INDEX IF NOT EXISTS bm_sessions_token_idx    ON bm_sessions(token);
CREATE INDEX IF NOT EXISTS bm_sessions_user_idx     ON bm_sessions(user_id);
CREATE INDEX IF NOT EXISTS bm_sessions_expires_idx  ON bm_sessions(expires_at);

-- Disable RLS (we use service_role key — full access server-side)
ALTER TABLE bm_users          DISABLE ROW LEVEL SECURITY;
ALTER TABLE bm_sessions       DISABLE ROW LEVEL SECURITY;
ALTER TABLE bm_user_profiles  DISABLE ROW LEVEL SECURITY;
ALTER TABLE bm_account_devices DISABLE ROW LEVEL SECURITY;
ALTER TABLE bm_settings       DISABLE ROW LEVEL SECURITY;
