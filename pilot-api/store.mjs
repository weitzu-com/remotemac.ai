import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SCOPE_SET = ['catalog:read', 'quotes:write', 'orders:write', 'orders:read'];
const REGIONS = ['us', 'kr'];
const MODELS = ['M4', 'M6'];
export const ORGANIZATIONS = ['demo-acme', 'demo-orbit'];

export class PilotError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function reject(status, code, message) {
  throw new PilotError(status, code, message);
}

function hash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function iso(millis) {
  return millis === null ? null : new Date(millis).toISOString();
}

const schema = `
  CREATE TABLE IF NOT EXISTS catalog (
    sku TEXT PRIMARY KEY, region TEXT NOT NULL, model TEXT NOT NULL,
    monthly_price_cents INTEGER NOT NULL CHECK(monthly_price_cents > 0)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS credentials (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, kind TEXT NOT NULL, role TEXT NOT NULL,
    name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, scopes TEXT NOT NULL,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER
  ) STRICT;
  CREATE TABLE IF NOT EXISTS quotes (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, sku TEXT NOT NULL REFERENCES catalog(sku),
    quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 2), total_cents INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY, org TEXT NOT NULL, quote_id TEXT NOT NULL UNIQUE REFERENCES quotes(id),
    idem TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN (
      'pending_payment','paid','delivered','expired','returned','refunded'
    )), created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
    paid_at INTEGER, delivered_at INTEGER, due_back_at INTEGER, refunded_at INTEGER,
    UNIQUE(org, idem)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS machines (
    id TEXT PRIMARY KEY, sku TEXT NOT NULL REFERENCES catalog(sku),
    state TEXT NOT NULL CHECK(state IN ('available','reserved','in_use','cleaning')),
    order_id TEXT REFERENCES orders(id),
    CHECK ((state IN ('reserved','in_use')) = (order_id IS NOT NULL))
  ) STRICT;
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, org TEXT NOT NULL, actor_id TEXT NOT NULL,
    action TEXT NOT NULL, subject_id TEXT NOT NULL
  ) STRICT;
`;

const orderSelect = `SELECT orders.*, quotes.sku, quotes.quantity, quotes.total_cents
  FROM orders JOIN quotes ON quotes.id = orders.quote_id`;

function quoteView(row) {
  return {
    id: row.id, sku: row.sku, quantity: row.quantity, totalCents: row.total_cents,
    currency: 'USD', expiresAt: iso(row.expires_at),
  };
}

function orderView(row, actor) {
  const result = {
    id: row.id, sku: row.sku, quantity: row.quantity, totalCents: row.total_cents,
    organizationId: row.org, currency: 'USD', status: row.status,
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
    paidAt: iso(row.paid_at), deliveredAt: iso(row.delivered_at),
    dueBackAt: iso(row.due_back_at), refundedAt: iso(row.refunded_at),
    checkoutPath: `/checkout/?order=${encodeURIComponent(row.id)}`,
  };
  if (row.status === 'delivered' && actor.kind === 'session' && actor.role !== 'operator') {
    result.connection = {
      method: 'ssh',
      instructions: 'Delivery simulation. A live lease will show connection instructions after verification. No machine or SSH endpoint is allocated in this demo.',
    };
  }
  return result;
}

function keyView(row) {
  return {
    id: row.id, name: row.name, scopes: JSON.parse(row.scopes),
    createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
    revokedAt: iso(row.revoked_at),
  };
}

export function createPilotStore(filename, { now = Date.now } = {}) {
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  db.exec(schema);
  const get = (query, ...args) => db.prepare(query).get(...args);
  const all = (query, ...args) => db.prepare(query).all(...args);
  const run = (query, ...args) => db.prepare(query).run(...args);

  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    for (const region of REGIONS) {
      for (const model of MODELS) {
        const sku = `${region}-${model.toLowerCase()}`;
        run('INSERT OR IGNORE INTO catalog VALUES (?, ?, ?, ?)', sku, region, model, model === 'M4' ? 12900 : 16900);
        for (let number = 1; number <= 2; number++) {
          run("INSERT OR IGNORE INTO machines VALUES (?, ?, 'available', NULL)", `${sku}-${number}`, sku);
        }
      }
    }
  });

  function audit(actorId, org, action, subjectId, at = now()) {
    run('INSERT INTO audit(at, org, actor_id, action, subject_id) VALUES (?, ?, ?, ?, ?)', at, org, actorId, action, subjectId);
  }

  function createCredential(kind, role, org, name, scopes) {
    const id = randomUUID();
    const token = `${kind === 'session' ? 'rms_demo' : 'rmk_demo'}_${randomBytes(32).toString('base64url')}`;
    const at = now();
    const expires = at + (kind === 'session' ? 8 * 60 * MINUTE : 30 * DAY);
    run('INSERT INTO credentials VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)', id, org, kind, role, name, hash(token), JSON.stringify(scopes), at, expires);
    return { token, row: get('SELECT * FROM credentials WHERE id = ?', id) };
  }

  function expireLeases() {
    const at = now();
    transaction(() => {
      const expired = all(`SELECT id, org, status FROM orders
        WHERE (status = 'pending_payment' AND expires_at <= ?)
          OR (status = 'delivered' AND due_back_at <= ?)`, at, at);
      for (const order of expired) {
        const returned = order.status === 'delivered';
        const state = returned ? 'returned' : 'expired';
        run('UPDATE orders SET status = ? WHERE id = ?', state, order.id);
        run('UPDATE machines SET state = ?, order_id = NULL WHERE order_id = ?', returned ? 'cleaning' : 'available', order.id);
        audit('system', order.org, `order.${state}`, order.id, at);
      }
    });
  }

  function findOrder(actor, id) {
    const row = get(`${orderSelect} WHERE orders.id = ?`, id);
    if (!row || (row.org !== actor.org && !(actor.kind === 'session' && actor.role === 'operator'))) {
      reject(404, 'order_not_found', 'Order not found.');
    }
    return row;
  }

  function changeOrder(actor, id, action) {
    expireLeases();
    return transaction(() => {
      const order = findOrder(actor, id);
      const at = now();
      if (action === 'pay' && order.status === 'pending_payment' && order.expires_at <= at) {
        reject(409, 'order_expired', 'The payment window has expired. Request a fresh quote.');
      }
      const transitions = {
        pay: { from: ['pending_payment'], to: 'paid' },
        deliver: { from: ['paid'], to: 'delivered' },
        refund: { from: ['paid', 'delivered'], to: 'refunded' },
      };
      const { from, to } = transitions[action];
      if (order.status === to || (action === 'pay' && order.status === 'delivered')) {
        return orderView(order, actor);
      }
      if (!from.includes(order.status)) {
        reject(409, 'invalid_order_status', `You cannot ${action} an order in status ${order.status}.`);
      }
      if (action === 'pay') {
        run("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ?", at, id);
      } else if (action === 'deliver') {
        run("UPDATE orders SET status = 'delivered', delivered_at = ?, due_back_at = ? WHERE id = ?", at, at + 30 * DAY, id);
        run("UPDATE machines SET state = 'in_use' WHERE order_id = ?", id);
      } else {
        run("UPDATE orders SET status = 'refunded', refunded_at = ? WHERE id = ?", at, id);
        run('UPDATE machines SET state = ?, order_id = NULL WHERE order_id = ?', order.status === 'delivered' ? 'cleaning' : 'available', id);
      }
      audit(actor.id, order.org, `order.${to}`, id, at);
      return orderView(findOrder(actor, id), actor);
    });
  }

  return {
    close: () => db.close(),
    authenticate(token) {
      if (typeof token !== 'string' || !/^rm[sk]_demo_[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
      const row = get('SELECT * FROM credentials WHERE hash = ? AND revoked_at IS NULL AND expires_at > ?', hash(token), now());
      return row && { id: row.id, kind: row.kind, role: row.role, org: row.org, scopes: JSON.parse(row.scopes) };
    },
    startSession(role, org) {
      if (!['buyer', 'viewer', 'operator'].includes(role)) reject(400, 'invalid_role', 'Select buyer, viewer, or operator.');
      if (!ORGANIZATIONS.includes(org)) reject(400, 'invalid_organization', 'Unknown demo organization.');
      const { token } = createCredential('session', role, org, role, []);
      return { token, role, organizationId: org };
    },
    catalog() {
      expireLeases();
      return all(`SELECT c.*, COUNT(m.id) AS available FROM catalog c
        LEFT JOIN machines m ON m.sku = c.sku AND m.state = 'available'
        GROUP BY c.sku ORDER BY CASE c.region WHEN 'us' THEN 0 ELSE 1 END, c.model`).map(row => ({
        sku: row.sku, region: row.region, model: row.model, available: row.available,
        memoryGb: 16, storageGb: 256, monthlyPriceCents: row.monthly_price_cents, currency: 'USD',
      }));
    },
    createQuote(actor, sku, quantity) {
      if (typeof sku !== 'string' || !Number.isInteger(quantity) || quantity < 1 || quantity > 2) {
        reject(400, 'invalid_quote', 'A SKU and an integer quantity from 1 to 2 are required.');
      }
      const item = get('SELECT * FROM catalog WHERE sku = ?', sku);
      if (!item) reject(404, 'sku_not_found', 'SKU not found.');
      expireLeases();
      const stock = get("SELECT COUNT(*) AS count FROM machines WHERE sku = ? AND state = 'available'", sku);
      if (stock.count < quantity) reject(409, 'out_of_stock', 'This region and model do not have enough stock.');
      const id = randomUUID();
      const at = now();
      run('INSERT INTO quotes VALUES (?, ?, ?, ?, ?, ?)', id, actor.org, sku, quantity, quantity * item.monthly_price_cents, at + 15 * MINUTE);
      audit(actor.id, actor.org, 'quote.created', id, at);
      return quoteView(get('SELECT * FROM quotes WHERE id = ?', id));
    },
    createOrder(actor, quoteId, idemKey) {
      if (typeof quoteId !== 'string' || typeof idemKey !== 'string' || !/^[\w.-]{1,128}$/.test(idemKey)) {
        reject(400, 'invalid_order', 'A quoteId and an Idempotency-Key with 1–128 letters, numbers, dots, underscores, or dashes are required.');
      }
      expireLeases();
      return transaction(() => {
        const existing = get(`${orderSelect} WHERE orders.org = ? AND orders.idem = ?`, actor.org, idemKey);
        if (existing) {
          if (existing.quote_id !== quoteId) reject(409, 'idempotency_conflict', 'This key already belongs to a different request.');
          return { order: orderView(existing, actor), created: false };
        }
        const quote = get('SELECT * FROM quotes WHERE id = ? AND org = ?', quoteId, actor.org);
        if (!quote) reject(404, 'quote_not_found', 'Quote not found.');
        if (get('SELECT id FROM orders WHERE quote_id = ?', quoteId)) reject(409, 'quote_used', 'This quote already has an order.');
        const at = now();
        if (quote.expires_at <= at) reject(409, 'quote_expired', 'Request a fresh quote before ordering.');
        const machines = all("SELECT id FROM machines WHERE sku = ? AND state = 'available' ORDER BY id LIMIT ?", quote.sku, quote.quantity);
        if (machines.length < quote.quantity) reject(409, 'out_of_stock', 'This configuration is no longer available.');
        const id = randomUUID();
        run(`INSERT INTO orders(id, org, quote_id, idem, status, created_at, expires_at)
          VALUES (?, ?, ?, ?, 'pending_payment', ?, ?)`, id, actor.org, quoteId, idemKey, at, at + 30 * MINUTE);
        for (const machine of machines) run("UPDATE machines SET state = 'reserved', order_id = ? WHERE id = ?", id, machine.id);
        audit(actor.id, actor.org, 'order.created', id, at);
        return { order: orderView(findOrder(actor, id), actor), created: true };
      });
    },
    orders(actor) {
      expireLeases();
      const rows = actor.kind === 'session' && actor.role === 'operator'
        ? all(`${orderSelect} ORDER BY orders.created_at DESC LIMIT 100`)
        : all(`${orderSelect} WHERE orders.org = ? ORDER BY orders.created_at DESC LIMIT 100`, actor.org);
      return rows.map(row => orderView(row, actor));
    },
    order(actor, id) {
      expireLeases();
      return orderView(findOrder(actor, id), actor);
    },
    changeOrder,
    keys(actor) {
      return all("SELECT * FROM credentials WHERE org = ? AND kind = 'key' ORDER BY created_at DESC", actor.org).map(keyView);
    },
    createKey(actor, name, scopes = SCOPE_SET) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 80 || /[\x00-\x1f\x7f]/.test(name)) {
        reject(400, 'invalid_key_name', 'Provide a name from 1 to 80 characters.');
      }
      if (!Array.isArray(scopes) || !scopes.length || scopes.length > SCOPE_SET.length || !scopes.every(scope => SCOPE_SET.includes(scope))) {
        reject(400, 'invalid_scopes', 'Provide one or more supported procurement scopes.');
      }
      return transaction(() => {
        const active = get("SELECT COUNT(*) AS count FROM credentials WHERE org = ? AND kind = 'key' AND revoked_at IS NULL AND expires_at > ?", actor.org, now());
        if (active.count >= 10) reject(409, 'key_limit', 'Revoke an existing key before creating another.');
        const { token, row } = createCredential('key', 'agent', actor.org, name.trim(), [...new Set(scopes)]);
        audit(actor.id, actor.org, 'key.created', row.id);
        return { key: keyView(row), token };
      });
    },
    revokeKey(actor, id) {
      return transaction(() => {
        const row = get("SELECT * FROM credentials WHERE org = ? AND kind = 'key' AND id = ?", actor.org, id);
        if (!row) reject(404, 'key_not_found', 'Key not found.');
        if (row.revoked_at === null) {
          row.revoked_at = now();
          run('UPDATE credentials SET revoked_at = ? WHERE id = ?', row.revoked_at, id);
          audit(actor.id, actor.org, 'key.revoked', id, row.revoked_at);
        }
        return keyView(row);
      });
    },
    inventory() {
      expireLeases();
      return all('SELECT id, sku, state, order_id AS orderId FROM machines ORDER BY sku, id');
    },
    resetMachine(actor, id) {
      expireLeases();
      return transaction(() => {
        const row = get('SELECT id, sku, state, order_id AS orderId FROM machines WHERE id = ?', id);
        if (!row) reject(404, 'machine_not_found', 'Machine not found.');
        if (row.state !== 'cleaning') reject(409, 'invalid_machine_state', 'Only returned machines awaiting a reset can be re-listed.');
        run("UPDATE machines SET state = 'available' WHERE id = ?", id);
        audit(actor.id, actor.org, 'machine.simulated_reset', id);
        return { ...row, state: 'available' };
      });
    },
    auditEvents() {
      expireLeases();
      return all('SELECT * FROM audit ORDER BY id DESC LIMIT 100').map(row => ({
        at: iso(row.at), organizationId: row.org, actorId: row.actor_id, action: row.action, subjectId: row.subject_id,
      }));
    },
  };
}
