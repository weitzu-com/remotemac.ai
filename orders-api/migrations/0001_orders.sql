CREATE TABLE commerce_catalog (
  sku TEXT PRIMARY KEY,
  region TEXT NOT NULL CHECK (region IN ('us', 'kr')),
  model TEXT NOT NULL CHECK (model IN ('M1', 'M4', 'M6')),
  memory_gb INTEGER NOT NULL CHECK (memory_gb > 0),
  storage_gb INTEGER NOT NULL CHECK (storage_gb > 0),
  monthly_price_cents INTEGER NOT NULL CHECK (monthly_price_cents BETWEEN 50 AND 49999999),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1))
) STRICT;

CREATE TABLE commerce_keys (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL CHECK (json_valid(scopes)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
) STRICT;
CREATE INDEX commerce_keys_by_org ON commerce_keys(org_id, created_at);

CREATE TABLE commerce_quotes (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  sku TEXT NOT NULL REFERENCES commerce_catalog(sku),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 2),
  total_cents INTEGER NOT NULL CHECK (total_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'USD'),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE (id, org_id)
) STRICT;

CREATE TABLE commerce_orders (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  quote_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'pending_payment', 'paid', 'delivered', 'expired', 'payment_review', 'returned'
  )),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  checkout_session_id TEXT UNIQUE,
  checkout_url TEXT,
  checkout_mode TEXT CHECK (checkout_mode IN ('test', 'live')),
  paid_at INTEGER,
  delivered_at INTEGER,
  due_back_at INTEGER,
  handoff_note TEXT,
  handoff_url TEXT,
  CHECK ((checkout_session_id IS NULL AND checkout_url IS NULL AND checkout_mode IS NULL)
    OR (checkout_session_id IS NOT NULL AND checkout_url IS NOT NULL AND checkout_mode IS NOT NULL)),
  FOREIGN KEY (quote_id, org_id) REFERENCES commerce_quotes(id, org_id),
  UNIQUE (org_id, idempotency_key)
) STRICT;
CREATE INDEX commerce_orders_by_org ON commerce_orders(org_id, created_at);
CREATE INDEX commerce_orders_holds ON commerce_orders(status, expires_at);
CREATE INDEX commerce_orders_leases ON commerce_orders(status, due_back_at);

CREATE TABLE commerce_machines (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL REFERENCES commerce_catalog(sku),
  state TEXT NOT NULL DEFAULT 'available' CHECK (state IN (
    'available', 'reserved', 'in_use', 'cleaning', 'maintenance'
  )),
  order_id TEXT REFERENCES commerce_orders(id),
  CHECK ((state IN ('reserved', 'in_use') AND order_id IS NOT NULL)
    OR (state NOT IN ('reserved', 'in_use') AND order_id IS NULL))
) STRICT;
CREATE INDEX commerce_machines_by_sku ON commerce_machines(sku, state, id);
CREATE INDEX commerce_machines_by_order ON commerce_machines(order_id);

CREATE TABLE commerce_payment_events (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  checkout_session_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  currency TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  paid_at INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('applied', 'duplicate', 'quarantined', 'retry')),
  reason TEXT NOT NULL
) STRICT;
CREATE INDEX commerce_payments_by_order ON commerce_payment_events(order_id, received_at);

CREATE TABLE commerce_audit (
  id INTEGER PRIMARY KEY,
  org_id TEXT,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  at INTEGER NOT NULL
) STRICT;
