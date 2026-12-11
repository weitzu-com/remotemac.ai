const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const HOLD_MS = 45 * MINUTE;
export const QUOTE_MS = 15 * MINUTE;
export const LEASE_MS = 30 * DAY;
export const BUYING_SCOPES = ['catalog:read', 'quotes:write', 'orders:write', 'orders:read'];
const TOKEN_FORMAT = /^rmk_[A-Za-z0-9_-]{43}$/;
const EXTERNAL_ID = /^[a-zA-Z0-9_-]{1,160}$/;

export class StoreError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function fail(status, code, message) {
  throw new StoreError(status, code, message);
}

const iso = (value) => value == null ? null : new Date(value).toISOString();
const changed = (result) => result.meta?.changes ?? 0;

async function hash(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function keyToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `rmk_${btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')}`;
}

function keyView(row) {
  return {
    id: row.id, name: row.name, scopes: JSON.parse(row.scopes), createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at), revokedAt: iso(row.revoked_at),
  };
}

function quoteView(row) {
  return {
    id: row.id, sku: row.sku, quantity: row.quantity, totalCents: row.total_cents,
    currency: row.currency, expiresAt: iso(row.expires_at),
  };
}

const orderSelect = `SELECT o.*, q.sku, q.quantity, q.total_cents, q.currency
  FROM commerce_orders o JOIN commerce_quotes q ON q.id = o.quote_id`;

function orderView(row, { includeHandoff = false, operator = false } = {}) {
  const order = {
    id: row.id, organizationId: row.org_id, sku: row.sku, quantity: row.quantity,
    totalCents: row.total_cents, currency: row.currency, status: row.status,
    expiresAt: iso(row.expires_at), createdAt: iso(row.created_at), paidAt: iso(row.paid_at),
    deliveredAt: iso(row.delivered_at), dueBackAt: iso(row.due_back_at),
    checkoutPath: row.status === 'pending_payment' ? `/checkout/?order=${encodeURIComponent(row.id)}` : null,
  };
  if (includeHandoff && row.status === 'delivered') {
    if (row.handoff_note) order.handoffNote = row.handoff_note;
    if (row.handoff_url) order.handoffUrl = row.handoff_url;
  }
  if (operator) order.checkoutState = row.checkout_session_id ? 'created' : 'not_created';
  return order;
}

function privateCheckout(row) {
  return { order: orderView(row), sessionId: row.checkout_session_id, mode: row.checkout_mode, url: row.checkout_url };
}

function requireHttps(value, { checkout = false } = {}) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\x00-\x1f\x7f]/u.test(value)) {
    fail(400, 'invalid_url', 'A valid HTTPS URL is required.');
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    fail(400, 'invalid_url', 'A valid HTTPS URL is required.');
  }
  if (url.protocol !== 'https:' || url.username || url.password ||
      (checkout && url.origin !== 'https://checkout.stripe.com') || (!checkout && (url.search || url.hash))) {
    fail(400, 'invalid_url', 'Use an approved HTTPS URL without embedded credentials.');
  }
  return url.href;
}

export function createStore(db, { now = Date.now } = {}) {
  const statement = (sql, ...params) => params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
  const get = (sql, ...params) => statement(sql, ...params).first();
  const all = async (sql, ...params) => (await statement(sql, ...params).all()).results;

  function expirationStatements(at) {
    return [
      statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
        SELECT org_id,'system',CASE status WHEN 'delivered' THEN 'order.returned' ELSE 'order.expired' END,id,?1
        FROM commerce_orders WHERE (status='pending_payment' AND expires_at<=?1) OR (status='delivered' AND due_back_at<=?1)`, at),
      statement(`UPDATE commerce_machines SET state='available',order_id=NULL
        WHERE state='reserved' AND order_id IN (SELECT id FROM commerce_orders WHERE status='pending_payment' AND expires_at<=?1)`, at),
      statement(`UPDATE commerce_machines SET state='cleaning',order_id=NULL
        WHERE state='in_use' AND order_id IN (SELECT id FROM commerce_orders WHERE status='delivered' AND due_back_at<=?1)`, at),
      statement("UPDATE commerce_orders SET status='expired' WHERE status='pending_payment' AND expires_at<=?1", at),
      statement("UPDATE commerce_orders SET status='returned',handoff_note=NULL,handoff_url=NULL WHERE status='delivered' AND due_back_at<=?1", at),
    ];
  }

  async function expireHolds(at = now()) {
    await db.batch(expirationStatements(at));
  }

  async function findOrder(orgId, orderId) {
    const row = await get(`${orderSelect} WHERE o.org_id=?1 AND o.id=?2`, orgId, orderId);
    if (!row) fail(404, 'order_not_found', 'Order not found.');
    return row;
  }

  return {
    expireHolds,
    async catalog() {
      await expireHolds();
      return all(`SELECT c.sku,c.region,c.model,c.memory_gb AS memoryGb,c.storage_gb AS storageGb,
          c.monthly_price_cents AS monthlyPriceCents,c.currency,COUNT(m.id) AS available
        FROM commerce_catalog c LEFT JOIN commerce_machines m ON m.sku=c.sku AND m.state='available'
        WHERE c.enabled=1 GROUP BY c.sku ORDER BY c.region DESC,c.model,c.memory_gb,c.storage_gb,c.sku`);
    },
    async createKey(orgId, actorId, { name, scopes = BUYING_SCOPES }) {
      if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 80 || /[\x00-\x1f\x7f]/u.test(name)) {
        fail(400, 'invalid_key_name', 'Provide a key name from 1 to 80 characters.');
      }
      if (!Array.isArray(scopes) || !scopes.length || scopes.length > BUYING_SCOPES.length ||
          !scopes.every((scope) => BUYING_SCOPES.includes(scope))) {
        fail(400, 'invalid_scopes', 'Select one or more supported procurement permissions.');
      }
      const token = keyToken();
      const id = crypto.randomUUID();
      const digest = await hash(token);
      const at = now();
      const [insert, , selected] = await db.batch([
        statement(`INSERT INTO commerce_keys(id,org_id,name,token_hash,scopes,created_at,expires_at)
          SELECT ?1,?2,?3,?4,?5,?6,?7 WHERE (SELECT COUNT(*) FROM commerce_keys
            WHERE org_id=?2 AND revoked_at IS NULL AND expires_at>?6)<10`,
        id, orgId, name.trim(), digest, JSON.stringify([...new Set(scopes)]), at, at + 30 * DAY),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?1,'key.created',id,?2 FROM commerce_keys WHERE id=?3`, actorId, at, id),
        statement('SELECT * FROM commerce_keys WHERE id=?1', id),
      ]);
      if (!changed(insert)) fail(409, 'key_limit', 'Revoke an active key before creating a new one.');
      return { key: keyView(selected.results[0]), token };
    },
    async listKeys(orgId) {
      return (await all('SELECT * FROM commerce_keys WHERE org_id=?1 ORDER BY created_at DESC,id LIMIT 100', orgId)).map(keyView);
    },
    async revokeKey(orgId, actorId, keyId) {
      const at = now();
      const results = await db.batch([
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?1,'key.revoked',id,?2 FROM commerce_keys WHERE org_id=?3 AND id=?4 AND revoked_at IS NULL`,
        actorId, at, orgId, keyId),
        statement('UPDATE commerce_keys SET revoked_at=?1 WHERE org_id=?2 AND id=?3 AND revoked_at IS NULL', at, orgId, keyId),
        statement('SELECT * FROM commerce_keys WHERE org_id=?1 AND id=?2', orgId, keyId),
      ]);
      const row = results[2].results[0];
      if (!row) fail(404, 'key_not_found', 'Key not found.');
      return keyView(row);
    },
    async authenticateKey(token) {
      if (typeof token !== 'string' || !TOKEN_FORMAT.test(token)) return null;
      const row = await get(`SELECT id,org_id,scopes FROM commerce_keys
        WHERE token_hash=?1 AND revoked_at IS NULL AND expires_at>?2`, await hash(token), now());
      return row ? { id: row.id, organizationId: row.org_id, scopes: JSON.parse(row.scopes) } : null;
    },
    async createQuote(orgId, actorId, { sku, quantity }) {
      if (typeof sku !== 'string' || !EXTERNAL_ID.test(sku) || !Number.isInteger(quantity) || quantity < 1 || quantity > 2) {
        fail(400, 'invalid_quote', 'Choose a SKU and a quantity of 1 or 2.');
      }
      const id = crypto.randomUUID();
      const at = now();
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`INSERT INTO commerce_quotes(id,org_id,sku,quantity,total_cents,currency,created_at,expires_at)
          SELECT ?1,?2,c.sku,?3,c.monthly_price_cents*?3,c.currency,?4,?5 FROM commerce_catalog c
          WHERE c.sku=?6 AND c.enabled=1 AND (SELECT COUNT(*) FROM commerce_machines m WHERE m.sku=c.sku AND m.state='available')>=?3`,
        id, orgId, quantity, at, at + QUOTE_MS, sku),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?1,'quote.created',id,?2 FROM commerce_quotes WHERE id=?3`, actorId, at, id),
        statement('SELECT * FROM commerce_quotes WHERE id=?1', id),
      ]);
      const row = results.at(-1).results[0];
      if (!row) {
        const activeSku = await get('SELECT sku FROM commerce_catalog WHERE sku=?1 AND enabled=1', sku);
        if (!activeSku) fail(404, 'sku_not_found', 'This configuration is not offered.');
        fail(409, 'out_of_stock', 'This configuration does not have enough stock.');
      }
      return quoteView(row);
    },
    async createOrder(orgId, actorId, { quoteId, idempotencyKey }) {
      if (typeof quoteId !== 'string' || !EXTERNAL_ID.test(quoteId) || typeof idempotencyKey !== 'string' || !/^[\w.-]{1,128}$/u.test(idempotencyKey)) {
        fail(400, 'invalid_order', 'Provide a quote ID and a valid Idempotency-Key.');
      }
      const at = now();
      const id = crypto.randomUUID();
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`INSERT INTO commerce_orders(id,org_id,quote_id,idempotency_key,status,created_at,expires_at)
          SELECT ?1,q.org_id,q.id,?2,'pending_payment',?3,?4 FROM commerce_quotes q
          JOIN commerce_catalog c ON c.sku=q.sku AND c.enabled=1 AND c.currency=q.currency
          WHERE q.id=?5 AND q.org_id=?6 AND q.expires_at>?3
          AND (SELECT COUNT(*) FROM commerce_machines m WHERE m.sku=q.sku AND m.state='available')>=q.quantity
          ON CONFLICT DO NOTHING`, id, idempotencyKey, at, at + HOLD_MS, quoteId, orgId),
        statement(`UPDATE commerce_machines SET state='reserved',order_id=?1 WHERE state='available'
          AND EXISTS (SELECT 1 FROM commerce_orders WHERE id=?1)
          AND id IN (SELECT id FROM commerce_machines WHERE sku=(SELECT sku FROM commerce_quotes WHERE id=?2)
            AND state='available' ORDER BY id LIMIT COALESCE((SELECT quantity FROM commerce_quotes WHERE id=?2),0))`, id, quoteId),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?1,'order.created',id,?2 FROM commerce_orders WHERE id=?3`, actorId, at, id),
        statement(`${orderSelect} WHERE o.org_id=?1 AND o.idempotency_key=?2`, orgId, idempotencyKey),
      ]);
      const selected = results.at(-1).results[0];
      if (selected) {
        if (selected.quote_id !== quoteId) fail(409, 'idempotency_conflict', 'That Idempotency-Key belongs to a different quote.');
        return { order: orderView(selected), created: selected.id === id };
      }
      const quote = await get('SELECT expires_at FROM commerce_quotes WHERE id=?1 AND org_id=?2', quoteId, orgId);
      if (!quote) fail(404, 'quote_not_found', 'Quote not found.');
      if (await get('SELECT id FROM commerce_orders WHERE quote_id=?1', quoteId)) fail(409, 'quote_used', 'This quote already has an order.');
      if (quote.expires_at <= at) fail(409, 'quote_expired', 'Request a fresh quote before ordering.');
      fail(409, 'out_of_stock', 'This configuration is no longer available.');
    },
    async listOrders(orgId, options) {
      await expireHolds();
      const rows = await all(`${orderSelect} WHERE o.org_id=?1 ORDER BY o.created_at DESC,o.id LIMIT 100`, orgId);
      return rows.map((row) => orderView(row, options));
    },
    async getOrder(orgId, orderId, options) {
      await expireHolds();
      return orderView(await findOrder(orgId, orderId), options);
    },
    async getCheckout(orgId, orderId) {
      await expireHolds();
      return privateCheckout(await findOrder(orgId, orderId));
    },
    async attachCheckout(orgId, actorId, { orderId, sessionId, mode, url }) {
      if (!['test', 'live'].includes(mode) || typeof sessionId !== 'string' ||
          !EXTERNAL_ID.test(sessionId) || !sessionId.startsWith(`cs_${mode}_`)) {
        fail(400, 'invalid_checkout_session', 'Invalid checkout session.');
      }
      const checkoutUrl = requireHttps(url, { checkout: true });
      const at = now();
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?1,'checkout.attached',id,?2 FROM commerce_orders WHERE id=?3 AND org_id=?4
          AND status='pending_payment' AND expires_at>?2 AND checkout_session_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM commerce_orders WHERE checkout_session_id=?5)`, actorId, at, orderId, orgId, sessionId),
        statement(`UPDATE commerce_orders SET checkout_session_id=?1,checkout_mode=?2,checkout_url=?3
          WHERE id=?4 AND org_id=?5 AND status='pending_payment' AND expires_at>?6 AND checkout_session_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM commerce_orders WHERE checkout_session_id=?1)`,
        sessionId, mode, checkoutUrl, orderId, orgId, at),
        statement(`${orderSelect} WHERE o.org_id=?1 AND o.id=?2`, orgId, orderId),
      ]);
      const row = results.at(-1).results[0];
      if (!row) fail(404, 'order_not_found', 'Order not found.');
      if (row.checkout_session_id === sessionId && row.checkout_mode === mode) return privateCheckout(row);
      if (row.status !== 'pending_payment') fail(409, 'order_not_payable', 'This order no longer accepts payment.');
      fail(409, 'checkout_conflict', 'A different checkout session is already associated with this order.');
    },
    async applyPayment({ eventId, orderId, organizationId, sessionId, mode, amountCents, currency, paidAt }) {
      if (![eventId, orderId, organizationId, sessionId].every((value) => typeof value === 'string' && EXTERNAL_ID.test(value)) ||
          !['test', 'live'].includes(mode) || !Number.isSafeInteger(amountCents) || amountCents < 0 ||
          typeof currency !== 'string' || !/^[a-z]{3}$/iu.test(currency) || !Number.isSafeInteger(paidAt) || paidAt <= 0) {
        fail(400, 'invalid_payment_event', 'Payment event is missing required data.');
      }
      const at = now();
      const attempt = crypto.randomUUID();
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`WITH classified AS (
          SELECT CASE
            WHEN o.id IS NULL THEN 'unknown_order'
            WHEN o.org_id<>?10 THEN 'organization_mismatch'
            WHEN o.checkout_session_id IS NULL AND o.status='pending_payment' AND q.total_cents=?6 AND q.currency=?7 THEN 'checkout_pending'
            WHEN o.checkout_session_id IS NULL OR o.checkout_session_id<>?4 OR o.checkout_mode<>?5 THEN 'session_mismatch'
            WHEN q.total_cents<>?6 OR q.currency<>?7 THEN 'amount_mismatch'
            WHEN o.status IN ('paid','delivered','returned') THEN 'already_paid'
            WHEN o.status<>'pending_payment' OR ?9>=o.expires_at THEN 'late_payment'
            WHEN ?9<(o.created_at/1000)*1000 OR ?9>?8+300000 THEN 'invalid_payment_time'
            WHEN (SELECT COUNT(*) FROM commerce_machines m WHERE m.order_id=o.id AND m.sku=q.sku AND m.state='reserved')<>q.quantity THEN 'allocation_mismatch'
            ELSE 'verified'
          END AS reason
          FROM (SELECT ?3 AS order_id) e LEFT JOIN commerce_orders o ON o.id=e.order_id
          LEFT JOIN commerce_quotes q ON q.id=o.quote_id
        ) INSERT INTO commerce_payment_events(id,attempt_id,order_id,organization_id,checkout_session_id,mode,amount_cents,currency,received_at,paid_at,outcome,reason)
        SELECT ?1,?2,?3,?10,?4,?5,?6,?7,?8,?9,CASE reason
          WHEN 'verified' THEN 'applied' WHEN 'already_paid' THEN 'duplicate' WHEN 'checkout_pending' THEN 'retry'
          ELSE 'quarantined' END,reason FROM classified WHERE 1
        ON CONFLICT(id) DO UPDATE SET attempt_id=excluded.attempt_id,received_at=excluded.received_at,outcome=excluded.outcome,reason=excluded.reason
          WHERE commerce_payment_events.outcome='retry' AND commerce_payment_events.order_id=excluded.order_id
          AND commerce_payment_events.organization_id=excluded.organization_id
          AND commerce_payment_events.checkout_session_id=excluded.checkout_session_id AND commerce_payment_events.mode=excluded.mode
          AND commerce_payment_events.amount_cents=excluded.amount_cents AND commerce_payment_events.currency=excluded.currency
          AND commerce_payment_events.paid_at=excluded.paid_at`,
        eventId, attempt, orderId, sessionId, mode, amountCents, currency.toUpperCase(), at, paidAt, organizationId),
        statement(`UPDATE commerce_orders SET status='paid',paid_at=?1 WHERE id=?2 AND org_id=?5 AND status='pending_payment'
          AND EXISTS (SELECT 1 FROM commerce_payment_events WHERE id=?3 AND attempt_id=?4 AND outcome='applied')`, paidAt, orderId, eventId, attempt, organizationId),
        statement(`UPDATE commerce_orders SET status='payment_review' WHERE id=?1 AND org_id=?6 AND status IN ('pending_payment','expired')
          AND checkout_session_id=?2 AND checkout_mode=?3 AND EXISTS (SELECT 1 FROM commerce_payment_events
            WHERE id=?4 AND attempt_id=?5 AND outcome='quarantined')`, orderId, sessionId, mode, eventId, attempt, organizationId),
        statement(`UPDATE commerce_machines SET state='available',order_id=NULL WHERE order_id=?1 AND state='reserved'
          AND EXISTS (SELECT 1 FROM commerce_orders WHERE id=?1 AND org_id=?2 AND status='payment_review')
          AND EXISTS (SELECT 1 FROM commerce_payment_events WHERE id=?3 AND attempt_id=?4 AND outcome='quarantined')`, orderId, organizationId, eventId, attempt),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT o.org_id,'payment-provider','payment.'||e.outcome,e.id,e.received_at FROM commerce_payment_events e
          LEFT JOIN commerce_orders o ON o.id=e.order_id WHERE e.id=?1 AND e.attempt_id=?2 AND e.outcome<>'retry'`, eventId, attempt),
        statement('SELECT attempt_id,outcome,reason FROM commerce_payment_events WHERE id=?1', eventId),
      ]);
      const row = results.at(-1).results[0];
      if (row.attempt_id !== attempt) return { outcome: 'duplicate', reason: 'event_processed' };
      return { outcome: row.outcome, reason: row.reason };
    },
    async listOperatorOrders() {
      await expireHolds();
      const rows = await all(`${orderSelect} ORDER BY o.created_at DESC,o.id LIMIT 100`);
      return rows.map((row) => orderView(row, { operator: true }));
    },
    async getOperatorOrder(orderId) {
      await expireHolds();
      const row = await get(`${orderSelect} WHERE o.id=?1`, orderId);
      if (!row) fail(404, 'order_not_found', 'Order not found.');
      return orderView(row, { operator: true });
    },
    async listPaymentReviews() {
      const rows = await all(`SELECT e.id AS eventId,e.order_id AS orderId,e.organization_id AS organizationId,
          o.org_id AS matchedOrganizationId,o.status AS orderStatus,e.amount_cents AS amountCents,e.currency,e.mode,
          e.received_at AS receivedAt,e.paid_at AS paidAt,e.reason
        FROM commerce_payment_events e LEFT JOIN commerce_orders o ON o.id=e.order_id
        WHERE e.outcome='quarantined' ORDER BY e.received_at DESC,e.id LIMIT 100`);
      return rows.map((row) => ({ ...row, receivedAt: iso(row.receivedAt), paidAt: iso(row.paidAt) }));
    },
    async listInventory() {
      await expireHolds();
      return all(`SELECT m.id,m.sku,m.state,m.order_id AS orderId,c.region,c.model,c.enabled
        FROM commerce_machines m JOIN commerce_catalog c ON c.sku=m.sku ORDER BY m.sku,m.id`);
    },
    async deliver(operatorId, { orderId, handoffNote, handoffUrl }) {
      if (typeof orderId !== 'string' || !EXTERNAL_ID.test(orderId) ||
          (handoffNote !== undefined && (typeof handoffNote !== 'string' || handoffNote.trim().length > 600 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(handoffNote)))) {
        fail(400, 'invalid_handoff', 'Provide valid delivery details.');
      }
      const note = handoffNote?.trim() || null;
      const url = handoffUrl ? requireHttps(handoffUrl) : null;
      if (!note && !url) fail(400, 'invalid_handoff', 'Provide a handoff note or an approved access URL.');
      const at = now();
      const reserved = `EXISTS (SELECT 1 FROM commerce_quotes q JOIN commerce_orders o ON o.quote_id=q.id
        WHERE o.id=?1 AND (SELECT COUNT(*) FROM commerce_machines WHERE order_id=?1 AND sku=q.sku AND state='reserved')=q.quantity)`;
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT org_id,?2,'order.delivered',id,?3 FROM commerce_orders WHERE id=?1 AND status='paid' AND ${reserved}`, orderId, operatorId, at),
        statement(`UPDATE commerce_orders SET status='delivered',delivered_at=?2,due_back_at=?3,handoff_note=?4,handoff_url=?5
          WHERE id=?1 AND status='paid' AND ${reserved}`, orderId, at, at + LEASE_MS, note, url),
        statement(`UPDATE commerce_machines SET state='in_use' WHERE order_id=?1 AND state='reserved'
          AND EXISTS (SELECT 1 FROM commerce_orders WHERE id=?1 AND status='delivered')`, orderId),
        statement(`${orderSelect} WHERE o.id=?1`, orderId),
      ]);
      const row = results.at(-1).results[0];
      if (!row) fail(404, 'order_not_found', 'Order not found.');
      if (row.status === 'delivered' && row.handoff_note === note && row.handoff_url === url) return orderView(row, { operator: true });
      fail(409, 'delivery_conflict', 'The order is not eligible for this delivery.');
    },
    async resetMachine(operatorId, machineId) {
      const at = now();
      const results = await db.batch([
        ...expirationStatements(at),
        statement(`INSERT INTO commerce_audit(org_id,actor_id,action,subject_id,at)
          SELECT NULL,?2,'machine.reset_verified',id,?3 FROM commerce_machines WHERE id=?1 AND state='cleaning'`, machineId, operatorId, at),
        statement("UPDATE commerce_machines SET state='available' WHERE id=?1 AND state='cleaning'", machineId),
        statement('SELECT id,sku,state,order_id AS orderId FROM commerce_machines WHERE id=?1', machineId),
      ]);
      const row = results.at(-1).results[0];
      if (!row) fail(404, 'machine_not_found', 'Machine not found.');
      if (!changed(results.at(-2))) fail(409, 'invalid_machine_state', 'Only a machine awaiting verified wipe can be reset.');
      return row;
    },
  };
}
