CREATE TABLE order_organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1))
);

CREATE TABLE order_members (
  email TEXT PRIMARY KEY CHECK (email = lower(email)),
  organization_id TEXT NOT NULL REFERENCES order_organizations(id),
  role TEXT NOT NULL CHECK (role IN ('buyer', 'viewer', 'operator')),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1))
);

CREATE TABLE order_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES order_members(email),
  expires_at INTEGER NOT NULL
);

CREATE INDEX order_sessions_expiry ON order_sessions(expires_at);
