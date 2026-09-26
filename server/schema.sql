PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS guest_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('RIDER', 'DRIVER')),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL REFERENCES admin_users(id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS fare_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'AUD',
  base_fare_cents INTEGER NOT NULL,
  per_kilometre_cents INTEGER NOT NULL,
  per_minute_cents INTEGER NOT NULL,
  minimum_fare_cents INTEGER NOT NULL,
  active_from TEXT NOT NULL,
  active_to TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rides (
  id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('READY', 'ACTIVE', 'COMPLETED', 'INTERRUPTED', 'EXPIRED')),
  pairing_status TEXT NOT NULL CHECK (pairing_status IN ('UNPAIRED', 'PENDING', 'PAIRED', 'EXPIRED', 'INVALIDATED')),
  rider_session_id TEXT NOT NULL REFERENCES guest_sessions(id),
  driver_session_id TEXT REFERENCES guest_sessions(id),
  fare_policy_id TEXT NOT NULL REFERENCES fare_policies(id),
  created_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  expired_at TEXT,
  interrupted_at TEXT,
  recovery_prompted_at TEXT,
  resumed_at TEXT,
  last_activity_at TEXT NOT NULL,
  last_location_at TEXT,
  distance_meters INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER,
  fare_cents INTEGER,
  driver_pay_id TEXT,
  settlement_method TEXT NOT NULL DEFAULT 'NOT_RECORDED' CHECK (settlement_method IN ('PAYID', 'CASH', 'OTHER', 'NOT_RECORDED')),
  expiry_reason TEXT CHECK (expiry_reason IS NULL OR expiry_reason IN ('READY_TIMEOUT', 'PAIRING_TIMEOUT', 'ABANDONED', 'SERVER_INTERRUPTION', 'UNKNOWN')),
  interruption_reason TEXT CHECK (interruption_reason IS NULL OR interruption_reason IN ('SERVER_FAILURE', 'RIDER_DECLINED_RESUME', 'RIDER_RESUME_TIMEOUT', 'UNKNOWN'))
);

CREATE TABLE IF NOT EXISTS pairing_attempts (
  id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL REFERENCES rides(id),
  driver_session_id TEXT REFERENCES guest_sessions(id),
  qr_token_hash TEXT NOT NULL UNIQUE,
  qr_issued_at TEXT NOT NULL,
  qr_expires_at TEXT NOT NULL,
  scanned_at TEXT,
  code_hash TEXT,
  code_issued_at TEXT,
  code_expires_at TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('ISSUED', 'PENDING_CODE', 'PAIRED', 'EXPIRED', 'INVALIDATED')),
  paired_at TEXT,
  invalidated_at TEXT
);

CREATE TABLE IF NOT EXISTS ride_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ride_id TEXT NOT NULL REFERENCES rides(id),
  client_sample_id TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy_meters REAL,
  speed_mps REAL,
  recorded_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  distance_delta_meters REAL NOT NULL DEFAULT 0,
  cumulative_distance_meters REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'DIRECT' CHECK (source IN ('DIRECT', 'INDEXEDDB')),
  UNIQUE (ride_id, client_sample_id)
);

CREATE TABLE IF NOT EXISTS driver_ride_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ride_id TEXT NOT NULL REFERENCES rides(id),
  client_sample_id TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy_meters REAL,
  speed_mps REAL,
  recorded_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  distance_delta_meters REAL NOT NULL DEFAULT 0,
  cumulative_distance_meters REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'DIRECT' CHECK (source IN ('DIRECT', 'INDEXEDDB')),
  UNIQUE (ride_id, client_sample_id)
);

CREATE TABLE IF NOT EXISTS ride_gps_readiness (
  ride_id TEXT NOT NULL REFERENCES rides(id),
  session_id TEXT NOT NULL REFERENCES guest_sessions(id),
  role TEXT NOT NULL CHECK (role IN ('RIDER', 'DRIVER')),
  status TEXT NOT NULL CHECK (status IN ('REQUESTED', 'READY', 'DENIED', 'UNAVAILABLE', 'TIMEOUT', 'ERROR')),
  accuracy_meters REAL,
  latitude REAL,
  longitude REAL,
  recorded_at TEXT,
  received_at TEXT,
  checked_at TEXT NOT NULL,
  PRIMARY KEY (ride_id, session_id)
);

CREATE TABLE IF NOT EXISTS ride_gps_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ride_id TEXT NOT NULL REFERENCES rides(id),
  role TEXT NOT NULL CHECK (role IN ('RIDER', 'DRIVER')),
  event TEXT NOT NULL,
  accuracy_meters REAL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS driver_handoff_tokens (
  id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL REFERENCES rides(id),
  source_driver_session_id TEXT NOT NULL REFERENCES guest_sessions(id),
  token_hash TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE TABLE IF NOT EXISTS incident_feedback (
  id TEXT PRIMARY KEY,
  ride_id TEXT NOT NULL UNIQUE REFERENCES rides(id),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'REVIEWED')),
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS runtime_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_heartbeat_at TEXT,
  last_startup_at TEXT,
  last_clean_shutdown_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_role_seen ON guest_sessions(role, last_seen_at);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_token ON admin_sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_rides_rider_created ON rides(rider_session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_rides_status_activity ON rides(status, last_activity_at);
CREATE INDEX IF NOT EXISTS idx_rides_driver ON rides(driver_session_id);
CREATE INDEX IF NOT EXISTS idx_pairing_ride_status ON pairing_attempts(ride_id, status);
CREATE INDEX IF NOT EXISTS idx_pairing_code_expiry ON pairing_attempts(code_expires_at);
CREATE INDEX IF NOT EXISTS idx_points_ride_time ON ride_points(ride_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_driver_points_ride_time ON driver_ride_points(ride_id, recorded_at);
CREATE INDEX IF NOT EXISTS idx_gps_events_ride_time ON ride_gps_events(ride_id, created_at);
CREATE INDEX IF NOT EXISTS idx_driver_handoff_expiry ON driver_handoff_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_incident_feedback_status ON incident_feedback(status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pairing_one_open_per_ride
  ON pairing_attempts(ride_id)
  WHERE status IN ('ISSUED', 'PENDING_CODE');

INSERT OR IGNORE INTO runtime_state (id) VALUES (1);

INSERT OR IGNORE INTO fare_policies (
  id, name, currency, base_fare_cents, per_kilometre_cents,
  per_minute_cents, minimum_fare_cents, active_from, created_at
) VALUES (
  'default-trial-aud', 'Lime Wheels Trial AUD', 'AUD', 500, 40, 10, 500,
  '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'
);
