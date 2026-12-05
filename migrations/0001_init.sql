-- SAMX Cloudflare D1 Initial Schema Migration
-- Run via: npx wrangler d1 migrations apply samx-db

CREATE TABLE IF NOT EXISTS samx_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS samx_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  branch_id TEXT NOT NULL DEFAULT '',
  permissions_json TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL DEFAULT '',
  hash_alg TEXT NOT NULL DEFAULT 'pbkdf2',
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS samx_deleted_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  deleted_by TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS samx_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_samx_sessions_user ON samx_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_samx_sessions_exp ON samx_sessions(expires_at);

CREATE TABLE IF NOT EXISTS samx_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL, -- 'register' | 'login'
  user_id TEXT DEFAULT '',
  rp_id TEXT NOT NULL,
  origin TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_samx_challenges_exp ON samx_challenges(expires_at);

CREATE TABLE IF NOT EXISTS samx_webauthn_credentials (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  rp_id TEXT NOT NULL,
  public_key_jwk TEXT NOT NULL,
  alg INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '[]',
  device_label TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_samx_webauthn_user ON samx_webauthn_credentials(user_id);

CREATE TABLE IF NOT EXISTS samx_cloud_state (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS samx_audit_log (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_username TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  branch_id TEXT NOT NULL DEFAULT '',
  branch_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'system',
  level TEXT NOT NULL DEFAULT 'info'
);
CREATE INDEX IF NOT EXISTS idx_samx_audit_ts ON samx_audit_log(timestamp DESC);
